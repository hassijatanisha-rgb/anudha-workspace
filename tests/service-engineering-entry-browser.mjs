// Both forms use real dialogs, validation, searchable pickers and synthetic directory/ERP responses.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
try{
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:920},hasTouch:width===390});page.setDefaultTimeout(3500);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.request().url()==='https://fixture.test/'?route.fulfill({contentType:'text/html',body:'<main><section id="content"><div>Engineering</div></section></main>'}):route.abort());
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('app.bundle.css')});
  await page.evaluate(()=>{
   window.$=s=>document.querySelector(s);window.me={user_id:'engineer'};window.view='service';window.busy=false;
   window.esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');window.run=async fn=>fn();
   window.inventoryOption=(id,label,selected)=>`<option value="${esc(id)}" ${selected?'selected':''}>${esc(label)}</option>`;
   window.products=[{id:'instrument',name:'Fixture Analyzer',sku:'FIX-1'}];
   window.organizations=[{id:'clinic',name:'Fixture Clinic',location:'Dar'}];window.orgIndex=new Map(organizations.map(row=>[row.id,row]));
   window.contacts=[{id:'contact',organization_id:'clinic',first_name:'Name',last_name:'Person'}];window.salesContactName=()=> 'Name Person';
   window.listsLoaded=true;window.calls=[];window.receipts=[];
   window.client={rpc:async(name,args)=>{
    if(name==='service_engineering_roster')return {data:[{id:'engineer',label:'Fixture Engineer'},{id:'teammate',label:'Other Engineer'}]};
    if(name==='service_engineering_case_choices')return {data:[{id:'related-case',label:'SRV-022 · Clinic'}]};
    calls.push(args);return {data:{origin:'erp',source_module:args.p_module,source_id:args.p_id,source_number:'FIX-025'}};
   }};
  });
  for(const f of ['business-date.js','client-rules.js','service-workflow.js','ui-motion.js','ui-dialogs.js','action-feedback.js','smart-lookup.js','action-forms.js','team-tasks.js','service-engineering-entry.js'])await page.addScriptTag({content:read(f)});
  const open=module=>page.evaluate(async module=>{await openServiceEngineeringEntry(module,row=>receipts.push(row));},module);
  async function pick(field,text){
   const box=page.locator(`dialog .lookup:has(select[name="${field}"])`);
   await box.locator('input').fill(text);await box.getByRole('option').filter({hasText:text}).first().click();
  }
  await open('case');const modal=page.locator('dialog[open]');
  if(process.env.ENGINEERING_ENTRY_SHOTS)await page.screenshot({path:join(process.env.ENGINEERING_ENTRY_SHOTS,`engineering-case-${width}.png`),animations:'disabled'});await modal.getByRole('button',{name:'Save ticket'}).click();
  assert.equal(await page.evaluate(()=>calls.length),0);
  assert.equal(await modal.locator('[name="Accessories"]').getAttribute('aria-invalid'),'true',errors.join('; '));
  await modal.locator('[name="Fault"]').fill('Display flickers');await pick('organization','Fixture Clinic');await pick('product','Fixture Analyzer');
  await modal.locator('[name="contact"]').selectOption('contact');await modal.locator('[name="Project"]').selectOption('Abott Fund');
  await modal.locator('[name="Subject"]').selectOption('Installation');assert.equal(await modal.locator('[name="Task Code"]').count(),0);await modal.locator('[name="Accessories"]').fill('Power cord');
  assert.equal(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1),true,'Case dialog fits the viewport');
  await modal.getByRole('button',{name:'Save ticket'}).click();await page.waitForFunction(()=>receipts.length===1);
  await page.waitForSelector('dialog[open]',{state:'hidden'});const c=await page.evaluate(()=>calls[0]);
  assert.equal(c.p_organization,'clinic');assert.equal(c.p_product,'instrument');assert.equal(c.p_contact,'contact');assert.equal(c.p_fields.Accessories,'Power cord');assert.equal(Object.hasOwn(c.p_fields,'Task Code'),false);
  await open('task');
  if(process.env.ENGINEERING_ENTRY_SHOTS)await page.screenshot({path:join(process.env.ENGINEERING_ENTRY_SHOTS,`engineering-task-${width}.png`),animations:'disabled'});
  const code=modal.locator('select[name="Task Code"]'),codePicker=modal.locator('.lookup:has(select[name="Task Code"])');
  assert.equal(await code.getAttribute('required'),null);
  const input=codePicker.getByRole('combobox',{name:'Task code (optional)'});
  if(width===390)await input.tap();else await input.click();
  for(const value of ['SF','EF'])assert.equal(await codePicker.getByRole('option',{name:value,exact:true}).isVisible(),true);
  const ef=codePicker.getByRole('option',{name:'EF',exact:true});if(width===390)await ef.tap();else await ef.click();
  assert.equal(await code.inputValue(),'EF');
  await modal.locator('[name="Subject"]').fill('Confirm delivery');await modal.locator('[name="Due Date"]').fill('2027-01-10T09:00');
  await modal.locator('[name="Description"]').fill('Speak with the site');await modal.locator('[name="relationType"]').selectOption('Ticket');
  await modal.locator('[name="caseQuery"]').fill('022');await modal.locator('[name="relatedCase"]').selectOption('related-case');
  await modal.locator('[name="team"]').selectOption(['engineer','teammate']);await modal.locator('[name="Email"]').fill('one@example.test');
  await modal.getByRole('button',{name:'Add email'}).click();await modal.locator('[name="Email"]').last().fill('two@example.test');
  assert.equal(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1),true,'Task dialog fits the viewport');
  await modal.getByRole('button',{name:'Save task'}).click();await page.waitForFunction(()=>receipts.length===2);
  const t=await page.evaluate(()=>calls[1]);assert.equal(t.p_fields['Task Code'],'EF');assert.equal(t.p_relation_id,'related-case');assert.deepEqual(t.p_team,['engineer','teammate']);assert.deepEqual(t.p_fields.Email,['one@example.test','two@example.test']);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Case and task forms passed in Chrome at 390px and 1280px.');
}finally{await browser.close();}
