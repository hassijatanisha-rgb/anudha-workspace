begin;
-- Named grants are provisioned separately. A login must also retain active stock access.
create table public.inventory_entry_grants(
 user_id uuid primary key references public.staff(user_id) on delete cascade,
 granted_at timestamptz not null default now()
);
alter table public.inventory_entry_grants enable row level security;
revoke all on public.inventory_entry_grants from public,anon,authenticated;

create function public.has_inventory_entry_grant() returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(public.has_access('stock'),false) and exists(
  select 1 from public.inventory_entry_grants where user_id=auth.uid())
$$;
revoke all on function public.has_inventory_entry_grant() from public,anon;
grant execute on function public.has_inventory_entry_grant() to authenticated;

-- Keep the existing receiving, accounting and serial transactions. Only version zero inserts a new lot.
do $migration$
declare
 fn regprocedure;
 definition text;
 guard constant text:='if not public.inventory_owner() then raise exception ''Owner access is required''; end if;';
 replacement constant text:='if not public.inventory_owner() and not (p_expected_version is not distinct from 0 and public.has_inventory_entry_grant()) then raise exception ''Owner or new stock entry access required'' using errcode=''42501''; end if;';
begin
 foreach fn in array array[
  'public.set_inventory_opening_balance(uuid,integer,uuid,uuid,uuid,text,date,integer,integer,text)',
  'public.set_inventory_opening_balance_internal(uuid,integer,uuid,uuid,uuid,text,date,integer,integer,text)',
  'public.receive_serialized_inventory(uuid,integer,uuid,uuid,uuid,text,date,integer,integer,text,text[])'
 ]::regprocedure[] loop
  definition:=pg_get_functiondef(fn);
  if length(definition)-length(replace(definition,guard,''))<>length(guard) then
   raise exception 'Unexpected stock access check in %',fn;
  end if;
  execute replace(definition,guard,replacement);
 end loop;
 if has_function_privilege('authenticated','public.set_inventory_opening_balance_internal(uuid,integer,uuid,uuid,uuid,text,date,integer,integer,text)','EXECUTE') then
  raise exception 'Internal receiving function must remain private';
 end if;
 definition:=pg_get_functiondef('public.catalog_page(text,text,text,text,integer,uuid,uuid)'::regprocedure);
 if strpos(definition,'''original'',original,''review'',review')=0 then raise exception 'Catalogue detail contract changed'; end if;
 execute replace(definition,'''original'',original,''review'',review',
  '''can_rename'',case when p_product_id is not null then public.has_inventory_entry_grant() else false end,''original'',original,''review'',review');
end $migration$;

create function public.rename_inventory_item(p_id uuid,p_revision integer,p_review_version integer,p_name text)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous public.product_detail_reviews; new_name text:=btrim(p_name);
begin
 if not public.has_inventory_entry_grant() then raise exception 'Product rename access required' using errcode='42501'; end if;
 if new_name is null or length(new_name) not between 1 and 500 or new_name !~ '[^[:space:]]' then raise exception 'Enter a product name'; end if;
 perform 1 from public.products where id=p_id and deleted_at is null and revision=p_revision for update;
 if not found then raise exception 'Product changed. Reopen it before renaming.' using errcode='40001'; end if;
 select * into previous from public.product_detail_reviews where product_id=p_id order by version desc limit 1;
 if p_review_version is distinct from coalesce(previous.version,0) then raise exception 'Product review changed. Reopen it before renaming.' using errcode='40001'; end if;
 update public.products set name=new_name, revision=revision+1 where id=p_id;
 -- The catalogue displays the latest review when one exists. Preserve all its other fields.
 if previous.id is not null then
  insert into public.product_detail_reviews(id,product_id,version,name,company,specification,sale_status,batch_required,expiry_required,reason,created_by)
  values(gen_random_uuid(),p_id,previous.version+1,new_name,previous.company,previous.specification,previous.sale_status,previous.batch_required,previous.expiry_required,'Product name corrected',auth.uid());
 end if;
 return p_revision+1;
end $$;
revoke all on function public.rename_inventory_item(uuid,integer,integer,text) from public,anon;
grant execute on function public.rename_inventory_item(uuid,integer,integer,text) to authenticated;
commit;
