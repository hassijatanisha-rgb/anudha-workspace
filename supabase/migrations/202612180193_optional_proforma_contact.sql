begin;
set local lock_timeout='3s';
do $change$
declare
  body text;
  guard text := $g$not exists(select 1 from public.contacts where id=p_contact_id and organization_id=p_organization_id and deleted_at is null and status<>'incorrect')$g$;
  optional_guard text := '(p_contact_id is not null and ' || guard || ')';
begin
  select pg_get_functiondef(p.oid) into strict body from pg_proc p
  where p.pronamespace='public'::regnamespace and p.proname='save_sales_proforma';
  if strpos(body,optional_guard)=0 then
    if array_length(string_to_array(body,guard),1) is distinct from 2 then
      raise exception 'Unexpected pro forma contact validation';
    end if;
    execute replace(replace(body,guard,optional_guard),'Choose an active client branch and one of its valid contacts','Choose an active client branch. Any selected contact must belong to it.');
  end if;
end $change$;
alter table public.sales_proformas alter column contact_id drop not null;
alter table public.sales_delivery_notes alter column contact_id drop not null;
commit;
