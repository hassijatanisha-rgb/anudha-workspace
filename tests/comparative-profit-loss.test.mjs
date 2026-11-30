import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {dom} from './helpers/dom-identity.mjs';

const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const row=(account_id,code,name,account_type,amount_minor)=>({account_id,code,name,account_type,amount_minor});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const document=dom(),$=selector=>document.querySelector(selector);
 document.body.innerHTML='<div id="booksBody"></div>';
 const calls=[],downloads=[],prints=[];
 const ctx=vm.createContext({document,$,run:fn=>fn(),esc:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  client:{rpc(name,args){assert.equal(name,'acc_financial_report');return new Promise(resolve=>{
   calls.push({args,rows:rows=>resolve({data:{kind:'pl',row_count:rows.length,rows}}),error:message=>resolve({error:{message}})});
  });}}});
 for(const file of ['sales-domain.js','comparative-profit-loss.js','accounting-ledger.js'])vm.runInContext(source(file),ctx,{filename:file});
 ctx.booksDownload=(name,text)=>downloads.push({name,text});
 ctx.booksPrint=area=>prints.push(area);
 const request={kind:'pl-compare',from:'2024-03-01',to:'2024-03-02'};
 let active=true;
 const open=()=>ctx.booksComparativeProfitLoss(request,()=>active);
 return {ctx,document,$,calls,downloads,prints,open,leave:()=>{active=false;}};
}

test('previous range is adjacent and has the same inclusive number of calendar days',()=>{
 const {ctx}=fixture(),previous=(from,to)=>({...ctx.booksPreviousProfitPeriod(from,to)});
 assert.deepEqual(previous('2024-03-01','2024-03-02'),{from:'2024-02-28',to:'2024-02-29'});
 assert.deepEqual(previous('2025-01-01','2025-01-01'),{from:'2024-12-31',to:'2024-12-31'});
 assert.deepEqual(previous('2026-11-01','2026-11-30'),{from:'2026-10-02',to:'2026-10-31'});
 for(const [from,to] of [['','2026-01-01'],['2025-02-29','2025-03-01'],['2025-05-12','2025-05-11'],['0001-01-01','0001-01-01']])assert.throws(()=>previous(from,to),/Choose/);
});

test('one-sided accounts, returns and large amounts reconcile exactly in TZS',()=>{
 const {ctx}=fixture();
 const sale=row('sales','4000','Sales','income','900719925474099301');
 const refund=row('refund','4010','Refund','income','-101');
 const rent=row('rent','5000','Rent','expense','150');
 const current=[sale,refund],prior=[rent,{...sale,amount_minor:'900719925474099300'}];
 const values=Array.from(ctx.booksCompareProfitRows(current,prior),x=>[x.name,x.selected,x.previous,x.variance]);
 assert.deepEqual(values,[['Sales',900719925474099301n,900719925474099300n,1n],['Refund',-101n,0n,-101n],
  ['Total income',900719925474099200n,900719925474099300n,-100n],['Rent',0n,150n,-150n],
  ['Total expenses',0n,150n,-150n],['Net profit / (loss)',900719925474099200n,900719925474099150n,50n]]);
 const report=ctx.booksProfitComparisonReport({from:'2024-03-01',to:'2024-03-02'},{from:'2024-02-28',to:'2024-02-29'},current,prior);
 assert.match(report.html,/9,007,199,254,740,993\.01/);
 assert.match(report.html,/\+TZS\s*0\.01/);
 assert.match(report.html,/-TZS\s*1\.50/);
 assert.throws(()=>ctx.booksCompareProfitRows([sale,sale],[]),/inconsistent/);
 assert.throws(()=>ctx.booksCompareProfitRows([sale],[{...sale,account_type:'expense'}]),/inconsistent/);
});

test('both complete snapshots are required before printing or exporting a comparison',async()=>{
 const f=fixture();f.open();
 const form=f.$('#booksReportForm'),result=f.$('#booksComparisonResult'),status=f.$('#booksComparisonStatus'),csv=f.$('#booksReportCsv'),print=f.$('#booksReportPrint');
 assert.deepEqual(f.calls.map(call=>({...call.args})),[{p_kind:'pl',p_from:'2024-03-01',p_to:'2024-03-02'},{p_kind:'pl',p_from:'2024-02-28',p_to:'2024-02-29'}]);
 f.calls[0].rows([]);await tick();assert.equal(csv.disabled,true);
 f.calls[1].error('Connection lost');await tick();
 assert.match(status.textContent,/Connection lost/);assert.ok(result.hidden&&csv.disabled&&print.disabled);
 const pending=form.onsubmit({preventDefault(){}});
 f.calls[2].rows([row('sale','4000','=1+2<script>','income','1')]);f.calls[3].rows([]);await pending;
 assert.equal(result.querySelector('script'),null);
 assert.equal(result.querySelector('table').getAttribute('aria-label'),'Comparative profit and loss');
 assert.equal(result.querySelector('[role="region"]').getAttribute('tabindex'),'0');
 assert.equal(result.querySelectorAll('th[scope="row"]').length,4);
 assert.match(result.textContent,/accounts net to zero in the previous period/);
 assert.match(result.textContent,/Previous · 2024-02-28 to 2024-02-29/);
 csv.onclick();print.onclick();assert.equal(f.prints[0],result);
 assert.match(f.downloads[0].text,/'=1\+2<script>/);
 assert.match(f.downloads[0].text,/Previous · 2024-02-28 to 2024-02-29/);
 assert.match(f.downloads[0].name,/2024-03-01-to-2024-03-02\.csv$/);
 const oldExport=csv.onclick;
 form.elements.from.value='2024-03-05';form.oninput({target:{name:'from'}});
 await form.onsubmit({preventDefault(){}});oldExport();
 assert.match(status.textContent,/start on or before the end/);
 assert.equal(f.calls.length,4);assert.equal(f.downloads.length,1);assert.ok(result.hidden&&csv.disabled&&print.disabled);
});

test('downloaded CSV preserves exact TZS decimals and quotes formula-like account names as text',async()=>{
 const f=fixture();f.open();
 const sale=row('sale','4000','Sales','income','900719925474099301');
 f.calls[0].rows([sale,row('reversal','4010','=SUM(1,2)','income','-201')]);
 f.calls[1].rows([{...sale,amount_minor:'900719925474099300'},row('reversal','4010','=SUM(1,2)','income','-100')]);
 await tick();f.$('#booksReportCsv').onclick();
 const lines=f.downloads[0].text.split('\n');
 assert.equal(lines[0],'Section,Code,Account,Current · 2024-03-01 to 2024-03-02 (TZS),Previous · 2024-02-28 to 2024-02-29 (TZS),Variance (TZS)');
 assert.equal(lines[1],'Income,4000,Sales,9007199254740993.01,9007199254740993.00,0.01');
 assert.equal(lines[2],`Income,4010,"'=SUM(1,2)",-2.01,-1.00,-1.01`);
 assert.equal(lines.at(-1),'Result,,Net profit / (loss),9007199254740991.00,9007199254740992.00,-1.00');
});

test('a late result or error cannot replace a newer comparison or update a departed workspace',async()=>{
 const f=fixture();f.open();
 const form=f.$('#booksReportForm'),result=f.$('#booksComparisonResult'),status=f.$('#booksComparisonStatus');
 form.elements.from.value='2024-04-01';form.elements.to.value='2024-04-01';form.oninput({target:{name:'to'}});
 const newer=form.onsubmit({preventDefault(){}});
 f.calls[2].rows([]);f.calls[3].rows([]);await newer;
 f.calls[0].error('Old failure');f.calls[1].rows([]);await tick();
 assert.equal(status.textContent,'Comparison ready.');
 assert.match(result.textContent,/accounts net to zero in both periods/);
 assert.match(result.textContent,/Current · 2024-04-01 to 2024-04-01/);
 assert.equal(result.querySelectorAll('tbody tr').length,3);
 const departed=form.onsubmit({preventDefault(){}});f.leave();
 f.calls[4].rows([]);f.calls[5].rows([]);await departed;
 assert.ok(result.hidden);assert.ok(f.$('#booksReportCsv').disabled);
});
