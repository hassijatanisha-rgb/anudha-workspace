begin;

create function public.completed_task_page(p_department text default 'all', p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 if public.inventory_active_staff() is not true then
  raise exception 'Active staff access is required' using errcode='42501';
 end if;
 if p_department is null or p_department not in ('all','unassigned','sales','accounts','stores','service','marketing','management')
  or p_page is null or p_page not between 0 and 1000000 then
  raise exception 'Choose a valid department and task page';
 end if;

 return (with completed as (
  select 'erp'::text origin,t.id source_id,t.task_number source_number,t.title,t.status source_status,
   coalesce(nullif(s.department,''),'unassigned') department,t.assignee_user_id,null::text source_owner,
   (t.closed_at at time zone 'Africa/Dar_es_Salaam')::date activity_date
  from public.team_tasks t left join public.staff_departments() s on s.user_id=t.assignee_user_id
  where t.status='done'
  union all
  select 'crm',r.source_id,r.source_number,left(r.title,320),r.source_status,'service',r.verified_staff_id,r.source_owner,
   greatest(r.source_created_day,r.source_updated_day)
  from public.service_history_records r
  -- Once handed off, only the native target can disclose its current status and department.
  where r.source_module='task' and not r.handed_off and lower(btrim(r.source_status))='completed'
   and (select public.has_access('service'))
 ), matches as materialized (
  select * from completed where p_department='all' or department=p_department
 ), counts as (
  select count(*) total,greatest(1,(count(*)+19)/20) pages from matches
 ), bounds as (
  select total,pages,least(p_page,pages-1) page from counts
 ), paged as (
  select * from matches order by activity_date desc nulls last,origin,source_id
  limit 20 offset (select page*20 from bounds)
 )
 select jsonb_build_object('total',total,'pages',pages,'page',page,'rows',coalesce((
  select jsonb_agg(to_jsonb(p)||jsonb_build_object('source_module','task','is_engineering',
   p.origin='crm' or ((select public.has_access('service')) and
    (exists(select 1 from public.service_engineering_entries e where e.module='task' and e.id=p.source_id)
     or exists(select 1 from public.service_history_handoffs h where h.team_task_id=p.source_id))))
   order by p.activity_date desc nulls last,p.origin,p.source_id) from paged p
 ),'[]'::jsonb)) from bounds);
end $$;

revoke all on function public.completed_task_page(text,integer) from public,anon,service_role;
grant execute on function public.completed_task_page(text,integer) to authenticated;
commit;
