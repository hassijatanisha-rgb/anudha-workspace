import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const context=vm.createContext({});
for(const name of ['financial-import','books-automation','supplier-statement']){
 vm.runInContext(readFileSync(new URL('../'+name+'.js',import.meta.url),'utf8'),context);
}
const from='2026-11-01',to='2026-11-30',supplier='supplier-a';
function snapshot(balance='0'){
 return {as_of:to,suppliers:[{id:supplier,name:'Supplier A'},{id:'other',name:'Supplier B',active:false}],
  bills:[],payments:[],credits:[],refunds:[],ageing:balance==='0'?[]:[{supplier_id:supplier,balance_minor:balance}],
  summary:{difference_minor:null,balance_minor:balance}};
}
function document(kind,id,date,amount,extra={}){
 const amountKey=kind==='bill'||kind==='credit'?'total_minor':'amount_minor';
 return {id,supplier_id:supplier,[kind+'_date']:date,[kind+'_number']:id.toUpperCase(),[amountKey]:amount,
  reference:'Ref '+id,voided_on:null,...extra};
}
const report=(data,start=from,end=to,id=supplier)=>structuredClone(context.supplierStatement(data,id,start,end));

test('opening liability, cash movements, credits and reversals reconcile across the inclusive period',()=>{
 const data=snapshot('1400');
 data.bills=[document('bill','b1','2026-10-10','1200'),document('bill','b2',from,'500',{voided_on:'2026-12-01'})];
 data.payments=[document('payment','p1','2026-10-14','300',{voided_on:'2026-11-12'}),
  document('payment','p2','2026-11-06','400')];
 data.credits=[document('credit','c1','2026-11-11','300',{voided_on:to})];
 data.refunds=[document('refund','r1','2026-11-15','100')];
 data.allocations=[{allocation_date:'2026-11-08',lines:[{amount_minor:'200'}]}];
 data.credit_releases=[{release_date:'2026-11-11',amount_minor:'100'}];
 const result=report(data);
 assert.deepEqual([result.opening_balance_minor,result.total_debit_minor,result.total_credit_minor,result.closing_balance_minor],['900','700','1200','1400']);
 assert.deepEqual(result.rows.map(row=>[row.kind,row.document_number,row.is_reversal,row.debit_minor,row.credit_minor,row.balance_minor]),[
  ['bill','B2',false,'0','500','1400'],['payment','P2',false,'400','0','1000'],['credit','C1',false,'300','0','700'],
  ['payment','P1',true,'0','300','1000'],['refund','R1',false,'0','100','1100'],['credit','C1',true,'0','300','1400']
 ]);
 assert.equal(result.rows.at(-1).entry_date,to);
 assert.equal(result.rows.at(-1).source_id,'c1');
 assert.equal(result.rows.at(-1).reference,'Ref c1');
});

test('opening schedules enter at cutover and a same-cutover replacement is counted once',()=>{
 const data=snapshot('80'),cutover='2026-11-09';
 data.bills=[document('bill','replaced','2026-08-01','80',{opening_import_id:'old',opening_cutover_date:cutover,voided_on:cutover}),
  document('bill','new','2026-08-20','100',{opening_import_id:'current',opening_cutover_date:cutover})];
 data.payments=[document('payment','advance',cutover,'20',{opening_import_id:'current',opening_cutover_date:cutover})];
 const result=report(data);
 assert.equal(result.opening_balance_minor,'0');
 assert.deepEqual(result.rows.map(row=>[row.entry_date,row.kind,row.source_id,row.debit_minor,row.credit_minor]),[
  [cutover,'opening_advance','advance','20','0'],[cutover,'opening_bill','new','0','100']
 ]);
 const quiet=report(data,'2026-11-10');
 assert.deepEqual([quiet.opening_balance_minor,quiet.closing_balance_minor,quiet.rows],['80','80',[]]);
});

test('bill and refund reversals cancel their original postings on the effective day',()=>{
 const data=snapshot('-50');
 data.payments=[document('payment','p','2026-10-01','50')];
 data.refunds=[document('refund','r',from,'40',{voided_on:from})];
 data.bills=[document('bill','b',to,'75',{voided_on:to})];
 const result=report(data);
 assert.deepEqual(result.rows.map(row=>[row.source_id,row.is_reversal,row.balance_minor]),[
  ['r',false,'-10'],['r',true,'-50'],['b',false,'25'],['b',true,'-50']
 ]);
 assert.equal(result.total_debit_minor,'115');assert.equal(result.total_credit_minor,'115');
});

test('all-supplier snapshots isolate suppliers and preserve advances and values above 2^53',()=>{
 const large='9007199254740993',data=snapshot('-'+large);
 data.summary={difference_minor:'0',balance_minor:'7'};
 data.payments=[document('payment','p',from,large)];
 data.bills=[document('bill','other-bill',from,'9007199254741000',{supplier_id:'other'})];
 data.ageing.push({supplier_id:'other',balance_minor:'9007199254741000'});
 const result=report(data);
 assert.deepEqual(result,{supplier_id:supplier,supplier:'Supplier A',currency:'TZS',from_date:from,to_date:to,
  opening_balance_minor:'0',total_debit_minor:large,total_credit_minor:'0',closing_balance_minor:'-'+large,
  rows:[{entry_date:from,kind:'payment',source_id:'p',document_number:'P',reference:'Ref p',is_reversal:false,
   debit_minor:large,credit_minor:'0',balance_minor:'-'+large}]});
 assert.equal(report(data,from,to,'other').closing_balance_minor,'9007199254741000');
});

test('no activity returns zero; bad dates, stale snapshots and unverified balances are rejected',()=>{
 const data=snapshot();
 assert.deepEqual(report(data).rows,[]);
 assert.throws(()=>report(data,'2026-11-31'),/valid/);
 assert.throws(()=>report(data,to,from),/period/);
 assert.throws(()=>report(data,from,'2026-11-29'),/end date/);
 assert.throws(()=>report(data,from,to,'absent'),/Choose a supplier/);
 data.bills=[document('bill','b',from,'5')];
 assert.throws(()=>report(data),/closing balance/);
 data.ageing=[{supplier_id:supplier,balance_minor:'5'}];
 assert.throws(()=>report(data),/closing balance/);
 data.summary.balance_minor='5';
 data.bills[0].total_minor=5;
 assert.throws(()=>report(data),/accounting amounts/);
 data.bills[0].total_minor='5';data.bills[0].currency='USD';
 assert.throws(()=>report(data),/TZS/);
});
