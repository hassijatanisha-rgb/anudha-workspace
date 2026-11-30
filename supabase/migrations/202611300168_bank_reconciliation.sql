-- Reconciliation evidence is separate from the immutable general ledger. TZS minor units.
begin;

-- The seeded asset identities survive chart renumbering; additional cash accounts use the 1100–1299 convention.
create function public.acc_cash_flow_account(a public.acc_accounts) returns boolean
language sql immutable strict set search_path=pg_catalog,public,pg_temp as $$
 select a.account_type='asset' and (coalesce(a.system_key in ('cash','bank','mobile_money'),false)
  or a.id='a0000000-0000-4000-8000-000000001110' or (a.system_key is null and a.code ~ '^1[12][0-9]{2}$'
   and a.id not in ('a0000000-0000-4000-8000-000000001300','a0000000-0000-4000-8000-000000001400',
    'a0000000-0000-4000-8000-000000001500','a0000000-0000-4000-8000-000000001600','a0000000-0000-4000-8000-000000001700',
    'a0000000-0000-4000-8000-000000001710','a0000000-0000-4000-8000-000000001790')))
$$;
revoke all on function public.acc_cash_flow_account(public.acc_accounts) from public,anon,authenticated;

create table public.acc_bank_statements (
 id uuid primary key, account_id uuid not null references public.acc_accounts(id),
 statement_ref text not null check(length(statement_ref) between 1 and 120),
 date_from date not null, date_to date not null, opening_minor bigint not null, closing_minor bigint not null,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 check(isfinite(date_from) and isfinite(date_to) and date_to-date_from between 0 and 365)
);
create index acc_bank_statements_period on public.acc_bank_statements(account_id,date_from,date_to);
create table public.acc_bank_statement_lines (
 id uuid primary key default gen_random_uuid(), statement_id uuid not null references public.acc_bank_statements(id),
 transaction_id text not null check(length(transaction_id) between 1 and 120), value_date date not null,
 description text not null check(length(description)<=300), amount_minor bigint not null check(amount_minor<>0),
 unique(statement_id,transaction_id)
);
create index acc_bank_statement_transaction on public.acc_bank_statement_lines(transaction_id);
create table public.acc_bank_statement_voids (
 statement_id uuid primary key references public.acc_bank_statements(id), reason text not null check(length(reason) between 5 and 300),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table public.acc_bank_match_events (
 id uuid primary key, statement_line_id uuid not null references public.acc_bank_statement_lines(id),
 journal_line_id uuid not null references public.acc_journal_lines(id), reverses_id uuid unique references public.acc_bank_match_events(id),
 reason text not null default '', created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 check((reverses_id is null and reason='') or (reverses_id is not null and length(reason) between 5 and 300))
);
create index acc_bank_match_statement_line on public.acc_bank_match_events(statement_line_id);
create index acc_bank_match_journal_line on public.acc_bank_match_events(journal_line_id);

do $$ declare t text;begin
 foreach t in array array['acc_bank_statements','acc_bank_statement_lines','acc_bank_statement_voids','acc_bank_match_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('create trigger %I before update or delete on public.%I for each row execute function public.acc_deny_change()',t||'_immutable',t);
 end loop;
end $$;

create function public.import_bank_statement(p_id uuid,p_account_id uuid,p_reference text,p_from date,p_to date,
 p_opening_minor bigint,p_closing_minor bigint,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid:=public.acc_require_access(); prior public.acc_bank_statements; old_rows jsonb; normalized jsonb;
 total numeric; distinct_ids integer; ref text:=trim(p_reference);
begin
 if p_id is null or coalesce(length(ref),0) not between 1 and 120 or p_from is null or p_to is null
  or not isfinite(p_from) or not isfinite(p_to) or p_to-p_from not between 0 and 365
  or p_opening_minor is null or p_closing_minor is null then raise exception 'Choose a statement reference, opening and closing balance, and a period of 1–366 days';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Supply the reviewed bank transaction rows';end if;
 if jsonb_array_length(p_rows)>1000 then raise exception 'A statement accepts at most 1,000 transactions';end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r)<>'object'
   or not(r?&array['transaction_id','value_date','description','amount_minor'])
   or r-array['transaction_id','value_date','description','amount_minor']<>'{}'
   or jsonb_typeof(r->'transaction_id')<>'string' or length(trim(r->>'transaction_id')) not between 1 and 120
   or jsonb_typeof(r->'description')<>'string' or length(r->>'description')>300
   or jsonb_typeof(r->'value_date')<>'string' or (r->>'value_date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   or jsonb_typeof(r->'amount_minor')<>'string' or (r->>'amount_minor')!~'^-?[1-9][0-9]{0,18}$') then
  raise exception 'Each transaction needs a stable bank ID, date, description and nonzero signed minor-unit amount';end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where (r->>'value_date')::date not between p_from and p_to) then raise exception 'Every bank transaction must fall inside this statement period';end if;
 select coalesce(jsonb_agg(jsonb_build_object('transaction_id',trim(r->>'transaction_id'),'value_date',r->>'value_date',
  'description',r->>'description','amount_minor',r->>'amount_minor') order by trim(r->>'transaction_id')),'[]'),
  coalesce(sum((r->>'amount_minor')::bigint),0),count(distinct trim(r->>'transaction_id'))
 into normalized,total,distinct_ids from jsonb_array_elements(p_rows) r;
 if distinct_ids<>jsonb_array_length(p_rows) then raise exception 'Each bank transaction ID must be unique in this statement';end if;
 if p_opening_minor::numeric+total<>p_closing_minor then raise exception 'The opening balance plus the bank transactions must equal the closing balance';end if;
 -- All import, void and match writers for one account take this same row lock.
 perform 1 from public.acc_accounts a where a.id=p_account_id and public.acc_cash_flow_account(a) for update;
 if not found then raise exception 'Choose a cash, bank or mobile money account (1100–1299)';end if;
 select s.* into prior from public.acc_bank_statements s where s.id=p_id or
  (s.account_id=p_account_id and s.statement_ref=ref and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s.id))
  order by (s.id=p_id) desc limit 1;
 if found then
  select coalesce(jsonb_agg(jsonb_build_object('transaction_id',transaction_id,'value_date',value_date,'description',description,
   'amount_minor',amount_minor::text) order by transaction_id),'[]') into old_rows from public.acc_bank_statement_lines where statement_id=prior.id;
  if prior.account_id<>p_account_id or prior.statement_ref<>ref or prior.date_from<>p_from or prior.date_to<>p_to or
   prior.opening_minor<>p_opening_minor or prior.closing_minor<>p_closing_minor or old_rows<>normalized then
   raise exception 'This statement identity already has different reviewed details';end if;
  p_id:=prior.id;
 else
 if not exists(select 1 from public.acc_accounts where id=p_account_id and active) then raise exception 'Choose an active cash, bank or mobile money account';end if;
 if exists(select 1 from public.acc_bank_statements s where s.account_id=p_account_id and s.date_from<=p_to and s.date_to>=p_from
  and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s.id)) then raise exception 'An active statement already covers part of this period';end if;
 -- Bank balances are continuous across adjacent statement dates even when a cheque clears in a later month.
 if exists(select 1 from public.acc_bank_statements s where s.account_id=p_account_id and s.date_to=p_from-1
  and s.closing_minor<>p_opening_minor and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s.id)) then
  raise exception 'The opening balance must match the previous statement closing balance';end if;
 if exists(select 1 from public.acc_bank_statements s where s.account_id=p_account_id and s.date_from=p_to+1
  and s.opening_minor<>p_closing_minor and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s.id)) then
  raise exception 'The closing balance must match the next statement opening balance';end if;
 if exists(select 1 from jsonb_array_elements(normalized) r join public.acc_bank_statement_lines l on l.transaction_id=r->>'transaction_id'
  join public.acc_bank_statements s on s.id=l.statement_id where s.account_id=p_account_id and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s.id)) then
  raise exception 'A bank transaction ID was already imported for this account';end if;
 insert into public.acc_bank_statements values(p_id,p_account_id,ref,p_from,p_to,p_opening_minor,p_closing_minor,actor,now());
 insert into public.acc_bank_statement_lines(statement_id,transaction_id,value_date,description,amount_minor)
  select p_id,r->>'transaction_id',(r->>'value_date')::date,r->>'description',(r->>'amount_minor')::bigint from jsonb_array_elements(normalized) r;
 end if;
 return jsonb_build_object('id',p_id,'account_id',p_account_id,'reference',ref,'date_from',p_from,'date_to',p_to,
  'opening_minor',p_opening_minor::text,'closing_minor',p_closing_minor::text,'row_count',jsonb_array_length(normalized));
end $$;

create function public.set_bank_reconciliation_match(p_id uuid,p_statement_line_id uuid,p_journal_line_id uuid,p_reverses_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid:=public.acc_require_access(); s public.acc_bank_statements; bank public.acc_bank_statement_lines;
 prior public.acc_bank_match_events; reason_text text:=trim(coalesce(p_reason,''));
begin
 if p_id is null or p_journal_line_id is null or(p_reverses_id is null and reason_text<>'') or
  (p_reverses_id is not null and length(reason_text) not between 5 and 300) then raise exception 'Choose a match, or give a reason of 5–300 characters to undo it';end if;
 select * into bank from public.acc_bank_statement_lines where id=p_statement_line_id;
 if not found then raise exception 'Bank transaction not found';end if;
 select * into strict s from public.acc_bank_statements where id=bank.statement_id;
 perform 1 from public.acc_accounts where id=s.account_id for update;
 select * into prior from public.acc_bank_match_events where id=p_id;
 if found then
  if prior.statement_line_id<>p_statement_line_id or prior.journal_line_id<>p_journal_line_id or prior.reverses_id is distinct from p_reverses_id
   or prior.reason<>reason_text then raise exception 'This action ID already has different details';end if;return prior.id;
 end if;
 if exists(select 1 from public.acc_bank_statement_voids where statement_id=s.id) then raise exception 'This statement was withdrawn';end if;
 if p_reverses_id is null then
  if not exists(select 1 from public.acc_journal_lines l join public.acc_journal_entries e on e.id=l.entry_id where l.id=p_journal_line_id
   and l.account_id=s.account_id and e.entry_date<=s.date_to and e.currency='TZS'
   and l.debit_minor-l.credit_minor=bank.amount_minor) then raise exception 'Choose an equal signed TZS posting in this account dated on or before the statement end';end if;
  if exists(select 1 from public.acc_bank_match_events m where m.reverses_id is null and
   (m.statement_line_id=p_statement_line_id or m.journal_line_id=p_journal_line_id) and not exists(select 1 from public.acc_bank_match_events u where u.reverses_id=m.id)) then
   raise exception 'A transaction is already matched. Refresh the statement';end if;
 else
  if not exists(select 1 from public.acc_bank_match_events m where m.id=p_reverses_id and m.reverses_id is null and m.statement_line_id=p_statement_line_id
   and m.journal_line_id=p_journal_line_id and not exists(select 1 from public.acc_bank_match_events u where u.reverses_id=m.id)) then
   raise exception 'The selected match has changed. Refresh the statement';end if;
 end if;
 insert into public.acc_bank_match_events(id,statement_line_id,journal_line_id,reverses_id,reason,created_by)
 values(p_id,p_statement_line_id,p_journal_line_id,p_reverses_id,reason_text,actor);
 return p_id;
end $$;

create function public.void_bank_statement(p_statement_id uuid,p_reason text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid:=public.acc_require_access(); s public.acc_bank_statements; prior text; reason_text text:=trim(p_reason);
begin
 if coalesce(length(reason_text),0) not between 5 and 300 then raise exception 'Enter a withdrawal reason of 5–300 characters';end if;
 select * into s from public.acc_bank_statements where id=p_statement_id;
 if not found then raise exception 'Statement not found';end if;
 perform 1 from public.acc_accounts where id=s.account_id for update;
 select reason into prior from public.acc_bank_statement_voids where statement_id=p_statement_id;
 if found then if prior<>reason_text then raise exception 'This statement was withdrawn with a different reason';end if;return s.id;end if;
 if exists(select 1 from public.acc_bank_match_events m join public.acc_bank_statement_lines l on l.id=m.statement_line_id
  where l.statement_id=s.id and m.reverses_id is null and not exists(select 1 from public.acc_bank_match_events u where u.reverses_id=m.id)) then
  raise exception 'Undo the current matches before withdrawing this statement';end if;
 insert into public.acc_bank_statement_voids(statement_id,reason,created_by) values(s.id,reason_text,actor);
 return s.id;
end $$;

create function public.get_bank_reconciliation(p_statement_id uuid default null,p_book_page integer default 0,p_focus_line uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
 s public.acc_bank_statements; focus_amount bigint; accounts jsonb; register jsonb; details jsonb;
begin
 perform public.acc_require_access();
 if p_book_page is null or p_book_page<0 then raise exception 'Choose a valid ledger page';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name) order by code),'[]') into accounts
 from public.acc_accounts a where a.active and public.acc_cash_flow_account(a);
 select coalesce(jsonb_agg(jsonb_build_object('id',s0.id,'account',a.code||' · '||a.name,'reference',s0.statement_ref,
  'date_from',s0.date_from,'date_to',s0.date_to,'withdrawn',v.statement_id is not null) order by s0.date_to desc,s0.created_at desc,s0.id),'[]')
 into register from public.acc_bank_statements s0 join public.acc_accounts a on a.id=s0.account_id left join public.acc_bank_statement_voids v on v.statement_id=s0.id;
 if p_statement_id is not null then
  select * into s from public.acc_bank_statements where id=p_statement_id;
  if not found then raise exception 'Statement not found';end if;
  if p_focus_line is not null then
   select amount_minor into focus_amount from public.acc_bank_statement_lines where id=p_focus_line and statement_id=s.id;
   if not found then raise exception 'Choose a transaction on this statement';end if;
  end if;
  with bank as materialized(select * from public.acc_bank_statement_lines where statement_id=s.id),
  events as materialized(select m.* from public.acc_bank_match_events m join bank b on b.id=m.statement_line_id),
  matched as materialized(select m.* from events m where m.reverses_id is null and not exists(select 1 from events u where u.reverses_id=m.id)),
  first_period as(select least(s.date_from,min(s0.date_from)) start_date from public.acc_bank_statements s0 where s0.account_id=s.account_id
   and not exists(select 1 from public.acc_bank_statement_voids v where v.statement_id=s0.id)),
  active_links as materialized(select m.journal_line_id,m.id,b.value_date from public.acc_bank_match_events m
   join public.acc_bank_statement_lines b on b.id=m.statement_line_id join public.acc_bank_statements s0 on s0.id=b.statement_id
   where s0.account_id=s.account_id and m.reverses_id is null and not exists(select 1 from public.acc_bank_match_events u where u.reverses_id=m.id)),
  book as materialized(select l.id,e.entry_number,e.entry_date,e.memo,l.line_no,l.description,l.debit_minor-l.credit_minor amount_minor,
   case when a.value_date<=s.date_to then a.id end match_id,a.value_date cleared_on,e.entry_date>=f.start_date tracked
   from public.acc_journal_lines l join public.acc_journal_entries e on e.id=l.entry_id cross join first_period f left join active_links a on a.journal_line_id=l.id
   where l.account_id=s.account_id and e.entry_date<=s.date_to and e.currency='TZS' and(e.entry_date>=f.start_date
    or (p_focus_line is not null and l.debit_minor-l.credit_minor=focus_amount) or exists(select 1 from events m where m.journal_line_id=l.id))),
  candidates as materialized(select * from book where (p_focus_line is null and(entry_date>=s.date_from or(tracked and match_id is null)))
   or(p_focus_line is not null and cleared_on is null and amount_minor=focus_amount)),
  book_open as(select coalesce(sum(l.debit_minor-l.credit_minor),0) amount from public.acc_journal_lines l
   join public.acc_journal_entries e on e.id=l.entry_id where l.account_id=s.account_id and e.entry_date<s.date_from and e.currency='TZS'),
  totals as(select o.amount opening,o.amount+(select coalesce(sum(amount_minor),0) from book where entry_date>=s.date_from) closing,
   (select count(*) from bank)-(select count(*) from matched) bank_left,(select count(*) from book where tracked and match_id is null) book_left
   from book_open o)
  select jsonb_build_object('id',s.id,'account_id',s.account_id,'reference',s.statement_ref,'date_from',s.date_from,'date_to',s.date_to,
   'created_by',s.created_by,'created_at',s.created_at,'withdrawal',(select jsonb_build_object('reason',reason,'by',created_by,'at',created_at) from public.acc_bank_statement_voids where statement_id=s.id),
   'opening_minor',s.opening_minor::text,'closing_minor',s.closing_minor::text,'book_opening_minor',t.opening::text,'book_closing_minor',t.closing::text,
   'opening_difference_minor',(s.opening_minor-t.opening)::text,'difference_minor',(s.closing_minor-t.closing)::text,'unmatched_bank_count',t.bank_left,'unmatched_book_count',t.book_left,
   'unmatched_bank_minor',(select coalesce(sum(b.amount_minor),0)::text from bank b where not exists(select 1 from matched m where m.statement_line_id=b.id)),
   'unmatched_book_minor',(select coalesce(sum(amount_minor),0)::text from book where tracked and match_id is null),
   'reconciled',t.bank_left=0 and t.book_left=0 and t.closing=s.closing_minor and not exists(select 1 from public.acc_bank_statement_voids where statement_id=s.id),
   'bank_lines',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'transaction_id',b.transaction_id,'date',b.value_date,'description',b.description,'amount_minor',b.amount_minor::text,
     'match_id',m.id,'journal_line_id',m.journal_line_id,'entry_number',k.entry_number,'line_no',k.line_no) order by b.value_date,b.transaction_id),'[]')
     from bank b left join matched m on m.statement_line_id=b.id left join book k on k.id=m.journal_line_id),
   'book_count',(select count(*) from candidates),'book_page',p_book_page,
   'book_lines',(select coalesce(jsonb_agg(to_jsonb(k)||jsonb_build_object('amount_minor',k.amount_minor::text) order by k.entry_date,k.entry_number,k.line_no),'[]')
     from(select * from candidates order by entry_date,entry_number,line_no limit 100 offset (100::bigint*p_book_page)) k),
   'history',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'transaction_id',b.transaction_id,'entry_number',k.entry_number,'line_no',k.line_no,
      'reversal',m.reverses_id is not null,'reason',m.reason,'by',m.created_by,'signer',coalesce(st.display_name,m.created_by::text),'at',m.created_at)
      order by m.created_at desc,(m.reverses_id is not null) desc,m.id),'[]')
     from events m join bank b on b.id=m.statement_line_id join book k on k.id=m.journal_line_id left join public.staff st on st.user_id=m.created_by))
  into details from totals t;
 end if;
 return jsonb_build_object('accounts',accounts,'statements',register,'statement',details);
end $$;

revoke all on function public.import_bank_statement(uuid,uuid,text,date,date,bigint,bigint,jsonb),
 public.set_bank_reconciliation_match(uuid,uuid,uuid,uuid,text),public.void_bank_statement(uuid,text),
 public.get_bank_reconciliation(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.import_bank_statement(uuid,uuid,text,date,date,bigint,bigint,jsonb),
 public.set_bank_reconciliation_match(uuid,uuid,uuid,uuid,text),public.void_bank_statement(uuid,text),
 public.get_bank_reconciliation(uuid,integer,uuid) to authenticated;
commit;
