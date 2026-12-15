begin;
set local lock_timeout = '2s';

-- These read RPCs run as the caller to preserve row-level security. The generic
-- require_access helper is private to definer RPCs; has_access is the public staff/MFA predicate.
do $migration$
declare
 target regprocedure;
 definition text;
 old_guard constant text := 'perform public.require_access(''service'');';
 new_guard constant text := 'if public.has_access(''service'') is not true then raise exception ''Service access is required'' using errcode=''42501''; end if;';
begin
 foreach target in array array[
  'public.service_portal_page(text,text,text,integer,text,text,date,text,boolean)'::regprocedure,
  'public.service_history_page(text,text,integer)'::regprocedure,
  'public.service_portal_detail(text,uuid)'::regprocedure,
  'public.service_history_targets(text,uuid,text)'::regprocedure,
  'public.service_engineering_case_choices(text)'::regprocedure
 ] loop
  select pg_get_functiondef(p.oid) into strict definition
  from pg_proc p join pg_language l on l.oid=p.prolang
  where p.oid=target and not p.prosecdef and l.lanname='plpgsql';
  if strpos(definition,new_guard)>0 and strpos(definition,old_guard)=0 then continue; end if;
  if length(definition)-length(replace(definition,old_guard,''))<>length(old_guard) then
   raise exception 'Unexpected Service access check on %',target;
  end if;
  execute replace(definition,old_guard,new_guard);
 end loop;
end $migration$;
commit;
