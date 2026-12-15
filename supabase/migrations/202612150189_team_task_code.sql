begin;
set local lock_timeout='2s';

alter table public.team_tasks add column task_code text constraint team_task_code_valid
 check (length(task_code) between 1 and 80 and task_code=btrim(task_code) and task_code !~ '[[:cntrl:]]');

-- The original signature delegates here with NULL to preserve an existing code on legacy edits.
-- Editors that offer the field send an empty string to clear it.
create function public.save_team_task(p_id uuid,p_expected_version integer,p_title text,p_details text,
 p_urgency text,p_due_at timestamptz,p_assignee uuid,p_task_code text)
returns public.team_tasks language plpgsql security definer set search_path=public,pg_temp as $$
declare v_row public.team_tasks; v_code text:=nullif(btrim(p_task_code),'');
begin
 if public.inventory_active_staff() is not true then raise exception 'Active staff access is required'; end if;
 if p_id is null or p_expected_version is null then raise exception 'Task request and version are required'; end if;
 if length(trim(coalesce(p_title,''))) not between 2 and 200 then raise exception 'Write what needs doing (2 to 200 characters)'; end if;
 if length(coalesce(p_details,''))>4000 then raise exception 'Details are too long'; end if;
 if coalesce(p_urgency,'') not in ('do_now','urgent','normal') then raise exception 'Choose how urgent it is'; end if;
 if p_due_at is null then raise exception 'Choose the due date and time'; end if;
 if p_due_at>now()+interval '2 years' then raise exception 'Due date is too far ahead'; end if;
 if not exists(select 1 from public.staff where user_id=p_assignee and active) then raise exception 'Choose an active employee'; end if;

 select * into v_row from public.team_tasks where id=p_id for update;
 if found then
  if p_expected_version=0 and v_row.assigned_by=auth.uid() and v_row.version=1 and v_row.title=trim(p_title)
   and (p_task_code is null or v_code is not distinct from v_row.task_code) then return v_row; end if;
  if auth.uid()<>v_row.assigned_by and public.inventory_owner() is not true then raise exception 'Only the person who gave the task or the owner can change it'; end if;
  if v_row.status<>'open' then raise exception 'This task is already closed'; end if;
  if v_row.version<>p_expected_version then raise exception 'Task changed; refresh'; end if;
  if p_due_at is distinct from v_row.due_at and public.inventory_owner() is not true then
   raise exception 'A new deadline needs your department head''s approval. Use "Ask for more time".' using errcode='42501';
  end if;
 else
  if p_expected_version<>0 then raise exception 'Task not found; refresh'; end if;
  if p_due_at<now()-interval '1 day' then raise exception 'Choose a due date and time from today on'; end if;
 end if;
 -- A stored prefix outside the current list can still be kept, cleared, or replaced.
 if v_code is distinct from v_row.task_code and v_code not in ('SF','QF','ASF','EF','IF','ARF','AF','SCF','PF','RF','AIF','ASR') then
  raise exception 'Choose a listed task code';
 end if;
 if v_row.id is null then
  insert into public.team_tasks(id,task_number,title,details,urgency,due_at,assignee_user_id,assigned_by,task_code)
  values(p_id,'TK-'||lpad(nextval('public.team_task_number_seq')::text,6,'0'),trim(p_title),coalesce(p_details,''),p_urgency,p_due_at,p_assignee,auth.uid(),v_code)
  returning * into v_row;
  insert into public.team_task_events(task_id,action,note,actor_user_id) values(v_row.id,'create',v_row.title,auth.uid());
  return v_row;
 end if;
 update public.team_tasks set title=trim(p_title),details=coalesce(p_details,''),urgency=p_urgency,due_at=p_due_at,assignee_user_id=p_assignee,
  task_code=case when p_task_code is null then v_row.task_code else v_code end,version=version+1,updated_at=now()
  where id=p_id returning * into v_row;
 insert into public.team_task_events(task_id,action,note,actor_user_id) values(v_row.id,'edit','',auth.uid());
 return v_row;
end $$;
revoke all on function public.save_team_task(uuid,integer,text,text,text,timestamptz,uuid,text) from public,anon;
grant execute on function public.save_team_task(uuid,integer,text,text,text,timestamptz,uuid,text) to authenticated;

create or replace function public.save_team_task(p_id uuid,p_expected_version integer,p_title text,p_details text,
 p_urgency text,p_due_at timestamptz,p_assignee uuid)
returns public.team_tasks language sql security invoker set search_path=public,pg_temp as $$
 select public.save_team_task(p_id,p_expected_version,p_title,p_details,p_urgency,p_due_at,p_assignee,null)
$$;

-- Extend the existing engineering save and detail bodies without replacing their access checks,
-- request fingerprints, or earlier ticket fields needed by older clients and exact retries.
do $migration$
declare patch record; definition text;
begin
 for patch in select * from (values
  ('public.save_service_engineering_entry(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,uuid,jsonb)'::regprocedure,
   $old$else array['Subject','Due Date','Description'$old$,$new$else array['Subject','Task Code','Due Date','Description'$new$),
  ('public.save_service_engineering_entry(uuid,text,uuid,uuid[],uuid,uuid,uuid,text,uuid,jsonb)'::regprocedure,
   $old$'normal',v_due,p_owner);$old$,$new$'normal',v_due,p_owner,p_fields->>'Task Code');$new$),
  ('public.service_portal_detail(text,uuid)'::regprocedure,
   $old$select fields||jsonb_strip_nulls(jsonb_build_object('Task No',t.task_number,$old$,
   $new$select (fields-'Task Code')||jsonb_strip_nulls(jsonb_build_object('Task No',t.task_number,'Task Code',t.task_code,$new$)
 ) as changes(target,old_fragment,new_fragment) loop
  definition:=pg_get_functiondef(patch.target);
  if length(definition)-length(replace(definition,patch.old_fragment,''))<>length(patch.old_fragment) then
   raise exception 'Unexpected function definition for %',patch.target;
  end if;
  execute replace(definition,patch.old_fragment,patch.new_fragment);
 end loop;
end $migration$;
commit;
