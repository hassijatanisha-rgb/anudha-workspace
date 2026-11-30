begin;

create table public.staff_calls (
 id uuid primary key,
 direction text not null check(direction in ('inbound','outbound')),
 outcome text not null,
 occurred_at timestamptz not null check(isfinite(occurred_at)),
 work_line text not null check(length(trim(work_line)) between 1 and 80),
 remote_number text not null default '' check(length(remote_number)<=60),
 remote_digits text generated always as (regexp_replace(remote_number,'[^0-9]','','g')) stored,
 organization_id uuid references public.organizations(id),
 contact_id uuid references public.contacts(id),
 caller_name text not null default '' check(length(caller_name)<=200),
 note text not null default '' check(length(note)<=2000),
 callback_to_id uuid references public.staff_calls(id),
 recorded_by uuid not null references auth.users(id),
 handled_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id),
 version integer not null default 1 check(version>0),
 lead_id uuid unique references public.sales_leads(id),
 converted_by uuid references auth.users(id),
 converted_at timestamptz,
 check((direction='inbound' and outcome in ('answered','missed','wrong_number')) or
       (direction='outbound' and outcome in ('answered','no_answer','attempted','wrong_number'))),
 check((direction='inbound' and remote_number='') or
       (remote_number ~ '^[+]?[0-9() .-]+$' and length(remote_digits) between 6 and 15)),
 check(contact_id is null or organization_id is not null),
 check(callback_to_id is null or (direction='outbound' and callback_to_id<>id)),
 check((handled_by is null)=(direction='inbound' and outcome='missed')),
 check((lead_id is null and converted_by is null and converted_at is null) or
       (lead_id is not null and converted_by is not null and converted_at is not null and outcome='answered'))
);
create index staff_calls_recent on public.staff_calls(occurred_at desc,id desc);
create index staff_calls_remote_digits on public.staff_calls(remote_digits) where remote_digits<>'';
create index staff_calls_callback on public.staff_calls(callback_to_id) where callback_to_id is not null;
alter table public.staff_calls enable row level security;
revoke all on public.staff_calls from public,anon,authenticated,service_role;
grant select on public.staff_calls to authenticated;
create policy staff_calls_read on public.staff_calls for select to authenticated using ((select public.has_access('leads')));

-- Validate the relationship from both ends when correcting an existing call.
create function public.staff_call_callback_matches(original public.staff_calls,returned public.staff_calls)
returns boolean language sql immutable set search_path=pg_catalog,public as $$
 select coalesce(original.id<>returned.id and original.direction='inbound' and original.outcome in ('missed','wrong_number')
  and returned.direction='outbound' and returned.occurred_at>=original.occurred_at
  and (original.organization_id is null or returned.organization_id is null or original.organization_id=returned.organization_id)
  and (original.contact_id is null or returned.contact_id is null or original.contact_id=returned.contact_id)
  and (original.organization_id=returned.organization_id or (original.remote_digits<>'' and original.remote_digits=returned.remote_digits)),false)
$$;
revoke all on function public.staff_call_callback_matches(public.staff_calls,public.staff_calls) from public,anon,authenticated,service_role;

create function public.save_staff_call(p_id uuid,p_expected_version integer,p_fields jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor uuid:=auth.uid(); previous public.staff_calls; entry public.staff_calls; original public.staff_calls;
 same_fields boolean;
begin
 perform public.require_access('leads');
 if p_id is null or p_expected_version is null or p_expected_version<0 or jsonb_typeof(p_fields) is distinct from 'object'
  or pg_column_size(p_fields)>16384 or p_fields-array['direction','outcome','occurred_at','work_line','remote_number',
   'organization_id','contact_id','caller_name','note','callback_to_id']<>'{}'::jsonb then
  raise exception 'Send a call ID, its current version, and only editable call details';
 end if;
 entry.id:=p_id;
 entry.direction:=p_fields->>'direction'; entry.outcome:=p_fields->>'outcome';
 entry.work_line:=trim(coalesce(p_fields->>'work_line','')); entry.remote_number:=trim(coalesce(p_fields->>'remote_number',''));
 entry.remote_digits:=regexp_replace(entry.remote_number,'[^0-9]','','g');
 entry.caller_name:=trim(coalesce(p_fields->>'caller_name','')); entry.note:=trim(coalesce(p_fields->>'note',''));
 begin
  entry.occurred_at:=nullif(p_fields->>'occurred_at','')::timestamptz;
  entry.organization_id:=nullif(p_fields->>'organization_id','')::uuid;
  entry.contact_id:=nullif(p_fields->>'contact_id','')::uuid;
  entry.callback_to_id:=nullif(p_fields->>'callback_to_id','')::uuid;
 exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  raise exception 'Choose a valid call time, client, contact and callback reference';
 end;
 if entry.occurred_at is null or not isfinite(entry.occurred_at) then raise exception 'Enter the time the call took place'; end if;
 if entry.direction is null or entry.outcome is null or not (
   (entry.direction='inbound' and entry.outcome in ('answered','missed','wrong_number')) or
   (entry.direction='outbound' and entry.outcome in ('answered','no_answer','attempted','wrong_number'))) then
  raise exception 'Choose an outcome for this call direction';
 end if;
 if length(entry.work_line) not between 1 and 80 or length(entry.caller_name)>200 or length(entry.note)>2000 then
  raise exception 'Enter a work line of 1–80 characters, a caller name up to 200 and notes up to 2000';
 end if;
 if not ((entry.direction='inbound' and entry.remote_number='') or
  (length(entry.remote_number)<=60 and entry.remote_number ~ '^[+]?[0-9() .-]+$' and length(entry.remote_digits) between 6 and 15)) then
  raise exception 'Enter a phone number with 6–15 digits, or leave it empty for a withheld incoming number';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('staff-call:'||p_id::text,0));
 select * into previous from public.staff_calls where id=p_id for update;
 if previous.id is not null then
  if previous.recorded_by<>actor and public.inventory_owner() is not true then
   raise exception 'Only the employee who recorded the call or the owner can correct it' using errcode='42501';
  end if;
  same_fields:=row(previous.direction,previous.outcome,previous.occurred_at,previous.work_line,previous.remote_number,
   previous.organization_id,previous.contact_id,previous.caller_name,previous.note,previous.callback_to_id)
   is not distinct from row(entry.direction,entry.outcome,entry.occurred_at,entry.work_line,entry.remote_number,
   entry.organization_id,entry.contact_id,entry.caller_name,entry.note,entry.callback_to_id);
  if same_fields and previous.version-1=p_expected_version and previous.updated_by=actor then return p_id; end if;
  if previous.version<>p_expected_version then raise exception 'This call changed. Refresh and review its details' using errcode='40001'; end if;
  if previous.lead_id is not null then raise exception 'This call has already been converted to a lead'; end if;
  if same_fields then return p_id; end if;
 elsif p_expected_version<>0 then raise exception 'Call unavailable. Refresh the call register'; end if;

 if entry.organization_id is not null then
  perform 1 from public.organizations where id=entry.organization_id and deleted_at is null for share;
  if not found then raise exception 'Choose a current client or branch'; end if;
 end if;
 if entry.contact_id is not null then
  perform 1 from public.contacts where id=entry.contact_id and organization_id=entry.organization_id and deleted_at is null for share;
  if not found then raise exception 'Choose a contact from the selected client or branch'; end if;
 end if;
 if entry.callback_to_id is not null then
  select * into original from public.staff_calls where id=entry.callback_to_id for share;
  if not public.staff_call_callback_matches(original,entry) then
   raise exception 'Choose an earlier missed or wrong-number incoming call for the same client or phone number';
  end if;
 end if;
 if previous.id is not null and exists(select 1 from public.staff_calls c where c.callback_to_id=p_id
  and not public.staff_call_callback_matches(entry,c)) then
  raise exception 'These changes would disconnect a recorded callback. Review its client, number and time';
 end if;
 entry.handled_by:=case when entry.outcome='missed' then null else coalesce(previous.handled_by,actor) end;
 if previous.id is null then
  insert into public.staff_calls(id,direction,outcome,occurred_at,work_line,remote_number,organization_id,contact_id,
   caller_name,note,callback_to_id,recorded_by,handled_by,updated_by)
  values(p_id,entry.direction,entry.outcome,entry.occurred_at,entry.work_line,entry.remote_number,entry.organization_id,entry.contact_id,
   entry.caller_name,entry.note,entry.callback_to_id,actor,entry.handled_by,actor);
 else
  update public.staff_calls set direction=entry.direction,outcome=entry.outcome,occurred_at=entry.occurred_at,work_line=entry.work_line,
   remote_number=entry.remote_number,organization_id=entry.organization_id,contact_id=entry.contact_id,caller_name=entry.caller_name,
   note=entry.note,callback_to_id=entry.callback_to_id,handled_by=entry.handled_by,version=version+1,updated_by=actor,updated_at=now() where id=p_id;
 end if;
 return p_id;
end $$;

create function public.convert_staff_call_to_lead(p_call_id uuid,p_subject text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); entry public.staff_calls; lead public.sales_leads;
begin
 perform public.require_access('leads');
 select * into entry from public.staff_calls where id=p_call_id for update;
 if not found then raise exception 'Call unavailable. Refresh the call register'; end if;
 if entry.recorded_by<>actor and public.inventory_owner() is not true then
  raise exception 'Only the employee who recorded the call or the owner can convert it' using errcode='42501';
 end if;
 if entry.lead_id is not null then return entry.lead_id; end if;
 if entry.outcome<>'answered' then raise exception 'Only an answered call can become a lead'; end if;
 if length(trim(coalesce(p_subject,''))) not between 2 and 300 then raise exception 'Describe the sales inquiry in 2–300 characters'; end if;
 if entry.organization_id is null and (length(entry.caller_name)<2 or entry.remote_number='') then
  raise exception 'Add a client, or the caller’s name and number, before creating a lead';
 end if;
 select * into lead from public.save_sales_lead(gen_random_uuid(),0,jsonb_build_object(
  'subject',trim(p_subject),'source','phone','organization_id',entry.organization_id,'contact_id',entry.contact_id,
  'caller_name',entry.caller_name,'caller_phone',entry.remote_number,'details',entry.note,'owner_user_id',actor));
 update public.staff_calls set lead_id=lead.id,converted_by=actor,converted_at=now(),updated_by=actor,updated_at=now(),version=version+1 where id=p_call_id;
 return lead.id;
end $$;

revoke all on function public.save_staff_call(uuid,integer,jsonb),public.convert_staff_call_to_lead(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_staff_call(uuid,integer,jsonb),public.convert_staff_call_to_lead(uuid,text) to authenticated;
commit;
