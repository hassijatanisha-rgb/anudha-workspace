-- Optional lot rules do not contribute to catalogue review. Keep them in the
-- response for corrections and retain the separate stock verification checks.
begin;
do $migration$
declare
 target regprocedure := 'public.catalog_page(text,text,text,text,integer,uuid,uuid)'::regprocedure;
 original text;
 revised text;
 checks constant text := $checks$    +case when coalesce(jsonb_typeof(source->'batch_required'),'')<>'boolean' then 1 else 0 end
    +case when coalesce(jsonb_typeof(source->'expiry_required'),'')<>'boolean' then 1 else 0 end
$checks$;
begin
 select prosrc into strict original from pg_proc where oid=target and not prosecdef and provolatile='s';
 if md5(original)='10b622655de436a6ebe9d88ee978918b' then return; end if;
 if md5(original)<>'d0ef89c1581d9cc7efa47b3b3a65af35' then
  raise exception 'Expected the catalogue function from migration 176';
 end if;
 revised := replace(original,checks,'');
 if md5(revised)<>'10b622655de436a6ebe9d88ee978918b' then
  raise exception 'Unexpected catalogue review definition';
 end if;
 execute replace(pg_get_functiondef(target),original,revised);
end $migration$;
commit;
