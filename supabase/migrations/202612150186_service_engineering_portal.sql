begin;
set local lock_timeout='2s';

-- Native intake labels supplement the case/task. Its current status and lifecycle still come from the original record.
create table public.service_engineering_entries (
 id uuid primary key,
 module text not null check(module in ('case','task')),
 fields jsonb not null check(jsonb_typeof(fields)='object' and octet_length(fields::text)<=262144),
 organization_id uuid references public.organizations(id),
 owner_id uuid not null references public.staff(user_id),
 team_ids uuid[] not null default '{}',
 created_by uuid not null references public.staff(user_id)
);
alter table public.service_engineering_entries enable row level security;
revoke all on public.service_engineering_entries from public,anon,authenticated,service_role;
grant select on public.service_engineering_entries to authenticated;
create policy service_engineering_entries_read on public.service_engineering_entries for select to authenticated using (
 (select public.inventory_active_staff()) and (select public.has_access('service')) and
 ((module='case' and exists(select 1 from public.service_cases c where c.id=service_engineering_entries.id))
  or (module='task' and exists(select 1 from public.team_tasks t where t.id=service_engineering_entries.id)))
);

-- An invalid or absent CRM timestamp has no known activity day. Due dates are never activity timestamps.
create function public.service_crm_activity_day(p_stamp text) returns date
language plpgsql immutable strict parallel safe set search_path=pg_catalog,pg_temp as $$
begin
 if p_stamp!~'^(0[1-9]|[12][0-9]|3[01])/(0[1-9]|1[0-2])/[0-9]{4} (0[1-9]|1[0-2]):[0-5][0-9] (AM|PM)$' then return null; end if;
 return make_date(substr(p_stamp,7,4)::int,substr(p_stamp,4,2)::int,substr(p_stamp,1,2)::int);
exception when datetime_field_overflow then return null;
end $$;
alter table public.service_history_records
 add column source_created_day date generated always as (public.service_crm_activity_day(native_fields->>'Created At')) stored,
 add column source_updated_day date generated always as (public.service_crm_activity_day(native_fields->>'Updated At')) stored;

-- Once an imported item is handed off, its target owns operational status. Source fields and reports stay immutable.
-- The flag carries no target identity: private task links still follow the existing handoff and team-task policies.
alter table public.service_history_records add column handed_off boolean not null default false;
lock table public.service_history_handoffs in share row exclusive mode;
update public.service_history_records r set handed_off=true where exists(
 select 1 from public.service_history_handoffs h where h.source_module=r.source_module and h.source_id=r.source_id);
create function public.mark_service_history_handoff() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.service_history_records set handed_off=true where source_module=new.source_module and source_id=new.source_id;
 return new;
end $$;
revoke all on function public.mark_service_history_handoff() from public,anon,authenticated,service_role;
create trigger mark_service_history_handoff after insert on public.service_history_handoffs for each row execute function public.mark_service_history_handoff();
create index service_history_linked_task on public.service_history_handoffs(team_task_id) where team_task_id is not null;
create index service_history_linked_case on public.service_history_handoffs(live_case_id) where live_case_id is not null;

-- The app already exposes staff display names to staff independently of the private profile RLS.
create function public.service_portal_engineer_name(p_user_id uuid) returns text
language sql stable strict security definer set search_path=public,pg_temp as $$
 select nullif(btrim(s.display_name),'') from public.staff s where s.user_id=p_user_id
 and (select public.inventory_active_staff()) and (select public.has_access('service'))
 and ((s.department='service' and (s.role='owner' or 'service'=any(s.access)))
  or exists(select 1 from public.service_cases c where c.assigned_user_id=s.user_id))
$$;
revoke all on function public.service_portal_engineer_name(uuid),public.service_crm_activity_day(text) from public,anon,service_role;
grant execute on function public.service_portal_engineer_name(uuid),public.service_crm_activity_day(text) to authenticated;

create view public.service_portal_records with (security_invoker=true,security_barrier=true) as
 select rows.* from (
 select 'crm'::text origin,r.source_module,r.source_id,r.source_number,r.source_owner,r.source_status,
  case when r.handed_off then 'handed_off' when (r.source_module='case' and lower(trim(r.source_status))='active') or
            (r.source_module='task' and lower(trim(r.source_status))='inprocess') then 'ongoing'
       when (r.source_module='case' and lower(trim(r.source_status)) in ('resolved','canceled','cancelled','closed')) or
            (r.source_module='task' and lower(trim(r.source_status)) in ('completed','canceled','cancelled','closed')) then 'history'
       else 'review' end disposition,
  r.title,coalesce(o.name,linked_org.name,nullif(r.source_account,''),nullif(linked.source_account,'')) account,
  coalesce(nullif(r.source_account,''),nullif(linked.source_account,'')) account_alias,
  coalesce(r.verified_organization_id,linked.verified_organization_id) organization_id,
  case when r.source_module='case' then r.native_fields->>'Fault' else r.native_fields->>'Description' end fault,
  coalesce(nullif(r.native_fields->>'Product',''),case when r.native_fields->>'Related To Module'='Product' then r.native_fields->>'Related To' end,linked.native_fields->>'Product') product,
  coalesce(nullif(r.native_fields->>'Model',''),linked.native_fields->>'Model') model,
  coalesce(nullif(r.native_fields->>'Serial Number',''),linked.native_fields->>'Serial Number') serial,
  r.source_module='case' and nullif(btrim(r.native_fields->>'Problem Solution',E' \t\r\n'),'') is not null has_report,
  r.source_created_day created_day,r.source_updated_day updated_day,r.native_fields->>'Created At' original_created,
  r.native_fields->>'Updated At' original_updated,r.native_fields->>'Related To' related_to,linked.source_id related_case_id
 from public.service_history_records r
 left join public.service_history_records linked on linked.source_module='case' and r.source_module='task'
  and r.native_fields->>'Related To Module' in ('Ticket','Case') and linked.source_id=
   case when r.native_fields->>'Related To Id'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (r.native_fields->>'Related To Id')::uuid end
 left join public.organizations o on o.id=r.verified_organization_id and o.deleted_at is null
 left join public.organizations linked_org on linked_org.id=linked.verified_organization_id and linked_org.deleted_at is null
 union all
 select 'erp','case',c.id,c.case_number,coalesce(public.service_portal_engineer_name(c.assigned_user_id),e.fields->>'Owner',public.service_portal_engineer_name(e.owner_id)),
  c.status,case when c.status in ('completed','cancelled') then 'history' when c.status in ('new','assigned','scheduled','on_site','report_required') then 'ongoing' else 'review' end,
  coalesce(nullif(e.fields->>'Subject',''),nullif(c.service_classification,''),c.problem_summary),
  coalesce(o.name,e.fields->>'Account Name'),e.fields->>'Account Name',c.organization_id,coalesce(nullif(e.fields->>'Fault',''),c.problem_summary),coalesce(p.name,e.fields->>'Product'),coalesce(a.model,e.fields->>'Model'),
  coalesce(a.serial_number,e.fields->>'Serial Number'),nullif(btrim(coalesce(nullif(sr.work_completed,''),e.fields->>'Problem Solution'),E' \t\r\n'),'') is not null,
  (c.created_at at time zone 'Africa/Dar_es_Salaam')::date,(c.updated_at at time zone 'Africa/Dar_es_Salaam')::date,
  to_char(c.created_at at time zone 'Africa/Dar_es_Salaam','DD/MM/YYYY HH12:MI AM'),to_char(c.updated_at at time zone 'Africa/Dar_es_Salaam','DD/MM/YYYY HH12:MI AM'),null::text,c.source_case_id
 from public.service_cases c left join public.service_engineering_entries e on e.id=c.id and e.module='case'
 left join public.organizations o on o.id=c.organization_id left join public.products p on p.id=c.product_id
 left join public.equipment_assets a on a.id=c.asset_id left join public.service_reports sr on sr.case_id=c.id
 union all
 select 'erp','task',t.id,t.task_number,coalesce(public.service_portal_engineer_name(t.assignee_user_id),e.fields->>'Owner'),t.status,
  case when t.status='open' then 'ongoing' when t.status in ('done','cancelled') then 'history' else 'review' end,
  t.title,coalesce(o.name,e.fields->>'Company Name'),e.fields->>'Company Name',e.organization_id,coalesce(nullif(e.fields->>'Issue Description',''),t.details),
  e.fields->>'Product Name',e.fields->>'Model',e.fields->>'Serial Number',false,
  (t.created_at at time zone 'Africa/Dar_es_Salaam')::date,(t.updated_at at time zone 'Africa/Dar_es_Salaam')::date,
  to_char(t.created_at at time zone 'Africa/Dar_es_Salaam','DD/MM/YYYY HH12:MI AM'),to_char(t.updated_at at time zone 'Africa/Dar_es_Salaam','DD/MM/YYYY HH12:MI AM'),e.fields->>'Related To',related.id
 from public.team_tasks t left join public.service_engineering_entries e on t.id=e.id and e.module='task' left join public.organizations o on o.id=e.organization_id
 left join public.service_cases related on e.fields->>'Related To Module' in ('Ticket','Case') and related.id::text=e.fields->>'Related To Id'
 where e.id is not null or exists(select 1 from public.service_history_handoffs h where h.team_task_id=t.id)
 ) rows where (select public.inventory_active_staff()) and (select public.has_access('service'));
revoke all on public.service_portal_records from public,anon,authenticated,service_role;
grant select on public.service_portal_records to authenticated;

create function public.service_portal_page(p_scope text,p_search text default '',p_module text default 'all',p_page integer default 0,
 p_client text default '',p_engineer text default '',p_date date default null,p_machine text default '',p_recent boolean default false)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare today date:=(now() at time zone 'Africa/Dar_es_Salaam')::date;
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_scope is null or p_scope not in ('ongoing','history','reports','review') or p_module is null or p_module not in ('all','case','task') or p_recent is null
  or p_page is null or p_page not between 0 and 1000000 or exists(select 1 from unnest(array[p_search,p_client,p_engineer,p_machine]) as s where s is null or length(s)>200) then raise exception 'Invalid Service filter or page'; end if;
 return (with matches as materialized (
  select origin,source_module,source_id,source_number,source_owner,source_status,disposition,left(title,320) title,left(account,320) account,organization_id,
   left(fault,320) fault,left(product,320) product,left(model,320) model,left(serial,200) serial,has_report,original_created,original_updated,
   greatest(created_day,updated_day) activity_date,related_case_id
  from public.service_portal_records r
  where (case when p_scope='reports' then has_report else disposition=p_scope end) and (p_module='all' or source_module=p_module)
   and (not p_recent or created_day between (today-interval '3 months')::date and today or updated_day between (today-interval '3 months')::date and today)
   and (p_date is null or p_date in (created_day,updated_day))
   and (trim(p_client)='' or strpos(lower(account),lower(trim(p_client)))>0 or strpos(lower(account_alias),lower(trim(p_client)))>0)
   and (trim(p_engineer)='' or strpos(lower(source_owner),lower(trim(p_engineer)))>0)
   and (trim(p_machine)='' or strpos(lower(concat_ws(' ',product,model,serial)),lower(trim(p_machine)))>0)
   and (trim(p_search)='' or strpos(lower(concat_ws(' ',source_number,source_owner,source_status,title,account,account_alias,fault,product,model,serial,related_to,source_id::text)),lower(trim(p_search)))>0
    or (r.origin='erp' and exists(select 1 from public.service_history_handoffs h join public.service_history_records src on src.source_module=h.source_module and src.source_id=h.source_id
     where ((r.source_module='case' and h.live_case_id=r.source_id) or (r.source_module='task' and h.team_task_id=r.source_id))
      and strpos(lower(src.source_number),lower(trim(p_search)))>0)))
 ), counts as (select count(*) n,least(p_page,greatest(0,(count(*)-1)/50)) pg from matches),
 paged as (select * from matches order by activity_date desc nulls last,source_number,origin,source_module,source_id limit 50 offset (select pg*50 from counts))
 select jsonb_build_object('total',n,'page',pg,'rows',coalesce((select jsonb_agg(to_jsonb(p) order by activity_date desc nulls last,source_number,origin,source_module,source_id) from paged p),'[]'::jsonb)) from counts);
end $$;

-- Older CRM-only history screens still open original Sangam details by source UUID.
create or replace function public.service_history_page(p_search text default '',p_module text default 'all',p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_search is null or length(p_search)>200 or p_page is null or p_page not between 0 and 1000000 or p_module is null or p_module not in ('all','case','task') then raise exception 'Invalid search or page'; end if;
 return (with matches as materialized (
  select source_module,source_id,source_number,source_owner,source_status,left(title,320) title,left(account,320) account,original_created
  from public.service_portal_records where origin='crm' and disposition='history' and (p_module='all' or source_module=p_module)
  and (trim(p_search)='' or strpos(lower(concat_ws(' ',source_number,source_owner,source_status,title,account,account_alias,fault,product,model,serial,related_to,source_id::text)),lower(trim(p_search)))>0)
 ), counts as (select count(*) n,least(p_page,greatest(0,(count(*)-1)/50)) pg from matches),
 paged as (select * from matches order by source_number,source_module,source_id limit 50 offset(select pg*50 from counts))
 select jsonb_build_object('total',n,'page',pg,'rows',coalesce((select jsonb_agg(to_jsonb(p) order by source_number,source_module,source_id) from paged p),'[]'::jsonb)) from counts);
end $$;

create function public.service_portal_detail(p_module text,p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare summary public.service_portal_records; fields jsonb; report jsonb;
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_module is null or p_module not in ('case','task') or p_id is null then raise exception 'Choose a Service case or task'; end if;
 select * into summary from public.service_portal_records where origin='erp' and source_module=p_module and source_id=p_id;
 if not found then raise exception 'Service record unavailable'; end if;
 select e.fields into fields from public.service_engineering_entries e where e.module=p_module and e.id=p_id;
 fields:=coalesce(fields,'{}'::jsonb)||jsonb_strip_nulls(jsonb_build_object('Owner',summary.source_owner,'Created At',summary.original_created,'Updated At',summary.original_updated));
 if p_module='case' then
  select fields||jsonb_strip_nulls(jsonb_build_object('Case Number',c.case_number,'Task Code',c.task_code,'Status',c.status,'Account Name',summary.account,'Product',summary.product,
   'Model',summary.model,'Serial Number',summary.serial,'Fault',summary.fault,'Subject',summary.title,'Project',nullif(c.project_name,''),'Service Schedule',c.scheduled_for,'Site',nullif(c.site_location,''))) into fields
  from public.service_cases c where c.id=p_id;
  select jsonb_strip_nulls(jsonb_build_object('Problem Solution',s.work_completed,'Signed report',
   (select jsonb_object_agg(initcap(replace(f.key,'_',' ')),f.value) from jsonb_each(to_jsonb(s)-array['id','case_id','actual_engineer_id','submitted_by']) f where f.value not in ('""'::jsonb,'null'::jsonb)),
   'Report accessories',(select jsonb_agg(jsonb_build_object('Description',ac.description,'Serial Number',ac.serial_number) order by ac.sort_order) from public.service_report_accessories ac where ac.report_id=s.id),
   'Training attendees',(select jsonb_agg(jsonb_build_object('Name',a.full_name,'Designation',a.designation,'Telephone',a.telephone) order by a.sort_order) from public.service_training_attendees a where a.report_id=s.id)))
  into report from public.service_reports s where s.case_id=p_id;
  if report is not null and nullif(btrim(fields->>'Problem Solution',E' \t\r\n'),'') is not null and fields->>'Problem Solution' is distinct from report->>'Problem Solution' then
   fields:=fields||jsonb_build_object('Intake findings',fields->>'Problem Solution');
  end if;
  fields:=fields||coalesce(report,'{}'::jsonb);
 else
  select fields||jsonb_strip_nulls(jsonb_build_object('Task No',t.task_number,'Activity Status',t.status,'Subject',t.title,
   'Description',nullif(t.details,''),'Company Name',summary.account,'Due Date',to_char(t.due_at at time zone 'Africa/Dar_es_Salaam','DD/MM/YYYY HH12:MI AM'),
   'Closing note',nullif(t.close_note,''),'Recent task updates',(select jsonb_agg(jsonb_build_object('Date',x.created_at,'Action',x.action,'Note',x.note) order by x.created_at desc,x.id) from
    (select id,created_at,action,note from public.team_task_events where task_id=t.id and btrim(note)<>'' order by created_at desc,id limit 50) x))) into fields
  from public.team_tasks t where t.id=p_id;
 end if;
 -- Preserve earlier source text alongside the native workflow and its signed report.
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('Number',s.source_number,'Source ID',s.source_id,'Original status',s.source_status,
  'Engineer',s.source_owner,'Written report',nullif(s.native_fields->>'Problem Solution',''),'Description',nullif(s.native_fields->>'Description',''),
  'Comments / History',nullif(s.native_fields->>'Comments / History',''))) order by s.source_number,s.source_id),'[]'::jsonb) into report
 from public.service_history_handoffs h join public.service_history_records s on s.source_module=h.source_module and s.source_id=h.source_id
 where (p_module='case' and h.live_case_id=p_id) or (p_module='task' and h.team_task_id=p_id);
 if report<>'[]'::jsonb then fields:=fields||jsonb_build_object('Sangam history',report); end if;
 return to_jsonb(summary)||jsonb_build_object('activity_date',greatest(summary.created_day,summary.updated_day),'verified_organization_id',summary.organization_id,'native_fields',fields);
end $$;

revoke all on function public.service_portal_page(text,text,text,integer,text,text,date,text,boolean),public.service_portal_detail(text,uuid) from public,anon,service_role;
grant execute on function public.service_portal_page(text,text,text,integer,text,text,date,text,boolean),public.service_portal_detail(text,uuid) to authenticated;
commit;
