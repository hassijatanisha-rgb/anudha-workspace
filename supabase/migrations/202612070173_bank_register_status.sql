create or replace function public.get_bank_reconciliation(p_statement_id uuid default null,p_book_page integer default 0,p_focus_line uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
 s public.acc_bank_statements; focus_amount bigint; accounts jsonb; register jsonb; details jsonb;
begin
 perform public.acc_require_access();
 if p_book_page is null or p_book_page<0 then raise exception 'Choose a valid ledger page';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name) order by code),'[]') into accounts
 from public.acc_accounts a where a.active and public.acc_cash_flow_account(a);
 -- Determine the status as of each statement end, including uncleared postings
 -- carried forward from the first active statement for its account.
 with periods as (
  select s0.*, v.statement_id is not null withdrawn,
   min(s0.date_from) filter (where v.statement_id is null) over (partition by s0.account_id) first_date
  from public.acc_bank_statements s0 left join public.acc_bank_statement_voids v on v.statement_id=s0.id
 ), links as materialized (
  select m.journal_line_id,b.id bank_line_id,b.value_date
  from public.acc_bank_match_events m join public.acc_bank_statement_lines b on b.id=m.statement_line_id
  where m.reverses_id is null and not exists(select 1 from public.acc_bank_match_events u where u.reverses_id=m.id)
 ), status as (
  select s0.*,a.code||' · '||a.name account,
   not s0.withdrawn and ledger.closing=s0.closing_minor and ledger.pending=0 and not exists(
    select 1 from public.acc_bank_statement_lines b left join links k on k.bank_line_id=b.id
    where b.statement_id=s0.id and k.bank_line_id is null) reconciled
  from periods s0 join public.acc_accounts a on a.id=s0.account_id
  cross join lateral (
   select coalesce(sum(l.debit_minor-l.credit_minor),0) closing,
    count(*) filter (where e.entry_date>=s0.first_date and (k.value_date is null or k.value_date>s0.date_to)) pending
   from public.acc_journal_lines l join public.acc_journal_entries e on e.id=l.entry_id
   left join links k on k.journal_line_id=l.id
   where l.account_id=s0.account_id and e.currency='TZS' and e.entry_date<=s0.date_to
  ) ledger
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'account',account,'reference',statement_ref,
  'date_from',date_from,'date_to',date_to,'withdrawn',withdrawn,'reconciled',reconciled)
  order by date_to desc,created_at desc,id),'[]') into register from status;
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
   'reconciled',(select (r->>'reconciled')::boolean from jsonb_array_elements(register) r where r->>'id'=s.id::text),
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
