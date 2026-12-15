-- Authorized database owner: psql -X -v ON_ERROR_STOP=1 -f scripts/import-service-history.sql < private-history.csv
-- The CSV header is source_module,source_id,native_fields,verified_organization_id,verified_staff_id.
-- For the SQL Editor under the database owner, use the same service_history_store_batch(JSON array)
-- with private batches inside a transaction. It is not executable by browser roles.
\set ON_ERROR_STOP on
begin;
create temporary table staged_service_history (
 seq bigint generated always as identity, source_module text, source_id uuid, native_fields jsonb,
 verified_organization_id uuid, verified_staff_id uuid, unique(source_module,source_id)
) on commit drop;
\copy staged_service_history(source_module,source_id,native_fields,verified_organization_id,verified_staff_id) from pstdin with (format csv, header true)
do $$
declare batch jsonb; accepted integer:=0;
begin
 if not exists(select 1 from staged_service_history) then raise exception 'The staging file is empty'; end if;
 for batch in select jsonb_agg(to_jsonb(s)-'seq' order by seq) from staged_service_history s group by (seq-1)/20 order by (seq-1)/20 loop
  accepted:=accepted+public.service_history_store_batch(batch);
 end loop;
 if accepted<>(select count(*) from staged_service_history) then raise exception 'Staged row count differs from accepted count'; end if;
end $$;
select source_module,count(*) as reconciled_rows from staged_service_history group by source_module order by source_module;
commit;
