import {leaveContextSource} from './helpers/leave-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const enabled=process.env.PROFORMA_BROWSER_QA==='1';
const sources=['ui-motion.js','ui-dialogs.js','action-feedback.js','client-rules.js','ui-page-header.js','status-ui.js','business-date.js','row-index.js','company-forms.js','sales-domain.js','customer-contracts.js','product-pricing.js','proforma-commercial.js','sales-delivery.js','action-forms.js','accounting-access.js','proforma-accounting-queue.js','accounting-shell.js','accounting-workspace.js','workspace-refresh.js'].map(name=>readFileSync(new URL('../'+name,import.meta.url),'utf8'));
let browser;
test.before(async()=>{
 if(!enabled)return;
 const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
 browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
});
test.after(async()=>{await browser?.close()});
const acceptance=(name,fn)=>test(name,{skip:!enabled&&'Set PROFORMA_BROWSER_QA=1 with local Playwright and Chrome'},fn);
async function fixture(t){
 const page=await browser.newPage();t.after(()=>page.close());page.setDefaultTimeout(2500);
 await page.route('**/*',route=>route.request().url()==='https://fixture.test/'?route.fulfill({contentType:'text/html',body:'<section id="content"></section><div id="notice"></div>'}):route.abort());
 await page.goto('https://fixture.test/#/go/sales/proformas');
 await page.addStyleTag({content:readFileSync(new URL('../tokens.css',import.meta.url),'utf8')});
 const pageErrors=[];page.on('pageerror',error=>pageErrors.push(error.message));t.after(()=>assert.deepEqual(pageErrors,[]));
 await page.evaluate(()=>{
  window.$=s=>document.querySelector(s);window.me={user_id:'actor',role:'staff'};window.view='sales';window.hasArea=()=>true;
  window.esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let sequence=0;crypto.randomUUID=()=>`00000000-0000-0000-0000-${String(++sequence).padStart(12,'0')}`;
  window.message=s=>$('#notice').textContent=s;
  window.busy=false;window.pending=0;window.run=async fn=>{pending++;try{await fn()}catch(error){message(error.message)}finally{pending--}};
  window.syncWorkspaceNavigation=()=>{};window.inventoryLoaded=true;window.loadInventoryOperations=async()=>{};
  window.organizations=[{id:'branch',name:'Fixture Hospital',location:'Dar'}];window.orgIndex=new Map(organizations.map(row=>[row.id,row]));
  window.contacts=[{id:'contact',organization_id:'branch',first_name:'Named',last_name:'Contact',status:'valid'}];
  window.products=[{id:'product',name:'Fixture Product',sku:'SKU'}];window.inventoryLocations=[];window.inventoryLots=[];
  window.listsLoaded=true;window.loadLists=async()=>{listsLoaded=true};
  window.inventoryOption=(id,label,selected=false)=>`<option value="${esc(id)}" ${selected?'selected':''}>${esc(label)}</option>`;
  window.inventoryProductChoice=p=>p.name;window.inventoryProductFromChoice=value=>products.find(p=>p.name===value);
  window.rows=[];window.lines=[];window.revisions=[];window.contracts=[];window.prices=[{product_id:'product',currency:'TZS',unit_price_minor:10000,version:1}];window.calls=[];window.loads=0;window.accountingAllowed=true;window.accessChecks=0;window.reads=[];window.pageReads=[];
  window.client={from:table=>{
   const query={},filters=[];let bounds=null,limit=null,single=false;
   for(const method of ['select','order'])query[method]=()=>query;
   query.eq=(key,value)=>{filters.push([key,value]);return query};query.is=(key,value)=>{filters.push([key,value,'is']);return query};query.neq=(key,value)=>{filters.push([key,value,'neq']);return query};query.in=(key,values)=>{filters.push([key,values,'in']);return query};query.range=(start,end)=>{bounds=[start,end];return query};query.limit=value=>{limit=value;return query};query.single=()=>{single=true;return query};
   query.then=(ok,bad)=>{loads++;reads.push({table,filters,bounds,limit,single});let data=table==='sales_proformas'?rows:table==='sales_proforma_lines'?lines:table==='sales_proforma_revisions'?revisions:table==='customer_contracts'?contracts:table==='product_sale_prices'?prices:[];data=data.filter(row=>filters.every(([key,value,kind])=>kind==='in'?value.includes(row[key]):kind==='is'?(row[key]??null)===value:kind==='neq'?row[key]!==value:row[key]===value));if(limit!==null)data=data.slice(0,limit);if(bounds)data=data.slice(bounds[0],bounds[1]+1);return Promise.resolve({data:structuredClone(single?data[0]:data)}).then(ok,bad)};return query;
  },rpc:async(name,args)=>{
   if(name==='accounting_access'){accessChecks++;return {data:accountingAllowed}}
   if(name==='sales_proforma_page'){
    pageReads.push(args);
    if(rows.length)throw Error('This write-flow fixture expects an empty initial Pro forma register');
    return {data:{rows:[],total:0,page:0,pages:1,counts:{all:0,mine:0,placement:0},live_status:[],discount_policy:null}};
   }
   calls.push({name,args});if(window.delaySave)await new Promise(resolve=>window.releaseSave=resolve);
   if(window.saveError)return {error:{message:saveError,...(window.saveErrorCode?{code:window.saveErrorCode}:{})}};
   if(window.invalidResponse)return {data:window.invalidResponse==='empty'?null:window.invalidResponse==='wrong-id'?{id:'different',version:1}:{id:args.p_id}};
   if(name==='advance_sales_proforma'){
    const row=rows.find(row=>row.id===args.p_id);row.status=args.p_action==='accept'?'accepted':args.p_action==='send'?'sent':'draft';row.version++;return {data:structuredClone(row)};
   }
   const row={id:args.p_id,version:args.p_expected_version+1,revision:args.p_expected_version+1,document_number:'PF-FIXTURE',status:'draft',prepared_by:me.user_id,organization_id:args.p_organization_id,contact_id:args.p_contact_id,currency:args.p_currency,valid_until:args.p_valid_until,delivery_period:args.p_delivery_period,payment_terms:args.p_payment_terms,notes:args.p_notes,commercial_kind:args.p_commercial_kind,contract_id:args.p_contract_id,installation_required:args.p_installation_required,installation_charge_notes:args.p_installation_charge_notes,internal_notes:args.p_internal_notes,subtotal_minor:10000,discount_minor:0,tax_minor:0,total_minor:10000};
   row.revision=(rows.find(r=>r.id===row.id)?.revision||0)+1;
   const totals=args.p_lines.map(proformaLineTotal);row.subtotal_minor=totals.reduce((sum,line)=>sum+line.gross,0);row.discount_minor=totals.reduce((sum,line)=>sum+line.discount,0);row.tax_minor=totals.reduce((sum,line)=>sum+line.tax,0);row.total_minor=row.subtotal_minor-row.discount_minor+row.tax_minor;
   rows=rows.filter(r=>r.id!==row.id).concat(row);
   lines=lines.filter(l=>l.proforma_id!==row.id).concat(args.p_lines.map((l,i)=>({id:row.id+'-line-'+i,proforma_id:row.id,product_id:l.productId,sort_order:i,description:l.description,quantity:l.quantity,uom:l.uom,unit_price_minor:l.unitPriceMinor,discount_basis_points:l.discountBasisPoints,tax_basis_points:l.taxBasisPoints})));
   const organization=organizations.find(o=>o.id===row.organization_id),contact=contacts.find(c=>c.id===row.contact_id);
   const snapshot={documentNumber:row.document_number,revision:row.revision,organizationId:row.organization_id,contactId:row.contact_id,organizationName:organization.name,organizationLocation:organization.location,contactName:[contact.title==='N/A'?'':contact.title,contact.first_name,contact.last_name].filter(Boolean).join(' '),currency:row.currency,validUntil:row.valid_until,deliveryPeriod:row.delivery_period,paymentTerms:row.payment_terms,notes:row.notes,commercialKind:row.commercial_kind,contractId:row.contract_id,installationRequired:row.installation_required,installationChargeNotes:row.installation_charge_notes,subtotalMinor:row.subtotal_minor,discountMinor:row.discount_minor,taxMinor:row.tax_minor,totalMinor:row.total_minor,lines:args.p_lines.map(line=>({...line,productName:products.find(p=>p.id===line.productId).name}))};
   const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
   if(revisions.some(revision=>revision.proforma_id===row.id&&revision.revision===row.revision))throw Error('Revision already exists');
   revisions.push(freeze(structuredClone({proforma_id:row.id,revision:row.revision,created_by:me.user_id,snapshot})));
   return {data:row};
  }};
 });
 for(const source of sources)await page.addScriptTag({content:source});
 await page.evaluate(()=>{window.sessionLoadEpoch=0;window.booksPostingConfirmLeave=()=>true;window.inventoryConfirmLeave=()=>true;window.confirmPurchasingLeave=()=>true;window.returnCreditPostingConfirmLeave=()=>true;window.financialImportConfirmLeave=async()=>true;window.openingReceivablesConfirmLeave=async()=>true;});
 await page.addScriptTag({content:leaveContextSource});
 await page.evaluate(()=>salesDeliveryWorkspace());
 assert.deepEqual(await page.evaluate(()=>({pageReads:pageReads.length,writes:calls.length})),{pageReads:1,writes:0});return page;
}
async function fillEntry(p){
 await p.locator('#newProforma').click();await p.waitForFunction(()=>pending===0);
 assert.equal(await p.locator('#proformaForm').count(),1,await p.locator('body').innerText());
 await p.locator('[name="organizationId"]').selectOption('branch');await p.locator('[name="contactId"]').selectOption('contact');
 await p.locator('[name="productChoice"]').fill('Fixture Product');await p.locator('[name="productChoice"]').press('Tab');
 assert.equal(await p.locator('[name="unitPrice"]').inputValue(),'100.00');assert.equal(await p.locator('[name="unitPrice"]').isEditable(),false);
 await p.locator('[name="description"]').fill('Fixture description');
 await p.locator('[name="installationRequired"]').selectOption('yes');await p.locator('[name="installationChargeNotes"]').fill('Fixture service terms');await p.locator('[name="internalNotes"]').fill('Fixture internal planning');
}
async function save(p,count=1){await p.locator('#proformaForm [type="submit"]').click();await p.waitForFunction(()=>pending===0);assert.equal(await p.evaluate(()=>calls.length),count,await p.locator('#notice,[data-proforma-errors],.field-error').allTextContents().then(x=>x.join(' | ')))}
async function openSaved(p){await p.locator('[data-sales-saved] button').click();await p.waitForFunction(()=>pending===0);assert.equal(await p.locator('[data-document-card]').count(),1,await p.locator('body').innerText());}
acceptance('Added proforma items can be removed immediately',async t=>{
 const p=await fixture(t);await fillEntry(p);await p.locator('#addSalesLine').click();
 assert.equal(await p.locator('[data-proforma-line]').count(),2);
 await p.locator('[data-remove-sales-line]').last().click();assert.equal(await p.locator('[data-proforma-line]').count(),1);
});
acceptance('Create retry retains its document ID and entered values after failed RPC',async t=>{
 const p=await fixture(t);await fillEntry(p);await p.evaluate(()=>window.saveError='Connection lost');await save(p);
 assert.equal(await p.locator('[name="description"]').inputValue(),'Fixture description');await p.locator('[data-proforma-retry]').click();await p.waitForFunction(()=>calls.length===2&&pending===0);
 const calls=await p.evaluate(()=>window.calls);assert.equal(calls[0].args.p_id,calls[1].args.p_id);
 assert.equal(calls[1].args.p_expected_version,0);
});
for(const invalid of ['empty','wrong-id','missing-version'])acceptance(`Unconfirmed save (${invalid}) preserves the editor`,async t=>{
 const p=await fixture(t);await fillEntry(p);await p.evaluate(value=>window.invalidResponse=value,invalid);await save(p);
 assert.equal(await p.locator('#proformaForm').count(),1);
 assert.equal(await p.locator('[name="description"]').inputValue(),'Fixture description');
 assert.doesNotMatch(await p.locator('#notice').innerText(),/saved with an immutable revision/i);
});
acceptance('Save disables submission while pending and restores it after a definite SQL rejection',async t=>{
 const p=await fixture(t);await fillEntry(p);await p.evaluate(()=>{window.delaySave=true;window.saveError='Retry later';window.saveErrorCode='P0001'});
 await p.locator('#proformaForm [type="submit"]').click();await p.waitForFunction(()=>typeof releaseSave==='function');
 assert.equal(await p.locator('#proformaForm [type="submit"]').isDisabled(),true);
 await p.evaluate(()=>releaseSave());await p.waitForFunction(()=>pending===0);
 assert.equal(await p.locator('#proformaForm [type="submit"]').isDisabled(),false);
});
acceptance('Confirmed create retains its editor and opens the saved document explicitly for print',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);
 assert.equal(await p.locator('#proformaForm').count(),1);await p.locator('[data-sales-saved] button').click();await p.waitForFunction(()=>pending===0);assert.equal(await p.locator('#proformaForm').count(),0);assert.equal(await p.locator('[data-document-card]').count(),1,await p.locator('#notice').innerText());assert.equal(await p.locator('[data-document-card] .heading h2').textContent(),'PF-FIXTURE');
 const saved=await p.evaluate(()=>({args:calls[0].args,snapshot:revisions[0].snapshot}));assert.equal(saved.args.p_lines[0].unitPriceMinor,10000);assert.equal(saved.args.p_commercial_kind,'sale');assert.equal(saved.args.p_installation_required,true);assert.equal(saved.args.p_installation_charge_notes,'Fixture service terms');assert.equal(saved.args.p_internal_notes,'Fixture internal planning');
 assert.equal(saved.snapshot.commercialKind,'sale');assert.equal(saved.snapshot.installationRequired,true);assert.equal(saved.snapshot.installationChargeNotes,'Fixture service terms');assert.ok(!Object.hasOwn(saved.snapshot,'internalNotes'));assert.match(await p.locator('[data-document-card] aside.no-print').innerText(),/Fixture internal planning/);
 await p.evaluate(()=>window.print=()=>{window.printed=document.querySelector('.print-document')?.dataset.documentCard});
 await p.locator('[data-print-document]').click();assert.equal(await p.evaluate(()=>window.printed),await p.evaluate(()=>calls[0].args.p_id));
});
acceptance('Sent revision prints saved identities after live customer, contact and product renames',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);await openSaved(p);
 await p.locator('[data-proforma-action="send"]').click();await p.locator('#actionEditor [type="submit"]').click();await p.waitForFunction(()=>!document.querySelector('#actionEditor').open);
 await p.evaluate(async()=>{organizations[0].name='Renamed hospital';organizations[0].location='Mwanza';contacts[0].first_name='Renamed';contacts[0].last_name='Person';products[0].name='Renamed product';rows[0].installation_required=false;rows[0].installation_charge_notes='Changed live service terms';salesRevisionSnapshots.clear();await salesDeliveryWorkspace(true);window.print=()=>{window.printedText=document.querySelector('.print-document')?.innerText}});
 await p.locator('[data-print-document]').click();const printed=await p.evaluate(()=>window.printedText);
 assert.match(printed,/Fixture Hospital · Dar/);assert.match(printed,/Named Contact/);assert.match(printed,/Fixture Product/);assert.match(printed,/Installation required/);assert.match(printed,/Fixture service terms/);assert.doesNotMatch(printed,/Renamed|Mwanza|Changed live service terms|Installation not requested/);
 assert.ok(await p.evaluate(()=>reads.some(read=>read.table==='sales_proforma_revisions'&&read.single&&read.filters.some(([key,value])=>key==='revision'&&value===1))));
});
acceptance('Record-sent action acknowledges manual sending; accepted submission targets accounting',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);await openSaved(p);
 assert.match(await p.locator('[data-proforma-action="send"]').textContent(),/record.*sent|mark.*sent/i);
 await p.locator('[data-proforma-action="send"]').click();assert.match(await p.locator('#actionFields').innerText(),/has already been sent to the named customer contact\. This action records the status; it does not send an email/i);
 await p.locator('#actionEditor [type="submit"]').click();await p.waitForFunction(()=>!document.querySelector('#actionEditor').open);
 assert.equal((await p.locator('[data-proforma-action="accept"]').textContent()).trim(),'Submit to accounting');
 await p.locator('[data-proforma-action="accept"]').click();await p.locator('#actionFields [name="reference"]').fill('Customer LPO 42');
 await p.locator('#actionEditor [type="submit"]').click();await p.waitForFunction(()=>!document.querySelector('#actionEditor').open);
 const call=await p.evaluate(()=>calls.at(-1));assert.equal(call.name,'advance_sales_proforma');assert.equal(call.args.p_action,'accept');assert.equal(call.args.p_reference,'Customer LPO 42');
});
acceptance('Sent proforma returns for revision and saves changes under its original document ID',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);await openSaved(p);
 const original=await p.evaluate(()=>structuredClone(rows[0]));
 await p.locator('[data-proforma-action="send"]').click();await p.locator('#actionEditor [type="submit"]').click();
 await p.waitForFunction(()=>!document.querySelector('#actionEditor').open);
 assert.equal(await p.locator('[data-edit-proforma]').count(),0);
 await p.locator('[data-proforma-action="revise"]').click();await p.locator('#actionFields [name="reference"]').fill('Customer requested revised quantity');
 await p.locator('#actionEditor [type="submit"]').click();await p.waitForFunction(()=>!document.querySelector('#actionEditor').open);
 await p.locator('[data-edit-proforma]').click();assert.equal(await p.locator('[name="description"]').inputValue(),'Fixture description');
 await p.locator('[name="quantity"]').fill('3');await save(p,4);await openSaved(p);
 const result=await p.evaluate(()=>({rows,calls,lines,revisions}));assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].id,original.id);assert.equal(result.rows[0].revision,2);assert.equal(result.rows[0].version,4);
 assert.equal(result.calls[2].args.p_action,'revise');assert.equal(result.calls[2].args.p_reference,'Customer requested revised quantity');
 assert.equal(result.calls[3].args.p_id,original.id);assert.equal(result.calls[3].args.p_expected_version,3);assert.equal(result.calls[3].args.p_lines[0].quantity,3);
 assert.equal(result.revisions.length,2);assert.equal(result.revisions[0].snapshot.lines[0].quantity,1);assert.equal(result.revisions[1].snapshot.lines[0].quantity,3);
 assert.equal(await p.locator('[data-document-card]').count(),1);assert.match(await p.locator('[data-document-card]').innerText(),/Revision 2/);
});
acceptance('Stale save rejection preserves edited values and original expected version',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);await openSaved(p);await p.locator('[data-edit-proforma]').click();
 await p.locator('[name="description"]').fill('Unconfirmed change');await p.evaluate(()=>{window.saveError='Pro forma changed; refresh before saving';window.saveErrorCode='P0001';});await save(p,2);
 assert.equal(await p.locator('[name="description"]').inputValue(),'Unconfirmed change');
 assert.match(await p.locator('#notice').innerText(),/Pro forma changed/);
 assert.equal(await p.locator('#proformaForm').getAttribute('data-version'),'1');
 assert.equal(await p.evaluate(()=>rows[0].revision),1);assert.equal(await p.locator('#proformaForm [type="submit"]').isEnabled(),true);
});
for(const changed of ['actor','view'])acceptance(`Pending save cannot overwrite replacement page after ${changed} changes`,async t=>{
 const p=await fixture(t);await fillEntry(p);await p.evaluate(()=>window.delaySave=true);
 await p.locator('#proformaForm [type="submit"]').click();await p.waitForFunction(()=>typeof releaseSave==='function');
 const loads=await p.evaluate(()=>window.loads);
 await p.evaluate(changed=>{if(changed==='actor')me={user_id:'other',role:'staff'};else view='personal';$('#content').textContent='Replacement page';$('#notice').textContent='Replacement notice';releaseSave()},changed);
 await p.waitForFunction(()=>pending===0);
 assert.equal(await p.locator('#content').innerText(),'Replacement page');assert.equal(await p.locator('#notice').innerText(),'Replacement notice');assert.equal(await p.evaluate(()=>window.loads),loads);
});
acceptance('Print failure clears the temporary print selection',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);await openSaved(p);
 const error=await p.evaluate(()=>{window.print=()=>{throw Error('Fixture print failure')};try{printSalesDocument(rows[0].id)}catch(error){return error.message}});
 assert.equal(error,'Fixture print failure');assert.equal(await p.locator('.print-document').count(),0);
});
acceptance('Accounting opens accepted persisted proforma from the queue with its print action',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);
 const id=await p.evaluate(async()=>{rows[0].status='accepted';rows[0].acceptance_reference='LPO 42';rows[0].accepted_at='2026-09-25T10:00:00Z';rows.push({...rows[0],id:'draft-other',status:'draft',document_number:'PF-DRAFT'});view='accounting';await accountingWorkspace();return rows[0].id});
 await p.getByRole('button',{name:/Submitted pro formas/}).click();
 assert.equal(await p.locator('#proformaAccountingQueue [data-proforma-accounting-open]').count(),1);
 assert.match(await p.locator('#proformaAccountingQueue').innerText(),/PF-FIXTURE/);assert.doesNotMatch(await p.locator('#proformaAccountingQueue').innerText(),/PF-DRAFT/);
 assert.match(await p.locator('#proformaAccountingQueue').innerText(),/LPO 42/);
 await p.locator('[data-proforma-accounting-open]').click();await p.waitForFunction(()=>pending===0&&view==='sales');
 const card=p.locator(`[data-document-card="${id}"]`);assert.equal(await card.count(),1);assert.equal(await card.locator('[data-print-document]').getAttribute('data-print-document'),id);
 assert.match(await card.innerText(),/PF-FIXTURE/);assert.match(await card.innerText(),/LPO 42/);assert.match(await card.locator('.company-form-brand').innerText(),/ANUDHA LIMITED/);
 assert.equal(await p.evaluate(()=>calls.length),1);assert.ok(await p.evaluate(()=>accessChecks>=3));
 assert.ok(await p.evaluate(()=>reads.some(read=>read.table==='sales_proformas'&&read.filters.some(([key,value])=>key==='status'&&value==='accepted'))));
});
acceptance('Denied accounting membership stops all accounting and queue data reads',async t=>{
 const p=await fixture(t);const result=await p.evaluate(async()=>{view='accounting';accountingAllowed=false;const before=loads;let error;try{await accountingWorkspace()}catch(e){error=e.message}return {before,after:loads,error}});
 assert.equal(result.after,result.before);assert.match(result.error,/restricted to approved financial users/);
 assert.equal(await p.locator('#proformaAccountingQueue').count(),0);
});
acceptance('Queue and opened record escape malicious customer names and acceptance references',async t=>{
 const p=await fixture(t);await fillEntry(p);await save(p);
 const malicious='<img id="injected" src=x onerror="window.injected=true"><script>window.injected=true</script>';
 await p.evaluate(async malicious=>{organizations[0].name=malicious;rows[0].status='accepted';rows[0].acceptance_reference=malicious;view='accounting';await accountingWorkspace()},malicious);
 assert.ok((await p.locator('#proformaAccountingQueue').innerText()).includes(malicious));
 assert.equal(await p.locator('#content script, #injected').count(),0);assert.equal(await p.evaluate(()=>window.injected),undefined);
 await p.getByRole('button',{name:/Submitted pro formas/}).click();
 await p.locator('[data-proforma-accounting-open]').click();await p.waitForFunction(()=>pending===0&&view==='sales');
 assert.ok((await p.locator('[data-document-card]').innerText()).includes(malicious));assert.match(await p.locator('[data-document-card] .heading').innerText(),/Fixture Hospital/);assert.ok(!(await p.locator('[data-document-card] .heading').innerText()).includes(malicious));assert.equal(await p.locator('#content script, #injected').count(),0);assert.equal(await p.evaluate(()=>window.injected),undefined);
});
acceptance('Saved revision identities escape malicious names when reloaded for printing',async t=>{
 const p=await fixture(t);const malicious='<img id="snapshot-injected" src=x onerror="window.injected=true">';
 await p.evaluate(value=>{organizations[0].name=value;contacts[0].first_name=value},malicious);await fillEntry(p);await save(p);await openSaved(p);
 await p.evaluate(async()=>{salesRevisionSnapshots.clear();await salesDeliveryWorkspace(true)});
 assert.ok((await p.locator('[data-document-card] .heading').innerText()).includes(malicious));assert.equal(await p.locator('#snapshot-injected').count(),0);assert.equal(await p.evaluate(()=>window.injected),undefined);
});

acceptance('Whole-order view opens the matching delivery and engineering case, and self-assignment uses the signed-in employee',async t=>{
 const p=await fixture(t);
 await p.evaluate(()=>{
  window.employeeName=id=>id==='actor'?'Test Operator':id||'Not recorded';
  window.employeeDirectory=new Map([['actor',{user_id:'actor',active:true,role:'owner',access:['proformas','deliveries','service']}]]);
  me.role='owner';me.access=['proformas','deliveries','service'];window.hasArea=()=>true;
  window.render=()=>salesDeliveryWorkspace();window.focusServiceCase=id=>{window.openedService=id};
 });
 for(const file of ['work-assignments.js','order-workflow.js'])await p.addScriptTag({content:readFileSync(new URL('../'+file,import.meta.url),'utf8')});
 await fillEntry(p);await save(p);await openSaved(p);await p.waitForSelector('[data-work-self]');
 assert.equal(await p.locator('[data-order-workflow]').count(),1);
 await p.locator('[data-work-self]').click();
 assert.equal(await p.locator('#actionEditor [name="assignee"]').inputValue(),'actor');
 assert.notEqual(await p.locator('#actionEditor [name="task"]').inputValue(),'');
 await p.locator('#actionCancel').click();
 await p.evaluate(()=>{
  const pf=salesProformas[0];
  salesDeliveryNotes=[{id:'dn-old',proforma_id:pf.id,delivery_number:'DN-TEST-OLD',organization_id:'branch',contact_id:'contact',status:'delivered',version:4,accounts_reference:'APPROVAL',tax_invoice_reference:'INV-TEST',expected_delivery_date:'2026-10-18',recipient_name:'Test Customer',proof_reference:'TEST signed copy',packer_user_id:'actor'}];
  salesDeliveryLines=[{id:'dl',delivery_note_id:'dn-old',proforma_line_id:salesLines(pf.id)[0].id,product_id:'product',quantity:1,lot_id:'lot'}];
  const original=client.from;
  client.from=table=>{
   if(!['acc_invoices','service_cases'].includes(table))return original(table);
   const q={select(){return this},in(){return this},order(){return this},range(){return this},then(ok,bad){return Promise.resolve({data:table==='acc_invoices'?[{id:'invoice',invoice_number:'INV-TEST',currency:'TZS',total_minor:10000}]:[{id:'engineering-case',case_number:'INS-TEST',status:'awaiting_assignment',assigned_user_id:null}]}).then(ok,bad)}};return q;
  };
  return salesDeliveryWorkspace();
 });
 await p.waitForSelector('[data-order-service-case="engineering-case"]');
 await p.locator('[data-order-service-case="engineering-case"]').click();assert.equal(await p.evaluate(()=>openedService),'engineering-case');
 await p.locator('[data-order-delivery="dn-old"]').click();
 await p.waitForSelector('[data-document-card="dn-old"]');assert.equal(await p.locator('[data-document-card]').count(),1);
 await p.locator('[data-order-proforma]').click();await p.waitForSelector('[data-order-workflow]');
 assert.match(await p.locator('[data-order-invoices]').innerText(),/INV-TEST/);
});
