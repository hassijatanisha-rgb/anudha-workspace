-- Direct-method statement from posted TZS journals. One stable snapshot also supplies the independent cash control.
begin;

-- Cash reporting uses stable seed identities. Bank matching and payment pickers also use the account code.
create function public.acc_guard_cash_reclassification() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if (public.acc_cash_flow_account(old)<>public.acc_cash_flow_account(new) or
    (old.account_type='asset' and old.code ~ '^1[12][0-9]{2}$')<>(new.account_type='asset' and new.code ~ '^1[12][0-9]{2}$'))
   and exists(select 1 from public.acc_journal_lines l where l.account_id=old.id) then
  raise exception 'Posted account % must keep its cash classification. Use a new account for the new classification',old.code;
 end if;
 return new;
end $$;
revoke all on function public.acc_guard_cash_reclassification() from public,anon,authenticated;
create trigger acc_accounts_cash_classification before update of code,account_type,system_key on public.acc_accounts
 for each row execute function public.acc_guard_cash_reclassification();

create or replace function public.acc_cash_flow_report(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb;
begin
 perform public.acc_require_access();
 if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from>p_to then
  raise exception 'Choose a valid cash flow period with the start on or before the end';
 end if;

 with standard_mapping(account_type,activity,codes) as (values
  ('asset','operating',array['1300','1400','1500']),
  ('liability','operating',array['2100','2200','2300','2310','2320','2330','2400','2500','2600']),
  ('income','operating',array['4000','4100','4200']),
  ('expense','operating',array['5000','5100','6000','6010','6100','6200','6300','6400','6500','6600','6700','6800']),
  ('asset','investing',array['1700','1710']),
  ('liability','financing',array['2700']),
  ('equity','financing',array['3000','3200'])
 ), mapped_accounts as (
  -- Seed identities survive chart renumbering. A custom account reusing a seed's code does not inherit its mapping.
  select ('a0000000-0000-4000-8000-'||lpad(seed_code,12,'0'))::uuid id,account_type,activity
  from standard_mapping cross join lateral unnest(codes) seed_code
 ), cash_accounts as materialized (
  select a.id from public.acc_accounts a where public.acc_cash_flow_account(a)
 ), cash_lines as not materialized (
  select e.id,e.entry_date,e.entry_number,e.source_type,e.reverses_entry_id,l.debit_minor,l.credit_minor
  from cash_accounts c join public.acc_journal_lines l on l.account_id=c.id
  join public.acc_journal_entries e on e.id=l.entry_id where e.entry_date<=p_to
 ), balances as (
  select coalesce(sum(debit_minor::numeric-credit_minor) filter(where entry_date<p_from),0) opening,
   coalesce(sum(debit_minor::numeric-credit_minor),0) closing from cash_lines
 ), period_entries as (
  select id,entry_date,entry_number,source_type,reverses_entry_id,sum(debit_minor) cash_debit,sum(credit_minor) cash_credit
  from cash_lines where entry_date>=p_from group by id,entry_date,entry_number,source_type,reverses_entry_id
 ), counterparts as (
  select e.id,coalesce(m.activity,'unclassified') activity,sum(l.credit_minor) credits,sum(l.debit_minor) debits
  from period_entries e join public.acc_journal_lines l on l.entry_id=e.id join public.acc_accounts a on a.id=l.account_id
  left join mapped_accounts m on m.id=a.id and m.account_type=a.account_type
  where not exists(select 1 from cash_accounts c where c.id=a.id)
  group by e.id,coalesce(m.activity,'unclassified')
 ), entry_policy as (
  -- Cash-only transfers have no counterpart and drop out. For a one-sided set of counterpart lines each amount
  -- is attributable. Mixed offsets across activities or on both cash sides cannot be reliably allocated.
  select e.id,e.entry_date,e.entry_number,e.cash_debit-e.cash_credit net,
   case when j.entry_id is not null then 'opening_adjustment'
    when e.source_type='period_close' then 'unclassified'
    when sum(c.debits)>0 and sum(c.credits)>0 and (count(*)>1 or (e.cash_debit>0 and e.cash_credit>0)) then 'unclassified'
   end override_activity
  from period_entries e join counterparts c on c.id=e.id
  left join public.acc_imported_journals j on j.entry_id=coalesce(e.reverses_entry_id,e.id) and j.import_kind='opening'
  group by e.id,e.entry_date,e.entry_number,e.cash_debit,e.cash_credit,e.source_type,j.entry_id
 ), movements as (
  select e.id,e.entry_date,e.entry_number,e.override_activity activity,e.net amount from entry_policy e
  where e.override_activity is not null
  union all
  select e.id,e.entry_date,e.entry_number,c.activity,c.credits-c.debits from entry_policy e join counterparts c on c.id=e.id
  where e.override_activity is null
 ), totals as (
  select kind.activity,coalesce(sum(greatest(m.amount,0)),0) inflow,coalesce(sum(greatest(-m.amount,0)),0) outflow,count(m.id) entries
  from (values ('operating'),('investing'),('financing'),('unclassified'),('opening_adjustment')) kind(activity)
  left join movements m using(activity) group by kind.activity
 )
 select jsonb_build_object('from_date',p_from,'to_date',p_to,'currency','TZS','opening_minor',b.opening::text,
  'closing_minor',b.closing::text,'activities',(select jsonb_object_agg(activity,jsonb_build_object(
   'inflow_minor',inflow::text,'outflow_minor',outflow::text,'entry_count',entries::text)) from totals),
  'review_entries',(select coalesce(jsonb_agg(entry_number order by entry_date desc,entry_number,id),'[]'::jsonb)
   from (select id,entry_date,entry_number from movements where activity='unclassified' order by entry_date desc,entry_number,id limit 10) review))
 into result from balances b;
 return result;
end $$;

revoke all on function public.acc_cash_flow_report(date,date) from public,anon,authenticated;
grant execute on function public.acc_cash_flow_report(date,date) to authenticated;
commit;
