// Runs against a new disposable PostgreSQL fixture with the real ledger and reporting functions.
import assert from 'node:assert/strict';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';
const migrations=['202610160096_financial_import.sql','202610180107_partial_order_invoices.sql','202610180108_invoice_quantity_delivery.sql','202610180110_return_credit_rounding.sql','202610190111_post_return_credits.sql','202610190112_opening_receivables.sql','202610290131_accounts_overview.sql','202611020156_accounting_posting_integrity.sql','202611020157_accounting_report_snapshot.sql','202611300170_period_closing.sql'];
const {db,id,as,admin,one,OWNER,ACCOUNTS,SALES}=await createOrderFixture({extraMigrations:migrations});
const bank='a0000000-0000-4000-8000-000000001200',income='a0000000-0000-4000-8000-000000004000',rent='a0000000-0000-4000-8000-000000006100';
const from='2022-07-01',end='2023-06-30',next='2023-07-01',end2='2024-06-30',reason='Approved annual accounts after review';
let seq=88500;
const fresh=()=>id(seq++);
const preview=async(a=from,b=end)=>(await one('select preview_period_close($1,$2) v',[a,b])).v;
const close=async(key,p,note=reason)=>(await one('select post_period_close($1,$2,$3,$4,$5) v',[key,p.period_start,p.period_end,JSON.stringify(p),note])).v;
const journal=(date,dr,cr,amount='1000')=>one('select * from post_manual_journal($1,$2,$3,$4)',[fresh(),date,'Reviewed test journal',JSON.stringify([{account_id:dr,debit_minor:amount,credit_minor:'0'},{account_id:cr,debit_minor:'0',credit_minor:amount}])]);
const report=async(kind,a,b)=>(await one('select acc_financial_report($1,$2,$3,$3) v',[kind,a,b])).v.rows;
const overview=async date=>(await one('select acc_overview($1) v',[date])).v.summary.profit_minor;
try{
 // The minimal fixture supplies organizations but omits the staff directory's SELECT grant.
 await admin('grant select on organizations to authenticated');
 await as(SALES);await assert.rejects(preview(),/access/i);
 await as(ACCOUNTS);await assert.rejects(preview(from,'2025-01-01'),/completed fiscal/);
 await assert.rejects(preview(end,from),/completed fiscal/);
 await assert.rejects(preview('2999-01-01','2999-01-02'),/completed fiscal/);
 await db.exec('begin');
 await journal('2022-06-15',bank,income,'100');
 await assert.rejects(preview(),/Earlier income or expense balances/);
 await db.exec('rollback');
 await db.exec('begin');
 await admin("update acc_accounts set active=false where system_key='retained_earnings'");
 await assert.rejects(preview(),/active retained earnings/);
 await db.exec('rollback');
 await db.exec('begin');
 const openingRef=fresh();
 await one('select import_financial_journals($1,$2,$3,$4)',[fresh(),'Opening financials','opening',JSON.stringify([{reference:openingRef,date:from,memo:'Reviewed opening trial balance',lines:[{account_id:bank,debit_minor:950,credit_minor:0,description:'Opening bank'},{account_id:income,debit_minor:0,credit_minor:950,description:'Opening income'}]}])]);
 await assert.rejects(preview(),/opening import/);
 await db.exec('rollback');
 const retained='a0000000-0000-4000-8000-000000003100';
 for(const [source,reversalDate] of [['manual',null],['journal',next],['journal',end]]){
  await db.exec('begin');
  await journal(from,bank,income,'100');
  let transfer;
  if(source==='manual')transfer=(await journal(end,income,retained,'100')).id;
  else{
   const batch=fresh();
   await one('select import_financial_journals($1,$2,$3,$4)',[batch,'Previous books','journal',JSON.stringify([{reference:'LEGACY-CLOSE',date:end,memo:'Year-end transfer',
    lines:[{account_id:income,debit_minor:100,credit_minor:0,description:'Close income'},{account_id:retained,debit_minor:0,credit_minor:100,description:'Transfer profit'}]}])]);
   transfer=(await one('select entry_id from acc_imported_journals where import_id=$1',[batch])).entry_id;
  }
  if(reversalDate)await one('select reverse_journal_entry($1,$2,$3,$4)',[fresh(),transfer,reversalDate,'Reverse prior transfer']);
  if(reversalDate===end)assert.equal((await preview()).profit_minor,'100');
  else await assert.rejects(preview(),/existing retained earnings transfer/);
  await db.exec('rollback');
 }
 const amount='9007199254740993';
 await journal('2023-06-01',bank,income,amount);
 await journal(end,rent,bank,'1000');
 await journal(next,rent,bank,'600');
 const before=await preview();
 assert.equal(before.profit_minor,String(BigInt(amount)-1000n));
 assert.equal(before.lines.length,2);
 await assert.rejects(close(fresh(),before),/Only the owner/);
 await as(OWNER);
 const oldProfit=await report('pl',from,end),oldMonth=await overview(end),oldBS=await report('bs',from,'2023-06-29');
 await journal(end,bank,income,'20');
 await assert.rejects(close(fresh(),before),/changed since the preview/);
 const p=await preview();
 assert.equal(p.profit_minor,String(BigInt(amount)-980n));
 const earnings=p.profit_minor,finalProfit=await report('pl',from,end),finalMonth=await overview(end);
 assert.notDeepEqual(oldProfit,finalProfit);assert.notEqual(oldMonth,finalMonth);
 // Closing an already administratively locked year preserves an even later lock.
 await one('select set_books_lock((select version from acc_settings where id),$1)',[next]);
 const approved=await preview(),key=fresh(),saved=await close(key,approved);
 assert.equal(saved.journal_entry_id,key);assert.equal(saved.created_by,OWNER);
 assert.deepEqual(saved,await close(key,approved));
 await assert.rejects(close(key,approved,'Different approval reason'),/different details/);
 await assert.rejects(close(fresh(),approved),/next fiscal period/);
 assert.deepEqual(await report('pl',from,end),finalProfit);assert.equal(await overview(end),finalMonth);
 assert.deepEqual(await report('bs',from,'2023-06-29'),oldBS);
 const bs=await report('bs',from,end);
 assert.equal(bs.find(r=>r.code==='3100').amount_minor,earnings);
 assert.equal(bs.find(r=>r.account_id===null).amount_minor,'0');
 const tb=await report('trial',from,end);
 assert.equal(tb.some(r=>['4000','6100'].includes(r.code)),false);
 assert.equal(tb.reduce((v,r)=>v+BigInt(r.debit_minor)-BigInt(r.credit_minor),0n),0n);
 assert.deepEqual(await one('select locked_through::text,closed_through::text from acc_settings where id'),{locked_through:next,closed_through:end});
 await assert.rejects(db.query('select set_books_lock((select version from acc_settings where id),null)'),/keep_posted_close_locked/);
 await assert.rejects(journal(end,bank,income,'1'),/locked/);
 await assert.rejects(db.query('select reverse_journal_entry($1,$2,$3,$4)',[fresh(),key,next,'Reverse annual close']),/voiding|manual|correction/i);
 await assert.rejects(db.query('delete from acc_period_closes where id=$1',[key]),/permission denied/);
 await db.exec('begin');
 await admin("update staff set role='staff' where user_id=$1",[OWNER]);
 await assert.rejects(close(key,approved),/Only the owner/);await db.exec('rollback');
 const priv=await one("select has_function_privilege('anon','public.post_period_close(uuid,date,date,jsonb,text)','execute') anon_close,has_function_privilege('authenticated','public.acc_guard_journal_period()','execute') direct_guard,has_table_privilege('authenticated','public.acc_period_closes','insert') direct_write");
 assert.deepEqual(priv,{anon_close:false,direct_guard:false,direct_write:false});
 const nextP=await preview(next,end2);
 assert.equal(nextP.profit_minor,'-600');
 assert.equal((await close(fresh(),nextP)).preview.profit_minor,'-600');
 assert.equal((await report('bs',next,end2)).find(r=>r.code==='3100').amount_minor,String(BigInt(earnings)-600n));
 await assert.rejects(preview('2024-07-02','2024-07-31'),/next fiscal/);
 const zero=await preview('2024-07-01','2025-06-30');
 assert.equal(zero.profit_minor,'0');assert.equal((await close(fresh(),zero)).journal_entry_id,null);
 await admin('update accounting_memberships set active=false where user_id=$1',[OWNER]);
 await assert.rejects(close(key,approved),/accounting access/i);
 console.log('PASS: fiscal periods, exact profits and losses, balanced journals, reports and overview, approval, permanent floor, retries, stale review, history, corrections and zero activity');
}finally{await db.close();}
