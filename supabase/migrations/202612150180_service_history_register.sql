begin;
set local lock_timeout = '2s';

-- Native fields are kept together so a CRM job, serial list, note or due date never changes identity.
create table public.service_history_records (
 source_module text not null check (source_module in ('case','task')),
 source_id uuid not null,
 native_fields jsonb not null check (jsonb_typeof(native_fields)='object' and octet_length(native_fields::text)<=262144),
 source_number text generated always as (case source_module when 'case' then native_fields->>'Case Number' else native_fields->>'Task No' end) stored not null,
 source_owner text generated always as (native_fields->>'Owner') stored not null,
 source_status text generated always as (case source_module when 'case' then native_fields->>'Status' else native_fields->>'Activity Status' end) stored,
 title text generated always as (case source_module when 'case' then coalesce(nullif(native_fields->>'Subject',''),native_fields->>'Fault') else native_fields->>'Subject' end) stored,
 source_account text generated always as (case when source_module='case' then native_fields->>'Account Name' when lower(native_fields->>'Related To Module') in ('account','accounts') then native_fields->>'Related To' end) stored,
 verified_organization_id uuid references public.organizations(id),
 verified_staff_id uuid references public.staff(user_id),
 primary key (source_module,source_id),
 check ((native_fields->>'id') is not null and (native_fields->>'id')::uuid=source_id),
 check (length(btrim(source_number)) between 1 and 250 and length(btrim(source_owner)) between 1 and 250 and length(coalesce(source_status,''))<=250)
);
create index service_history_number on public.service_history_records(source_number,source_module,source_id);
create table public.service_history_handoffs (
 source_module text not null,
 source_id uuid not null,
 live_case_id uuid references public.service_cases(id),
 team_task_id uuid references public.team_tasks(id),
 organization_id uuid references public.organizations(id),
 asset_id uuid references public.equipment_assets(id),
 confirmed_by uuid not null references public.staff(user_id),
 confirmed_at timestamptz not null default now(),
 primary key (source_module,source_id),
 foreign key (source_module,source_id) references public.service_history_records(source_module,source_id),
 check ((source_module='case' and live_case_id is not null and team_task_id is null and organization_id is not null and asset_id is not null)
     or (source_module='task' and team_task_id is not null and live_case_id is null and organization_id is null and asset_id is null))
);
alter table public.service_history_records enable row level security;
alter table public.service_history_handoffs enable row level security;
revoke all on public.service_history_records,public.service_history_handoffs from public,anon,authenticated,service_role;
grant select on public.service_history_records,public.service_history_handoffs to authenticated;
create policy service_history_read on public.service_history_records for select to authenticated using (
 (select public.inventory_active_staff()) and (select public.has_access('service'))
);
create policy service_history_handoff_read on public.service_history_handoffs for select to authenticated using (
 (select public.inventory_active_staff()) and (select public.has_access('service')) and
 (team_task_id is null or exists(select 1 from public.team_tasks t where t.id=team_task_id))
);

create function public.service_history_store_batch(p_records jsonb) returns integer
language plpgsql security invoker set search_path=public,pg_temp as $$
declare item jsonb; f jsonb; m text; k uuid; org uuid; employee uuid; saved public.service_history_records;
begin
 if jsonb_typeof(p_records) is distinct from 'array' then raise exception 'Supply a history batch'; end if;
 if jsonb_array_length(p_records) not between 1 and 200 or octet_length(p_records::text)>8388608 then raise exception 'Use 1 to 200 records and at most 8 MB per batch'; end if;
 -- Bulk files share one transaction across batches. A single import lock also serializes new-key races.
 perform pg_advisory_xact_lock(hashtextextended('service-history-import',0));
 for item in select value from jsonb_array_elements(p_records) order by value->>'source_module',value->>'source_id' loop
  m:=item->>'source_module'; k:=(item->>'source_id')::uuid; f:=item->'native_fields';
  org:=nullif(item->>'verified_organization_id','')::uuid; employee:=nullif(item->>'verified_staff_id','')::uuid;
  if m is null or m not in ('case','task') or k is null or jsonb_typeof(f) is distinct from 'object'
   or (f->>'id')::uuid is distinct from k then raise exception 'Verify the native module and source UUID'; end if;
  -- A report may add fields omitted by the original export, including nullable dates. Never replace an observed value.
  select * into saved from public.service_history_records where source_module=m and source_id=k for update;
  if saved.source_id is not null and (exists(select 1 from jsonb_each(f) e where saved.native_fields ? e.key and saved.native_fields->e.key is distinct from e.value)
   or (org is not null and saved.verified_organization_id is not null and saved.verified_organization_id<>org)
   or (employee is not null and saved.verified_staff_id is not null and saved.verified_staff_id<>employee)) then
   raise exception 'Conflicting source or verified mapping for % %',m,k;
  end if;
  if org is not null and org is distinct from saved.verified_organization_id and not exists(select 1 from public.organizations where id=org and deleted_at is null) then raise exception 'Verify the ERP client'; end if;
  if employee is not null and employee is distinct from saved.verified_staff_id and not exists(select 1 from public.staff s where s.user_id=employee and s.display_name=coalesce(f->>'Owner',saved.source_owner)
    and s.active and s.department='service') then raise exception 'Verify the matching Service employee'; end if;
  if saved.source_id is null then
   insert into public.service_history_records(source_module,source_id,native_fields,verified_organization_id,verified_staff_id) values(m,k,f,org,employee);
  elsif not (saved.native_fields @> f) or (org is not null and saved.verified_organization_id is null) or (employee is not null and saved.verified_staff_id is null) then
   update public.service_history_records set native_fields=native_fields||f,verified_organization_id=coalesce(verified_organization_id,org),verified_staff_id=coalesce(verified_staff_id,employee)
    where source_module=m and source_id=k;
  end if;
 end loop;
 return jsonb_array_length(p_records);
end $$;

-- A database owner may invoke this same validator from an authorized private staging transaction.
revoke all on function public.service_history_store_batch(jsonb) from public,anon,authenticated,service_role;
create function public.service_history_import(p_records jsonb) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.inventory_owner() or not public.inventory_active_staff() then raise exception 'Active owner access required' using errcode='42501'; end if;
 return public.service_history_store_batch(p_records);
end $$;

create function public.service_history_page(p_search text default '',p_module text default 'all',p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_search is null or length(p_search)>200 or p_page is null or p_page not between 0 and 1000000 or p_module is null or p_module not in ('all','case','task') then raise exception 'Invalid search or page'; end if;
 return (with matches as materialized (
  select r.source_module,r.source_id,r.source_number,r.source_owner,r.source_status,left(r.title,320) as title,left(coalesce(r.source_account,o.name),320) as account,
         r.native_fields->>'Created At' as original_created
  from public.service_history_records r left join public.organizations o on o.id=r.verified_organization_id and o.deleted_at is null
  where (p_module='all' or r.source_module=p_module) and
    (trim(p_search)='' or strpos(lower(concat_ws(' ',r.source_number,r.source_owner,r.source_status,r.title,r.source_account,o.name,
     r.native_fields->>'Fault',r.native_fields->>'Product',r.native_fields->>'Model',r.native_fields->>'Serial Number',r.native_fields->>'Related To',r.source_id::text)),lower(trim(p_search)))>0)
 ), counts as (select count(*) n,least(p_page,greatest(0,(count(*)-1)/50)) pg from matches),
 paged as (select * from matches order by source_number,source_module,source_id limit 50 offset(select pg*50 from counts))
 select jsonb_build_object('total',n,'page',pg,'rows',coalesce((select jsonb_agg(to_jsonb(p) order by source_number,source_module,source_id) from paged p),'[]'::jsonb)) from counts);
end $$;

create function public.service_history_targets(p_module text,p_source_id uuid,p_search text)
returns table(target_id uuid,number text,summary text,customer_id uuid,asset_id uuid) language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare src public.service_history_records;
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_search is null or length(trim(p_search)) not between 2 and 160 then raise exception 'Enter 2 to 160 search characters'; end if;
 select * into strict src from public.service_history_records where source_module=p_module and source_id=p_source_id;
 if p_module='case' and src.source_status='Active' then
  return query select c.id,c.case_number,concat_ws(' · ',o.name,p.name,a.model,coalesce(a.serial_number,'Serial unknown'),c.site_location),
    c.organization_id,c.asset_id from public.service_cases c join public.equipment_assets a on a.id=c.asset_id and a.organization_id=c.organization_id
    join public.organizations o on o.id=c.organization_id and o.deleted_at is null join public.products p on p.id=a.product_id
    where c.status not in ('completed','cancelled') and a.status<>'retired' and (src.verified_organization_id is null or src.verified_organization_id in (c.organization_id,c.site_organization_id))
    and strpos(lower(concat_ws(' ',c.case_number,o.name,p.name,a.model,a.serial_number)),lower(trim(p_search)))>0 order by c.case_number,c.id limit 25;
 elsif p_module='task' and src.source_status='Inprocess' then
  return query select t.id,t.task_number,concat_ws(' · ',t.title,s.display_name),null::uuid,null::uuid from public.team_tasks t
    join public.staff s on s.user_id=t.assignee_user_id and s.active and (s.role='owner' or 'service'=any(s.access))
    where t.status='open' and (src.verified_staff_id is null or t.assignee_user_id=src.verified_staff_id)
    and strpos(lower(concat_ws(' ',t.task_number,t.title,s.display_name)),lower(trim(p_search)))>0 order by t.task_number,t.id limit 25;
 end if;
end $$;

create function public.service_history_handoff(p_module text,p_source_id uuid,p_target_id uuid,p_customer_id uuid,p_asset_id uuid,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare src public.service_history_records; existing public.service_history_handoffs; t public.team_tasks; c public.service_cases;
begin
 perform public.require_access('service');
 if not public.inventory_active_staff() then raise exception 'Active Service access required' using errcode='42501'; end if;
 if p_confirmed is distinct from true or p_target_id is null then raise exception 'Select and confirm the outstanding work'; end if;
 select * into strict src from public.service_history_records where source_module=p_module and source_id=p_source_id for update;
 if ((p_module='case' and src.source_status='Active') or (p_module='task' and src.source_status='Inprocess')) is not true then raise exception 'Only confirmed outstanding work can be linked'; end if;
 if p_module='task' then
  select * into t from public.team_tasks where id=p_target_id and (auth.uid() in (assignee_user_id,assigned_by) or public.inventory_owner()) for share;
  if not found or p_customer_id is not null or p_asset_id is not null then raise exception 'Choose an accessible team task'; end if;
 end if;
 select * into existing from public.service_history_handoffs where source_module=p_module and source_id=p_source_id;
 if found then
  if coalesce(existing.live_case_id,existing.team_task_id)=p_target_id and existing.organization_id is not distinct from p_customer_id and existing.asset_id is not distinct from p_asset_id then return p_target_id; end if;
  raise exception 'This source record already has a different handoff';
 end if;
 if p_module='case' then
  select * into c from public.service_cases where id=p_target_id and status not in ('completed','cancelled') for share;
  if not found or p_customer_id is distinct from c.organization_id or p_asset_id is distinct from c.asset_id or
    (src.verified_organization_id is not null and src.verified_organization_id<>c.organization_id and src.verified_organization_id is distinct from c.site_organization_id) then raise exception 'Verify the open case, customer and machine'; end if;
  perform 1 from public.equipment_assets a join public.organizations o on o.id=a.organization_id and o.deleted_at is null
   where a.id=p_asset_id and a.organization_id=p_customer_id and a.product_id=c.product_id and a.status<>'retired' for share of a,o;
  if not found then raise exception 'Verify the current customer and machine'; end if;
  insert into public.service_history_handoffs(source_module,source_id,live_case_id,organization_id,asset_id,confirmed_by)
    values(p_module,p_source_id,p_target_id,p_customer_id,p_asset_id,auth.uid());
 else
  if t.status<>'open' or (src.verified_staff_id is not null and t.assignee_user_id<>src.verified_staff_id)
   or not exists(select 1 from public.staff s where s.user_id=t.assignee_user_id and s.active and (s.role='owner' or 'service'=any(s.access))) then
   raise exception 'Choose an open task for the matching Service employee'; end if;
  insert into public.service_history_handoffs(source_module,source_id,team_task_id,confirmed_by) values(p_module,p_source_id,p_target_id,auth.uid());
 end if;
 return p_target_id;
end $$;

revoke all on function public.service_history_import(jsonb),public.service_history_page(text,text,integer),public.service_history_targets(text,uuid,text),public.service_history_handoff(text,uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.service_history_import(jsonb),public.service_history_page(text,text,integer),public.service_history_targets(text,uuid,text),public.service_history_handoff(text,uuid,uuid,uuid,uuid,boolean) to authenticated;
commit;
