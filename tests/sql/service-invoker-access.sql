-- Disposable database only. Run with migration 187, apply 188, then run again.
-- Before 188, set test.service_guard_phase='before' in the session. The default checks the fixed behavior.
begin;
insert into auth.users(id,email) values
 ('61188000-0000-4000-8000-000000000001','service-188@example.test'),
 ('61188000-0000-4000-8000-000000000002','other-188@example.test');
insert into public.staff(user_id,active,role,department,access,display_name) values
 ('61188000-0000-4000-8000-000000000001',true,'staff','service','{service}','Fixture Engineer'),
 ('61188000-0000-4000-8000-000000000002',true,'staff','sales','{leads}','Fixture Sales');
insert into public.team_tasks(id,task_number,title,urgency,due_at,assignee_user_id,assigned_by)
 values('61188000-0000-4000-8000-000000000003','FIX-188-TASK','Fixture inspection','normal',now()+interval '1 day',
 '61188000-0000-4000-8000-000000000001','61188000-0000-4000-8000-000000000001');
insert into public.service_engineering_entries(id,module,fields,owner_id,created_by)
 values('61188000-0000-4000-8000-000000000003','task','{}','61188000-0000-4000-8000-000000000001','61188000-0000-4000-8000-000000000001');
insert into public.service_history_records(source_module,source_id,native_fields) values
 ('task','61188000-0000-4000-8000-000000000004','{"id":"61188000-0000-4000-8000-000000000004","Task No":"FIX-188-SOURCE","Activity Status":"Inprocess","Owner":"Fixture Engineer"}'),
 ('case','61188000-0000-4000-8000-000000000005','{"id":"61188000-0000-4000-8000-000000000005","Case Number":"FIX-188-CLOSED","Status":"Resolved","Owner":"Fixture Engineer"}');
create temp table service_read_checks(query text not null);
insert into service_read_checks values
 ($q$select service_portal_page('ongoing','FIX-188-TASK')->>'total'='1'$q$),
 ($q$select service_history_page('FIX-188-CLOSED','case',0)->>'total'='1'$q$),
 ($q$select service_portal_detail('task','61188000-0000-4000-8000-000000000003')->>'source_number'='FIX-188-TASK'$q$),
 ($q$select exists(select 1 from service_history_targets('task','61188000-0000-4000-8000-000000000004','FIX-188-TASK') where number='FIX-188-TASK')$q$),
 ($q$select not exists(select 1 from service_engineering_case_choices('Unmatched fixture 188'))$q$);
grant select on service_read_checks to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"61188000-0000-4000-8000-000000000001","aal":"aal2"}',true);
do $test$
declare read_sql text; passed boolean; before_fix boolean:=current_setting('test.service_guard_phase',true) is not distinct from 'before';
begin
 if has_function_privilege(current_user,'public.require_access(text)','EXECUTE') then raise exception 'Fixture must enforce the private guard ACL'; end if;
 if not public.has_access('service') or not public.inventory_active_staff() then raise exception 'Fixture must sign in an authorized Service employee'; end if;
 if not exists(select 1 from public.service_portal_records where source_number='FIX-188-TASK')
  or public.service_portal_engineer_name('61188000-0000-4000-8000-000000000001') is distinct from 'Fixture Engineer'
  or not exists(select 1 from public.service_engineering_roster() where id='61188000-0000-4000-8000-000000000001')
  then raise exception 'Authorized view, engineer name or roster unavailable'; end if;
 for read_sql in select query from service_read_checks loop
  begin
   execute read_sql into passed;
   if before_fix or passed is not true then raise exception 'Unexpected Service read result: %',read_sql; end if;
  exception when insufficient_privilege then
   if not before_fix or sqlerrm<>'permission denied for function require_access' then raise; end if;
  end;
 end loop;
end $test$;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"61188000-0000-4000-8000-000000000002","aal":"aal2"}',true);
do $test$
declare read_sql text; before_fix boolean:=current_setting('test.service_guard_phase',true) is not distinct from 'before';
begin
 if public.has_access('service') or exists(select 1 from public.service_portal_records where source_number like 'FIX-188-%')
  or public.service_portal_engineer_name('61188000-0000-4000-8000-000000000001') is not null or exists(select 1 from public.service_engineering_roster()) then
  raise exception 'Restricted records or names exposed';
 end if;
 for read_sql in select query from service_read_checks loop
  begin
   execute read_sql;
   raise exception 'Service read should have been denied: %',read_sql;
  exception when insufficient_privilege then
   if sqlerrm<>(case when before_fix then 'permission denied for function require_access' else 'Service access is required' end) then raise; end if;
  end;
 end loop;
end $test$;
rollback;
