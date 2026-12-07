-- New catalogue entries acquire their classification and opening sale price in the
-- same transaction. Existing catalogue rows and historical prices are untouched.
begin;

create function public.validate_new_product_entry() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
 details jsonb := new.source;
 category text := details->>'category';
 expiry text := details->>'reference_expiry_date';
begin
 perform public.require_access('records');
 if new.name is null or new.name !~ '[^[:space:]]' or length(new.name)>500 then
  raise exception 'Enter a product name (up to 500 characters).' using errcode='22023';
 end if;
 if jsonb_typeof(details->'category') is distinct from 'string' or
    category not in ('machines','furniture','reagents','consumables','spares','non_stock') then
  raise exception 'Choose a product category.' using errcode='22023';
 end if;
 if jsonb_typeof(details->'company') is distinct from 'string' or
    (details->>'company') !~ '[^[:space:]]' or length(details->>'company')>500 then
  raise exception 'Enter the product brand (up to 500 characters).' using errcode='22023';
 end if;
 if (details ? 'model' and jsonb_typeof(details->'model') <> 'string') or
    (details ? 'specification' and jsonb_typeof(details->'specification') <> 'string') or
    length(details->>'model')>2000 or length(details->>'specification')>2000 or
    concat(details->>'model',details->>'specification') !~ '[^[:space:]]' then
  raise exception 'Enter a model number or product description (up to 2000 characters each).' using errcode='22023';
 end if;
 if details ? 'reference_batch_number' and (jsonb_typeof(details->'reference_batch_number') <> 'string' or
    length(details->>'reference_batch_number')>120) then
  raise exception 'Use up to 120 characters for the batch number.' using errcode='22023';
 end if;
 if details ? 'reference_expiry_date' then
  if jsonb_typeof(details->'reference_expiry_date') <> 'string' or expiry !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
   raise exception 'Enter a valid expiry date.' using errcode='22023';
  end if;
  begin
   perform expiry::date;
  exception when datetime_field_overflow or invalid_datetime_format then
   raise exception 'Enter a valid expiry date.' using errcode='22023';
  end;
 end if;
 if details ?| array['initial_price_minor','initial_price_currency'] then
  raise exception 'Use Add product to record the selling price in the price ledger.' using errcode='22023';
 end if;
 return null;
end $$;
revoke all on function public.validate_new_product_entry() from public,anon,authenticated;

create trigger products_validate_entry after insert on public.products
 for each row execute function public.validate_new_product_entry();

-- A legacy import cannot commit an unpriced row. A deferred check permits creating
-- the product and its approved price inside one transaction, without staging a
-- readable price in the product, its audit row or its RETURNING value.
create function public.require_new_product_price() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
 if not exists(select 1 from public.product_sale_prices where product_id=new.id) then
  raise exception 'A new product requires a selling price. Use Add product to save the item and price together.' using errcode='23514';
 end if;
 return null;
end $$;
revoke all on function public.require_new_product_price() from public,anon,authenticated;
create constraint trigger products_require_initial_price after insert on public.products
 deferrable initially deferred for each row execute function public.require_new_product_price();

-- A repeat after a lost response must not claim an older or different product.
create or replace function public.add_product(p_id uuid,p_name text,p_sku text default '',p_source jsonb default '{}'::jsonb)
returns public.products language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
 saved public.products;
 details jsonb := p_source;
 initial_currency text := details->>'initial_price_currency';
 amount numeric;
begin
 perform public.require_access('records');
 if p_id is null then raise exception 'Product id is required'; end if;
 if (public.inventory_owner() or public.accounting_access()) is not true then
  raise exception 'Only the owner or approved accounting users can set product prices' using errcode='42501';
 end if;
 if jsonb_typeof(details->'initial_price_minor') is distinct from 'number' or
    jsonb_typeof(details->'initial_price_currency') is distinct from 'string' or
    initial_currency not in ('TZS','USD','EUR') then
  raise exception 'Enter a selling price and choose its currency.' using errcode='22023';
 end if;
 amount := (details->>'initial_price_minor')::numeric;
 if amount <> trunc(amount) or amount not between 0 and 9000000000000000 then
  raise exception 'Enter a valid selling price in whole minor units.' using errcode='22023';
 end if;
 insert into public.products(id,name,sku,source) values(p_id,btrim(p_name),btrim(coalesce(p_sku,'')),details - 'initial_price_minor' - 'initial_price_currency')
 on conflict(id) do nothing returning * into saved;
 if saved.id is null then
  select * into saved from public.products where id=p_id;
  if saved.id is null or saved.deleted_at is not null or saved.name is distinct from btrim(p_name)
     or saved.sku is distinct from btrim(coalesce(p_sku,'')) or saved.source is distinct from (details - 'initial_price_minor' - 'initial_price_currency')
     or not exists(select 1 from public.product_sale_price_events where product_id=p_id and version=1
       and currency=initial_currency and actor_user_id=auth.uid()
       and reason='Initial catalogue price' and to_jsonb(unit_price_minor)=p_source->'initial_price_minor') then
   raise exception 'This product ID has already been used. Reopen the catalogue to check the saved product.' using errcode='22023';
  end if;
 else
  perform public.set_product_sale_price(gen_random_uuid(),saved.id,initial_currency,0,amount::bigint,'Initial catalogue price');
  -- Set the first category only for the row just inserted. The separate
  -- revision workflow for existing stock retains its own permission checks.
  insert into public.product_inventory_classifications(id,product_id,version,category,reason,created_by)
  values(gen_random_uuid(),saved.id,1,details->>'category','Initial catalogue category',auth.uid());
 end if;
 return saved;
end $$;
revoke all on function public.add_product(uuid,text,text,jsonb) from public,anon;
grant execute on function public.add_product(uuid,text,text,jsonb) to authenticated;

commit;
