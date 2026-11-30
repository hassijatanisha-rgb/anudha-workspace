-- A completed fiscal period transfers income/expense balances to retained earnings and seals its dates.
begin;

alter table public.acc_settings add column closed_through date;
alter table public.acc_settings add constraint acc_settings_keep_posted_close_locked
 check (closed_through is null or (locked_through is not null and locked_through>=closed_through));

-- Extend the installed source constraint, retaining supplier, inventory and refund source types.
do $$ declare existing text; begin
 select pg_get_expr(conbin,conrelid) into strict existing from pg_constraint
 where conrelid='public.acc_journal_entries'::regclass and conname='acc_journal_entries_source_type_check';
 alter table public.acc_journal_entries drop constraint acc_journal_entries_source_type_check;
 execute format('alter table public.acc_journal_entries add constraint acc_journal_entries_source_type_check check ((%s) or source_type = %L)',existing,'period_close');
end $$;

create table public.acc_period_closes (
 id uuid primary key,
 period_start date not null,
 period_end date not null unique check (period_end>=period_start),
 journal_entry_id uuid unique references public.acc_journal_entries(id),
 preview jsonb not null,
 reason text not null check (length(trim(reason)) between 5 and 300),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.acc_period_closes enable row level security;
revoke all on public.acc_period_closes from public,anon,authenticated;
grant select on public.acc_period_closes to authenticated;
create policy acc_period_closes_read on public.acc_period_closes for select to authenticated using ((select public.accounting_access()));
create trigger acc_period_closes_immutable before update or delete on public.acc_period_closes for each row execute function public.acc_deny_change();

-- Every current GL posting inserts its header before its lines, in one transaction. Share locks let
-- ordinary posters run together; a close waits for their commits and later posters see the new floor.
create function public.acc_guard_journal_period() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_lock date;
begin
 select locked_through into strict v_lock from public.acc_settings where id for share;
 if new.source_type<>'period_close' and new.entry_date<=v_lock then
  raise exception 'The books are locked through %; choose a later posting date',v_lock;
 end if;
 return new;
end $$;
revoke all on function public.acc_guard_journal_period() from public,anon,authenticated;
create trigger acc_journal_period_guard before insert on public.acc_journal_entries for each row execute function public.acc_guard_journal_period();

-- Operational income and expense exclude the earned-surplus transfer. The balance sheet, trial
-- balance and account ledger include the actual transfer and therefore reflect the closed position.
create or replace function public.acc_profit_and_loss(p_from date,p_to date)
returns table(account_id uuid,code text,name text,account_type text,amount_minor bigint)
language plpgsql stable security definer set search_path=public,pg_temp as $$
#variable_conflict use_column
begin
 perform public.acc_require_access();
 return query
 select a.id,a.code,a.name,a.account_type,
  (case when a.account_type='income' then sum(l.credit_minor-l.debit_minor) else sum(l.debit_minor-l.credit_minor) end)::bigint
 from public.acc_accounts a join public.acc_journal_lines l on l.account_id=a.id
 join public.acc_journal_entries e on e.id=l.entry_id and e.entry_date between p_from and p_to
 where a.account_type in ('income','expense') and e.source_type<>'period_close'
 group by a.id having sum(l.debit_minor-l.credit_minor)<>0 order by a.code;
end $$;

create function public.preview_period_close(p_from date,p_to date) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare cfg public.acc_settings; equity public.acc_accounts; lines jsonb; profit numeric; journals bigint; prior_transfer text;
begin
 perform public.acc_require_access();
 if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from>p_to
  or p_to>=(current_timestamp at time zone 'Africa/Dar_es_Salaam')::date or (p_to-p_from)>365 then
  raise exception 'Choose a completed fiscal period of at most 366 days'; end if;
 select * into strict cfg from public.acc_settings where id;
 if cfg.closed_through is not null and p_from<>cfg.closed_through+1 then
  raise exception 'The next fiscal period must start on %',cfg.closed_through+1; end if;
 select * into equity from public.acc_accounts where system_key='retained_earnings' and account_type='equity' and active;
 if not found then raise exception 'An active retained earnings equity account is required'; end if;
 if cfg.closed_through is null and exists(
  select 1 from public.acc_journal_lines l join public.acc_journal_entries e on e.id=l.entry_id
  join public.acc_accounts a on a.id=l.account_id where e.entry_date<p_from and a.account_type in ('income','expense')
  group by a.id having sum(l.debit_minor-l.credit_minor)<>0
 ) then raise exception 'Earlier income or expense balances are still open. Close the earlier period first'; end if;
 -- Previously populated books can contain a manual or imported closing journal.
 -- A dated original and its reversal cancel only when both fall in the reviewed period.
 select e.entry_number into prior_transfer
 from public.acc_journal_lines r join public.acc_journal_entries e on e.id=r.entry_id
 where r.account_id=equity.id and e.entry_date between p_from and p_to and e.source_type<>'period_close'
  and not exists(select 1 from public.acc_journal_entries u where u.reverses_entry_id=e.id and u.entry_date<=p_to)
  and not exists(select 1 from public.acc_journal_entries o where o.id=e.reverses_entry_id and o.entry_date>=p_from)
  and exists(select 1 from public.acc_journal_lines l join public.acc_accounts a on a.id=l.account_id
   where l.entry_id=e.id and a.account_type in ('income','expense')
   group by l.account_id having sum(l.credit_minor-l.debit_minor)<>0)
 group by e.id having sum(r.credit_minor-r.debit_minor)<>0
 order by e.entry_date,e.entry_number limit 1;
 if found then raise exception 'Review journal %: an existing retained earnings transfer affects income or expense in this period',prior_transfer; end if;
 -- Opening balance imports can contain brought-forward nominal balances with no transaction period.
 if exists(select 1 from public.acc_imported_journals i join public.acc_journal_entries e on e.id=i.entry_id
  join public.acc_journal_lines l on l.entry_id=e.id join public.acc_accounts a on a.id=l.account_id
  where i.import_kind='opening' and e.entry_date between p_from and p_to and a.account_type in ('income','expense')
  and not exists(select 1 from public.acc_journal_entries r where r.reverses_entry_id=e.id and r.entry_date<=p_to))
 then raise exception 'Review the opening import posted to income or expense before closing this period'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('account_id',a.id,'code',a.code,'name',a.name,'account_type',a.account_type,
   'debit_minor',greatest(b.signed,0)::text,'credit_minor',greatest(-b.signed,0)::text) order by a.code),'[]'),
   coalesce(sum(b.signed),0) into lines,profit
 from (select l.account_id,sum(l.credit_minor-l.debit_minor) signed from public.acc_journal_lines l
  join public.acc_journal_entries e on e.id=l.entry_id where e.entry_date between p_from and p_to and e.source_type<>'period_close'
  group by l.account_id having sum(l.credit_minor-l.debit_minor)<>0) b
 join public.acc_accounts a on a.id=b.account_id and a.account_type in ('income','expense');
 if jsonb_array_length(lines)+(profit<>0)::int>200 or abs(profit)>9223372036854775807::numeric
  or (select coalesce(sum((x->>'debit_minor')::numeric),0) from jsonb_array_elements(lines) x)+greatest(-profit,0)>9223372036854775807::numeric
 then raise exception 'This close exceeds the supported journal size. Review the balances with Accounts'; end if;
 if exists(select 1 from jsonb_array_elements(lines) x join public.acc_accounts a on a.id=(x->>'account_id')::uuid where not a.active)
 then raise exception 'A closing income or expense account is inactive. Review the account before closing'; end if;
 select count(*) into journals from public.acc_journal_entries where entry_date between p_from and p_to;
 return jsonb_build_object('period_start',p_from,'period_end',p_to,'lines',lines,'profit_minor',profit::text,
  'retained_id',equity.id,'retained_code',equity.code,'retained_name',equity.name,'journal_count',journals::text,
  'settings_version',cfg.version,'locked_through',cfg.locked_through);
end $$;

create function public.post_period_close(p_id uuid,p_from date,p_to date,p_expected jsonb,p_reason text) returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare actor uuid; prior public.acc_period_closes; reviewed jsonb; entry_id uuid; entry_number text; profit bigint; line_count integer;
begin
 actor:=public.acc_require_access();
 if public.inventory_owner() is not true then raise exception 'Only the owner with accounting access can close a fiscal period' using errcode='42501'; end if;
 if p_id is null or p_reason is null or length(trim(p_reason)) not between 5 and 300 or p_expected is null or pg_column_size(p_expected)>524288 then
  raise exception 'A reviewed preview, request ID and a reason of 5 to 300 characters are required'; end if;
 perform 1 from public.acc_settings where id for update;
 -- A concurrent approval or posting may have kept this owner waiting. Recheck before returning or writing.
 perform public.acc_require_access();
 if public.inventory_owner() is not true then raise exception 'Only the owner with accounting access can close a fiscal period' using errcode='42501'; end if;
 select * into prior from public.acc_period_closes where id=p_id;
 if found then
  if prior.period_start is distinct from p_from or prior.period_end is distinct from p_to or prior.reason<>trim(p_reason)
   or prior.preview<>p_expected or prior.created_by<>actor then raise exception 'This close request was already used for different details'; end if;
  return to_jsonb(prior);
 end if;
 -- Account names, classification and active status form part of the approved voucher.
 lock table public.acc_accounts in share mode;
 reviewed:=public.preview_period_close(p_from,p_to);
 if reviewed<>p_expected then raise exception 'The books changed since the preview. Preview the fiscal period again'; end if;
 profit:=(reviewed->>'profit_minor')::bigint;
 line_count:=jsonb_array_length(reviewed->'lines');
 if line_count>0 then
  entry_id:=p_id;
  entry_number:='JE-'||to_char(p_to,'YYYY')||'-'||lpad(nextval('public.acc_journal_number_seq')::text,6,'0');
  insert into public.acc_journal_entries(id,entry_number,entry_date,memo,source_type,source_id,created_by)
   values(entry_id,entry_number,p_to,'Fiscal period close '||p_from||' to '||p_to||': '||trim(p_reason),'period_close',p_id,actor);
  insert into public.acc_journal_lines(entry_id,line_no,account_id,debit_minor,credit_minor,description)
   select entry_id,ordinality::int,(v->>'account_id')::uuid,(v->>'debit_minor')::bigint,(v->>'credit_minor')::bigint,'Close fiscal period'
   from jsonb_array_elements(reviewed->'lines') with ordinality t(v,ordinality);
  if profit<>0 then
   insert into public.acc_journal_lines(entry_id,line_no,account_id,debit_minor,credit_minor,description)
    values(entry_id,line_count+1,(reviewed->>'retained_id')::uuid,greatest(-profit,0),greatest(profit,0),'Transfer to retained earnings');
  end if;
 end if;
 insert into public.acc_period_closes(id,period_start,period_end,journal_entry_id,preview,reason,created_by)
  values(p_id,p_from,p_to,entry_id,reviewed,trim(p_reason),actor) returning * into prior;
 update public.acc_settings set closed_through=p_to,locked_through=greatest(locked_through,p_to),
  version=version+1,updated_at=now(),updated_by=actor where id;
 return to_jsonb(prior);
end $$;

revoke all on function public.preview_period_close(date,date),public.post_period_close(uuid,date,date,jsonb,text) from public,anon,authenticated;
grant execute on function public.preview_period_close(date,date),public.post_period_close(uuid,date,date,jsonb,text) to authenticated;
commit;
