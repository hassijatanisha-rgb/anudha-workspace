import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {dom} from './helpers/dom-identity.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const from='2025-04-01',to='2025-04-30';
const group=(inflow='0',outflow='0',count='0')=>({inflow_minor:inflow,outflow_minor:outflow,entry_count:count});
const snapshot=()=>({currency:'TZS',from_date:from,to_date:to,opening_minor:'900719925474099301',closing_minor:'900719925474099401',
 activities:{operating:group('100','0','1'),investing:group('0','50','1'),financing:group('70','0','1'),
  unclassified:group('0','10','1'),opening_adjustment:group('0','10','1')},review_entries:['J-<review>']});
function fixture(){
 const document=dom(),$=selector=>document.querySelector(selector),calls=[],downloads=[],prints=[];
 document.body.innerHTML='<section id="booksBody"></section>';
 const ctx=vm.createContext({document,$,run:fn=>fn(),client:{rpc(name,args){assert.equal(name,'acc_cash_flow_report');return new Promise(resolve=>calls.push({args,done:data=>resolve({data}),fail:message=>resolve({error:{message}})}));}}});
 vm.runInContext(read('app.js').split('\n').find(line=>line.startsWith('const $=')),ctx);
 for(const file of ['sales-domain.js','accounting-ledger.js','cash-flow-report.js'])vm.runInContext(read(file),ctx,{filename:file});
 ctx.booksDownload=(name,csv)=>downloads.push({name,csv});ctx.booksPrint=area=>prints.push(area);
 let active=true;
 return {ctx,$,calls,downloads,prints,leave:()=>{active=false;},open:()=>ctx.booksCashFlowReport({kind:'cash-flow',from,to},()=>active)};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('cash flow statement verifies exact amounts, bounds review references and rejects mismatched or incomplete snapshots',()=>{
 const {ctx}=fixture(),build=data=>ctx.booksCashFlowStatement(data,from,to);
 const data=snapshot(),report=build(data);
 assert.equal(report.balances[0].net,900719925474099301n);
 assert.equal(report.balances[1].net,110n);
 assert.equal(report.balances.at(-1).net,900719925474099401n);
 const quiet=snapshot();for(const key in quiet.activities)quiet.activities[key]=group();
 quiet.closing_minor=quiet.opening_minor;quiet.review_entries=[];
 assert.match(ctx.booksCashFlowContent(build(quiet)).html,/No cash activity for this period/);
 for(const edit of [d=>{d.to_date=from;},d=>{d.currency='USD';},d=>{d.closing_minor='1';},d=>{d.opening_minor=123;},
  d=>{delete d.activities.operating;},d=>{d.activities.operating.entry_count='0';},d=>{d.activities.investing.outflow_minor='-50';},
  d=>{d.review_entries=[];},d=>{d.review_entries=Array(11).fill('entry');d.activities.unclassified.entry_count='11';}]){
  const bad=snapshot();edit(bad);assert.throws(()=>build(bad),/reconciled/);
 }
});

test('reports use one dated RPC, escape review references, export exact signed TZS decimals and print the verified result',async()=>{
 const f=fixture();f.open();
 assert.equal(f.calls.length,1);assert.deepEqual({...f.calls[0].args},{p_from:from,p_to:to});
 const csv=f.$('#booksReportCsv'),print=f.$('#booksReportPrint'),result=f.$('#booksCashFlowResult');
 assert.ok(csv.disabled&&print.disabled);
 f.calls[0].done(snapshot());await tick();
 assert.ok(!result.hidden&&!csv.disabled&&!print.disabled);
 assert.equal(result.querySelector('review'),null);assert.match(result.textContent,/J-<review>/);
 assert.equal(result.querySelectorAll('table[aria-label]').length,2);
 assert.equal(result.querySelectorAll('th[scope="row"]').length,8);
 assert.equal(result.querySelectorAll('[role="region"][tabindex="0"]').length,2);
 csv.onclick();print.onclick();assert.equal(f.prints[0],result);assert.equal(f.downloads[0].name,'cash-flow-2025-04-01-to-2025-04-30.csv');
 assert.match(f.downloads[0].csv,/Investing activities,0\.00,0\.50,-0\.50/);
 assert.match(f.downloads[0].csv,/Closing cash balance,,,9007199254740994\.01/);
 assert.match(f.downloads[0].csv,/J-<review>/);
});

test('date edits invalidate stale loads and exports, and a failed request can be retried',async()=>{
 const f=fixture();f.open();
 const form=f.$('#booksReportForm'),status=f.$('#booksCashFlowStatus'),result=f.$('#booksCashFlowResult'),csv=f.$('#booksReportCsv');
 const edit=()=>form.oninput({target:{name:'from'}}),submit=()=>form.onsubmit({preventDefault(){}});
 form.elements.from.value='2025-05-01';edit();await submit();
 assert.equal(f.calls.length,1);assert.match(status.textContent,/valid date range/);
 f.calls[0].done(snapshot());await tick();assert.ok(result.hidden&&csv.disabled);
 form.elements.from.value=from;edit();const failed=submit();
 f.calls[1].fail('Connection lost');await failed;assert.match(status.textContent,/Connection lost/);
 const retry=submit();f.calls[2].done(snapshot());await retry;
 assert.ok(!result.hidden&&!csv.disabled);
 const oldExport=csv.onclick;edit();oldExport();assert.equal(f.downloads.length,0);
 const departed=submit();f.leave();f.calls[3].done(snapshot());await departed;
 assert.ok(result.hidden&&csv.disabled);
});
