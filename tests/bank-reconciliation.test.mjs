import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const local=vm.createContext({});
for(const path of ['vendor/xlsx.full.min.js','financial-import.js','bank-reconciliation.js'])vm.runInContext(readFileSync(new URL('../'+path,import.meta.url),'utf8'),local);
const file=csv=>local.bankStatementFile(local.XLSX.read(csv,{type:'string',raw:true}));
const map={date:0,id:1,amount:2,description:3,in:null,out:null,currency:4};
const ranged=(input,mapping=map,start='0',end='0')=>Array.from(local.bankStatementReview(input,mapping,'2026-11-01','2026-11-30',start,end),row=>({...row}));
test('signed CSV preserves IDs and amounts and leaves repeated equal transactions distinct',()=>{
 const f=file('Date,Transaction ID,Amount,Description,Currency\n2026-11-01,0001,"+90,071,992,547,409.93","Payment, incoming",TZS\n2026-11-02,0002,-4.00,same,TZS\n2026-11-02,0003,-4.00,same,tzs');
 const rows=ranged(f,map,'-1','90071992547400.93');
 assert.deepEqual(rows.map(r=>[r.transaction_id,r.amount_minor]),[['0001','9007199254740993'],['0002','-400'],['0003','-400']]);
 assert.equal(rows[0].description,'Payment, incoming');
});
test('bank column mapping supports deposits and withdrawals, header-only statements and signed overdrafts',()=>{
 const f=file('BankID,dd,Incoming,Outgoing\n001,2026-11-01,4,\n002,2026-11-02,,5');
 const mapping={id:0,date:1,amount:null,in:2,out:3,description:null,currency:null};
 assert.deepEqual(ranged(f,mapping,'0','-1').map(r=>r.amount_minor),['400','-500']);
 assert.deepEqual(ranged(file('Date,ID,Amt,Description,Currency')),[]);
 assert.equal(local.bankReconciliationMinor('-92233720368547758.08'),'-9223372036854775808');
 assert.throws(()=>local.bankReconciliationMinor('92233720368547758.08'),/limit/);
});
test('invalid or ambiguous import inputs cannot become a reviewed statement',()=>{
 const f=file('Date,ID,Amount,Description,Currency\n2026-11-02,01,10,test,TZS');
 for(const [csv,why] of [['2026-11-01,001,1,a,TZS\n2026-11-02,001,1,b,TZS',/unique/],['2026-12-01,001,1,a,TZS',/outside/],
  ['2026-11-02,001,1,a,USD',/TZS/],['2026-11-31,001,1,a,TZS',/valid/],['2026-11-01,001,0,a,TZS',/nonzero/],
  ['2026-11-01,001,1.000,a,TZS',/decimal/],['2026-11-01,,2,a,TZS',/unique/]]){
  assert.throws(()=>ranged(file('Date,ID,Amount,Description,Currency\n'+csv)),why);
 }
 assert.throws(()=>ranged(f,{...map,id:0}),/once/);
 assert.throws(()=>ranged(f,{...map,amount:null}),/both/);
 assert.throws(()=>ranged(f,map,'0','9'),/closing/);
});
