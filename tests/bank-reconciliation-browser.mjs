import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sourceManifest} from '../scripts/audit-design-tokens.mjs';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

test('review, import, match, undo and withdraw using real reconciliation RPCs in local Chromium',async t=>{
 const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const pg=await createOrderFixture({extraMigrations:['202611300168_bank_reconciliation.sql','202612070173_bank_register_status.sql']});t.after(()=>pg.db.close());
 const bank='a0000000-0000-4000-8000-000000001200',equity='a0000000-0000-4000-8000-000000003000';
 await pg.as(pg.ACCOUNTS);await pg.one('select post_manual_journal($1,$2,$3,$4)',[pg.id(9900),'2026-11-09','Fixture bank deposit',JSON.stringify([
  {account_id:bank,debit_minor:'600',credit_minor:'0',description:'Local bank receipt'},
  {account_id:equity,debit_minor:'0',credit_minor:'600',description:'Counterparty'}])]);
 const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:375,height:820}});
 page.setDefaultTimeout(6000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.route('**/*',route=>route.abort());
 const signatures={get_bank_reconciliation:['p_statement_id','p_book_page','p_focus_line'],
  import_bank_statement:['p_id','p_account_id','p_reference','p_from','p_to','p_opening_minor','p_closing_minor','p_rows'],
  set_bank_reconciliation_match:['p_id','p_statement_line_id','p_journal_line_id','p_reverses_id','p_reason'],void_bank_statement:['p_statement_id','p_reason']};
 let loseImportReply=true;const writes=[];
 await page.exposeFunction('bankTestRpc',async(name,args)=>{
  const fields=signatures[name];assert.ok(Object.hasOwn(signatures,name));assert.deepEqual(Object.keys(args).sort(),[...fields].sort());
  const values=fields.map(k=>k==='p_rows'?JSON.stringify(args[k]):args[k]);
  try{
   const {data}=await pg.one('select '+name+'('+fields.map((_,i)=>'$'+(i+1)).join(',')+') data',values);
   if(name!=='get_bank_reconciliation')writes.push({name,args});
   if(name==='import_bank_statement'&&loseImportReply){loseImportReply=false;return {error:{message:'Lost fixture response'}};}
   return {data};
  }catch(error){return {error:{code:error.code,message:error.message}};}
 });
 await page.setContent('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main><section class="books"><div id="booksBody"></div></section></main></body></html>');
 await page.addStyleTag({content:sourceManifest(read('index.src.html')).styles.map(read).join('\n')});
 await page.addScriptTag({content:read('app.js').split('\n').find(line=>line.startsWith('const $='))});
 for(const file of ['vendor/xlsx.full.min.js','client-rules.js','sales-domain.js','accounting-ledger.js','books-automation.js','financial-import.js','bank-reconciliation.js']){
  await page.addScriptTag({content:read(file)});
 }
 await page.addScriptTag({content:"const me={user_id:'fixture'},client={rpc:bankTestRpc};let busy=false;async function run(f){if(busy)return;busy=true;try{return await f();}finally{busy=false;}};if(!crypto.randomUUID)crypto.randomUUID=()=>URL.createObjectURL(new Blob()).split('/').pop();"});
 await page.evaluate(()=>bankReconciliationWorkspace('fixture',()=>true));await page.getByRole('button',{name:'Import statement',exact:true}).click();
 const field=name=>page.locator('[name="'+name+'"]');
 await field('account').selectOption(bank);await field('reference').fill('Local statement');await field('from').fill('2026-11-01');await field('to').fill('2026-11-30');
 await field('opening').fill('0');await field('closing').fill('6.00');
 await field('file').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from('Unique bank code,Date,Amount,Description,Currency\n001,2026-11-10,6.00,Literal <img src=x>,TZS')});
 await field('column_id').selectOption('0');await page.getByRole('button',{name:'Review transactions'}).click();
 const confirm=page.getByRole('button',{name:'Confirm statement import'});
 assert.equal(await confirm.isEnabled(),true);assert.equal(await page.locator('#bankPreview img').count(),0);assert.deepEqual(writes,[]);
 await field('closing').fill('6');assert.equal(await confirm.isDisabled(),true);await page.getByRole('button',{name:'Review transactions'}).click();await confirm.click();
 await page.getByRole('button',{name:'Retry same bank statement import'}).click();await page.getByRole('button',{name:'Open saved details'}).click();
 assert.equal(writes.length,2);assert.deepEqual(writes[0].args,writes[1].args);
 await page.getByRole('button',{name:'Find matching posting'}).click();await page.getByRole('button',{name:'Review match'}).click();
 await page.getByRole('button',{name:'Match posting',exact:true}).click();await page.getByRole('button',{name:'Open saved details'}).click();
 await page.getByText('Reconciled',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Undo match'}).click();await field('reason').fill('Wrong document selected');await page.getByRole('button',{name:'Undo match',exact:true}).click();
 await page.getByRole('button',{name:'Open saved details'}).click();await page.getByText('Needs review',{exact:true}).waitFor();await page.getByText('Wrong document selected',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await page.getByRole('button',{name:'Withdraw statement'}).click();await field('reason').fill('Incorrect original statement');await page.getByRole('button',{name:'Withdraw statement',exact:true}).click();
 await page.getByRole('button',{name:'Open saved details'}).click();await page.getByText('Withdrawn',{exact:true}).waitFor();assert.deepEqual(errors,[]);
});
