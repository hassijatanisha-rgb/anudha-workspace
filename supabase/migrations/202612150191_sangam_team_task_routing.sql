begin;
set local lock_timeout='2s';

-- Sangam stores wall-clock times in Dar es Salaam. Keep an absent or malformed
-- deadline unknown until the assignee supplies one. The full source stays intact.
create function public.sangam_task_due_at(p_stamp text) returns timestamptz
language sql immutable strict parallel safe set search_path=pg_catalog,pg_temp as $$
 select case when public.service_crm_activity_day(p_stamp) is not null then
  (public.service_crm_activity_day(p_stamp) + make_time(substr(p_stamp,12,2)::int % 12
   + case right(p_stamp,2) when 'PM' then 12 else 0 end,substr(p_stamp,15,2)::int,0)) at time zone 'Africa/Dar_es_Salaam' end
$$;
revoke all on function public.sangam_task_due_at(text) from public,anon,authenticated,service_role;
grant execute on function public.sangam_task_due_at(text) to authenticated;

create index service_history_open_task_assignee on public.service_history_records(verified_staff_id,source_id)
 where source_module='task' and not handed_off and lower(btrim(source_status))='inprocess';

-- Preserve the existing five independently paginated groups. Verified source tasks
-- join the employee's To do before ranking; merely viewing the queue writes nothing.
create or replace function public.team_task_page(p_for_me_page integer default 0,p_gave_page integer default 0,p_results_page integer default 0,p_finished_page integer default 0,p_inactive_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare v_now timestamptz:=date_trunc('milliseconds',now()); v_actor uuid:=auth.uid(); v_owner boolean:=public.inventory_owner(); v_result jsonb;
begin
 if v_actor is null or public.inventory_active_staff() is not true then raise exception 'Active staff access is required'; end if;
 if p_for_me_page is null or p_gave_page is null or p_results_page is null or p_finished_page is null or p_inactive_page is null
  or least(p_for_me_page,p_gave_page,p_results_page,p_finished_page,p_inactive_page)<0
  or greatest(p_for_me_page,p_gave_page,p_results_page,p_finished_page,p_inactive_page)>1000000 then raise exception 'Invalid task page'; end if;
 with requested(group_key,requested_page) as (values ('forMe',p_for_me_page),('gave',p_gave_page),('results',p_results_page),('finished',p_finished_page),('inactive',p_inactive_page)),
 visible as materialized (
  select id,task_number,title,urgency,due_at,assignee_user_id,assigned_by,status,closed_at,null::text task_origin,
   case when status='open' and assignee_user_id<>v_actor and assigned_by<>v_actor then 'inactive'
    when status='open' and assignee_user_id=v_actor then 'forMe'
    when status='open' then 'gave'
    when assigned_by=v_actor and assignee_user_id<>v_actor and date_trunc('milliseconds',closed_at)>v_now-interval '168 hours' then 'results'
    else 'finished' end as group_key
  from public.team_tasks
  where ((assignee_user_id=v_actor or assigned_by=v_actor) and (status='open' or closed_at>=v_now-interval '720 hours'))
   or (v_owner and status='open' and assignee_user_id<>v_actor and assigned_by<>v_actor
    and exists(select 1 from public.staff s where s.user_id=assignee_user_id and s.active=false))
  union all
  select r.source_id,r.source_number,left(coalesce(nullif(btrim(r.title),''),'Sangam task '||r.source_number),200),
   'normal',public.sangam_task_due_at(r.native_fields->>'Due Date'),r.verified_staff_id,null::uuid,'open',null::timestamptz,'sangam','forMe'
  from public.service_history_records r
  where r.source_module='task' and not r.handed_off and lower(btrim(r.source_status))='inprocess'
   and r.verified_staff_id=v_actor and exists(select 1 from public.service_engineering_roster() s where s.id=v_actor)
 ), totals as (
  select r.group_key,count(v.id)::integer as total,greatest(1,ceil(count(v.id)/20.0)::integer) as pages,
   least(r.requested_page,greatest(0,ceil(count(v.id)/20.0)::integer-1)) as page
  from requested r left join visible v using(group_key) group by r.group_key,r.requested_page
 ), ranked as (
  select v.*,row_number() over(partition by group_key order by
   case when group_key='results' then date_trunc('milliseconds',closed_at) end desc,
   case urgency when 'do_now' then 0 when 'urgent' then 1 when 'normal' then 2 else 3 end,
   date_trunc('milliseconds',due_at),id,task_origin nulls first) as position
  from visible v
 )
 select jsonb_build_object('as_of',v_now,'groups',jsonb_object_agg(t.group_key,jsonb_build_object('total',t.total,'page',t.page,'pages',t.pages,
  'rows',coalesce((select jsonb_agg((to_jsonb(r)-'group_key'-'position'-'task_origin') || case
   when r.task_origin='sangam' then jsonb_build_object('task_origin','sangam')
   when public.has_access('service') and (exists(select 1 from public.service_engineering_entries e where e.id=r.id and e.module='task')
    or exists(select 1 from public.service_history_handoffs h where h.team_task_id=r.id)) then jsonb_build_object('service_record_available',true)
   else '{}'::jsonb end order by r.position) from ranked r
   where r.group_key=t.group_key and r.position>t.page*20 and r.position<=(t.page+1)*20),'[]'::jsonb)))) into v_result from totals t;
 return v_result;
end $$;

-- A real employee explicitly takes this task into the ERP. The original export
-- has no assigning employee; assigned_by below records only this new self-assignment.
create function public.continue_sangam_team_task(p_source_id uuid,p_due_at timestamptz default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
 actor uuid:=auth.uid(); src public.service_history_records; target uuid; source_due timestamptz; due_at_value timestamptz; task_title text; task_code_value text;
begin
 if actor is null or public.inventory_active_staff() is not true or public.has_access('service') is not true then
  raise exception 'Active Service access required' using errcode='42501';
 end if;
 perform 1 from public.staff where user_id=actor and active and department='service' and (role='owner' or 'service'=any(access)) for share;
 if not found then raise exception 'An active Service engineer is required' using errcode='42501'; end if;
 select * into src from public.service_history_records where source_module='task' and source_id=p_source_id and verified_staff_id=actor for update;
 if not found or lower(btrim(src.source_status)) is distinct from 'inprocess' then
  raise exception 'This ongoing task is unavailable to you' using errcode='42501';
 end if;
 if src.handed_off then
  select t.id into target from public.service_history_handoffs h join public.team_tasks t on t.id=h.team_task_id
   where h.source_module='task' and h.source_id=p_source_id and (actor in(t.assignee_user_id,t.assigned_by) or public.inventory_owner());
  if not found then raise exception 'This ongoing task is unavailable to you' using errcode='42501'; end if;
  return target;
 end if;

 source_due:=public.sangam_task_due_at(src.native_fields->>'Due Date');
 if source_due is not null and p_due_at is not null and p_due_at<>source_due then raise exception 'Keep the Sangam deadline when continuing this task'; end if;
 if source_due is null and (p_due_at is null or p_due_at<=now() or p_due_at>now()+interval '2 years') then
  raise exception 'Choose a future deadline within two years for this task';
 end if;
 due_at_value:=coalesce(source_due,p_due_at);
 task_title:=left(btrim(src.title),200);
 if coalesce(length(task_title),0)<2 then task_title:=left('Sangam task '||src.source_number,200); end if;
 -- The source workbook defines its subject prefix as its first alphanumeric token.
 task_code_value:=coalesce(nullif(btrim(src.native_fields->>'Task Code'),''),substring(src.title from '^[[:space:]]*([[:alnum:]]+)'));
 if task_code_value not in ('SF','QF','ASF','EF','IF','ARF','AF','SCF','PF','RF','AIF','ASR') then task_code_value:=null; end if;
 target:=gen_random_uuid();
 insert into public.team_tasks(id,task_number,title,details,urgency,due_at,assignee_user_id,assigned_by,task_code)
  values(target,'TK-'||lpad(nextval('public.team_task_number_seq')::text,6,'0'),task_title,left(coalesce(src.native_fields->>'Description',''),4000),'normal',due_at_value,actor,actor,task_code_value);
 insert into public.team_task_events(task_id,action,note,actor_user_id)
  values(target,'create','Continued Sangam task '||src.source_number,actor);
 insert into public.service_history_handoffs(source_module,source_id,team_task_id,confirmed_by)
  values('task',p_source_id,target,actor);
 -- The historical deadline can already be overdue at intake. Keep it without
 -- issuing a new alert for that old deadline. Subsequent deadlines alert normally.
 if source_due<=now() then
  insert into public.team_task_overdue_alerts(task_id,due_at) values(target,source_due);
 end if;
 return target;
end $$;
revoke all on function public.continue_sangam_team_task(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.continue_sangam_team_task(uuid,timestamptz) to authenticated;

-- Retain the original Service review filters, authorization and pagination. When
-- requesting task review, also show ongoing records without an eligible assignee.
do $migration$
declare
 target regprocedure:='public.service_portal_page(text,text,text,integer,text,text,date,text,boolean)'::regprocedure;
 definition text:=pg_get_functiondef(target);
 old_filter constant text:=$old$case when p_scope='reports' then has_report else disposition=p_scope end$old$;
 new_filter constant text:=$new$case when p_scope='reports' then has_report
   when p_scope='review' and p_module='task' and r.origin='crm' and r.source_module='task' and r.disposition='ongoing' then
    not exists(select 1 from public.service_history_records src join public.service_engineering_roster() s on s.id=src.verified_staff_id
     where src.source_module='task' and src.source_id=r.source_id)
   else disposition=p_scope end$new$;
begin
 if length(definition)-length(replace(definition,old_filter,''))<>length(old_filter) then
  raise exception 'Unexpected Service review filter on %',target;
 end if;
 execute replace(definition,old_filter,new_filter);
end $migration$;
commit;
