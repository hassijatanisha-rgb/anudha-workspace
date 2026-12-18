begin;
create table public.machine_packing_lists (
 line_id uuid references public.sales_delivery_lines(id) on delete cascade,
 unit_no integer check(unit_no>0),
 items jsonb not null,
 revision integer not null,
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key(line_id,unit_no)
);
alter table public.machine_packing_lists enable row level security;
revoke all on public.machine_packing_lists from public,anon,authenticated;

-- Stores opens the whole delivery. Engineering opens only the unit on its installation job.
create function public.machine_packing_list(p_delivery uuid,p_job uuid,p_change jsonb default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 d public.sales_delivery_notes;
 j public.service_cases;
 a public.equipment_assets;
 u record; prior public.machine_packing_lists; result jsonb:='[]'; editable boolean;
 rows_in jsonb:=p_change->'items'; changed boolean:=false; entry jsonb; pos integer;
begin
 if not public.inventory_active_staff() or auth.uid() is null or (p_job is null)=(p_delivery is null) then
  raise exception 'Invalid checklist access'; end if;
 if p_job is null then
  perform public.require_access('deliveries');
  select * into d from public.sales_delivery_notes where id=p_delivery and status='packing' for share;
  if not found or not coalesce(d.packer_user_id=auth.uid() or public.packing_supervisor(),false) then
   raise exception 'Only the current packer or Stores supervisor can update this list'; end if;
  editable:=true;
 else
  perform public.require_access('service');
  select * into j from public.service_cases where id=p_job and case_type='installation' for share;
  if not found then raise exception 'Installation unavailable'; end if;
  select * into a from public.equipment_assets where id=j.asset_id;
  p_delivery:=j.source_delivery_note_id;
  editable:=j.status not in ('completed','cancelled') and coalesce(j.assigned_user_id=auth.uid() or exists(
    select 1 from public.staff where user_id=auth.uid() and active and role='owner'),false);
 end if;
 if p_change is not null and (not editable or jsonb_typeof(rows_in) is distinct from 'array'
    or jsonb_array_length(rows_in)>100 or pg_column_size(p_change)>100000) then raise exception 'Invalid checklist update'; end if;
 for u in
  select l.id,p.name,n,lot.batch_number from public.sales_delivery_lines l
  join public.products p on p.id=l.product_id left join public.inventory_lots lot on lot.id=l.lot_id
  cross join lateral generate_series(1,l.quantity::integer) n
  where l.delivery_note_id=p_delivery and
   ((p_job is null and (select category from public.product_inventory_classifications where product_id=l.product_id order by version desc limit 1)='machines')
    or (p_job is not null and l.id=a.source_delivery_line_id and n=a.unit_number))
  order by l.id,n
 loop
  select * into prior from public.machine_packing_lists where line_id=u.id and unit_no=u.n;
  if p_change->>'line'=u.id::text and (p_change->>'unit')::integer=u.n then
   if (p_change->>'revision')::integer is distinct from coalesce(prior.revision,0) then
    raise exception 'Checklist changed. Reopen it to see the latest items.'; end if;
   pos:=0;
   for entry in select value from jsonb_array_elements(rows_in) loop
    if jsonb_typeof(entry->'name') is distinct from 'string' or length(trim(entry->>'name')) not between 1 and 150
     or jsonb_typeof(entry->'qty') is distinct from 'string' or length(trim(entry->>'qty')) not between 1 and 40
     or jsonb_typeof(entry->'packed') is distinct from 'boolean' or jsonb_typeof(entry->'verified') is distinct from 'boolean'
     or entry-array['name','qty','packed','verified'] <> '{}'::jsonb then raise exception 'Check item name and quantity'; end if;
    if p_job is null and (entry->>'verified')::boolean then raise exception 'Only Engineering can verify items'; end if;
    if p_job is not null and (entry-'verified') is distinct from (prior.items->pos)-'verified' then
     raise exception 'Engineering can only verify or collect existing items'; end if;
    pos:=pos+1;
   end loop;
   if p_job is not null and pos is distinct from jsonb_array_length(prior.items) then raise exception 'Cannot remove packed items'; end if;
   insert into public.machine_packing_lists as m(line_id,unit_no,items,revision,updated_by)
    values(u.id,u.n,rows_in,1,auth.uid())
    on conflict(line_id,unit_no) do update set items=excluded.items,revision=m.revision+1,updated_by=auth.uid(),updated_at=now()
    where m.revision=(p_change->>'revision')::integer returning * into prior;
   if not found then raise exception 'Checklist changed. Reopen to refresh.'; end if;
   changed:=true;
  end if;
  result:=result||jsonb_build_object('line',u.id,'unit',u.n,'name',u.name,'batch',u.batch_number,
   'revision',coalesce(prior.revision,0),'items',coalesce(prior.items,'[]'),'editable',editable);
 end loop;
 if p_change is not null and not changed then raise exception 'Machine unavailable. Refresh the order.'; end if;
 return result;
end $$;
revoke all on function public.machine_packing_list(uuid,uuid,jsonb) from public,anon;
grant execute on function public.machine_packing_list(uuid,uuid,jsonb) to authenticated;
commit;
