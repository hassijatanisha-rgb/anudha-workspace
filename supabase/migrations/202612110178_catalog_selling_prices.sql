begin;

-- Only these three current-price columns cross the accounting read boundary.
-- The private view is bound at function creation, without schema lookup rights for staff.
create schema if not exists catalog_price_private;
revoke all on schema catalog_price_private from public,anon,authenticated;
create or replace view catalog_price_private.current_prices with (security_barrier=true) as
 select product_id,currency,unit_price_minor
 from public.product_sale_prices
 where (select public.inventory_active_staff()) is true;
revoke all on catalog_price_private.current_prices from public,anon,authenticated;
grant select on catalog_price_private.current_prices to authenticated;

-- Keep the product lookup under caller RLS, including when invoked outside catalog_page.
create or replace function public.catalog_selling_prices(p_product_id uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog
return (
 select coalesce(jsonb_object_agg(s.currency,s.unit_price_minor::text),'{}'::jsonb)
 from public.products p join catalog_price_private.current_prices s on s.product_id=p.id
 where p.id=p_product_id and p.deleted_at is null
);
revoke all on function public.catalog_selling_prices(uuid) from public,anon;
grant execute on function public.catalog_selling_prices(uuid) to authenticated;

-- Add prices to the bounded result, after filtering, sorting and pagination.
do $migration$
declare
 target regprocedure := 'public.catalog_page(text,text,text,text,integer,uuid,uuid)'::regprocedure;
 original text;
 revised text;
begin
 select prosrc into strict original from pg_proc where oid=target and not prosecdef and provolatile='s';
 if md5(original)='16d7dc6781068b31edbaced55fc4e2a2' then return; end if;
 if md5(original)<>'10b622655de436a6ebe9d88ee978918b' then
  raise exception 'Expected the catalogue function from migration 177';
 end if;
 revised := replace(original,$old$'catalog_current',true,$old$,
  $new$'catalog_current',true,'selling_prices',public.catalog_selling_prices(id),$new$);
 if md5(revised)<>'16d7dc6781068b31edbaced55fc4e2a2' then
  raise exception 'Unexpected catalogue selling price definition';
 end if;
 execute replace(pg_get_functiondef(target),original,revised);
end $migration$;
commit;
