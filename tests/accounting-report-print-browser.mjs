import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {sourceManifest} from '../scripts/audit-design-tokens.mjs';

test('long references, dates and exact balances fit both printed reports',async t=>{
 const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const module=process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs');
 const {chromium}=await import(pathToFileURL(module).href);
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:720,height:1050}});
 await page.route('**/*',route=>route.abort());
 await page.setContent('<!doctype html><body class="books-printing"><main><section class="books"><div id="booksBody"><section id="result" class="card books-print-active"></section></div></section></main>');
 await page.addStyleTag({content:sourceManifest(read('index.src.html')).styles.map(read).join('\n')});
 await page.addScriptTag({content:read('app.js').split('\n').find(line=>line.startsWith('const $='))});
 for(const file of ['sales-domain.js','accounting-ledger.js','financial-import.js','books-automation.js','supplier-statement.js','supplier-books.js','comparative-profit-loss.js']){
  await page.addScriptTag({content:read(file)});
 }
 await page.emulateMedia({media:'print'});
 for(const kind of ['statement','comparison']){
  await page.evaluate(kind=>{
   const range={from:'2026-11-01',to:'2026-11-30'},target=document.querySelector('.books-print-active');
   const amount='9007199254740993',reference='W'.repeat(120);
   if(kind==='statement'){
    const data={as_of:range.to,suppliers:[{id:'supplier',name:'Supplier'}],payments:[],credits:[],refunds:[],
     bills:[{id:'bill',supplier_id:'supplier',bill_date:range.from,bill_number:'BILL-0001',total_minor:amount,reference}],
     ageing:[{supplier_id:'supplier',balance_minor:amount}],summary:{balance_minor:amount,difference_minor:null}};
    renderSupplierStatement(target,data,{supplier:'supplier',from:range.from,date:range.to},()=>true);
   }else{
    target.id='booksComparisonResult';delete target.dataset.statementResult;
    target.innerHTML=booksProfitComparisonReport(range,booksPreviousProfitPeriod(range.from,range.to),
     [{account_id:'income',account_type:'income',code:'4000',name:reference,amount_minor:amount}],[]).html;
   }
  },kind);
  const metrics=await page.locator('.books-print-active').evaluate(target=>{
   const table=target.querySelector('table'),body=table.tBodies[0];
   const referenceSelector=target.hasAttribute('data-statement-result')?'tr:nth-child(2) td:nth-child(4)':'tr:first-child th';
   const cell=body.querySelector(referenceSelector),rightEdge=target.getBoundingClientRect().right;
   return {lastColumnRight:body.rows[body.rows.length-1].lastElementChild.getBoundingClientRect().right,
    rightEdge,textWidth:cell.scrollWidth,cellWidth:cell.clientWidth};
  });
  assert.ok(metrics.lastColumnRight<=metrics.rightEdge+1,kind+' clips the final amount column');
  assert.ok(metrics.textWidth<=metrics.cellWidth+1,kind+' clips the unbroken reference');
 }
});
