import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const pageHtml=read('index.src.html').toString();
const assets=new Set([...pageHtml.matchAll(/(?:src|href)="([^"#?]+)/g)].map(match=>match[1]));
try{
 for(const training of [true,false]){
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),file=url.pathname.slice(1);
  if(url.origin!=='http://localhost')return route.abort();
  if(!file)return route.fulfill({contentType:'text/html',body:training?pageHtml:pageHtml.replace('<script src="training.js"></script>','').replace(/<aside class="training-notice">.*?<\/aside>/,'')});
  if(file==='config.js')return route.fulfill({contentType:'application/javascript',body:'window.ERP_CONFIG={};'});
  if(!assets.has(file))return route.abort();
  const type=file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'application/octet-stream';
  return route.fulfill({contentType:type,body:read(file)});
 });
 await page.goto('http://localhost');
 await page.evaluate(async()=>{
  me={user_id:'fixture-user',role:'staff',access:['leads']};view='leads';leadSection='calls';
  const employee={user_id:me.user_id,display_name:'Fixture Employee',active:true};
  employeeDirectory=new Map([[me.user_id,employee]]);
  organizations=[{id:'org',name:'Fixture Client',location:'North branch'}];orgIndex=new Map([['org',organizations[0]]]);
  contacts=[{id:'person',organization_id:'org',first_name:'Fixture',last_name:'Person',country_code:'+255',phone:'712345678',status:'kept'}];listsLoaded=true;
  window.callsWritten=[];window.callsSaved=[];window.querySteps=[];window.failNextWrite=false;
  client={
   from(table){if(table!=='staff_calls')throw Error('Unexpected data read');const query={};
    for(const method of ['select','eq','in','is','not','ilike','order'])query[method]=(...args)=>{querySteps.push([method,...args]);return query;};
    query.range=async()=>({data:callsSaved,count:callsSaved.length,error:null});return query;
   },
   async rpc(method,args){callsWritten.push({method,args});
    if(method==='save_staff_call'){
     if(failNextWrite){failNextWrite=false;throw Error('Fixture connection lost');}
     const fields=args.p_fields;
     callsSaved=[{...fields,id:args.p_id,recorded_by:me.user_id,handled_by:fields.outcome==='missed'?null:me.user_id,version:1,
      organizations:fields.organization_id?organizations[0]:null,contacts:fields.contact_id?contacts[0]:null},...callsSaved.filter(row=>row.id!==args.p_id)];
     return {data:args.p_id,error:null};
    }
    if(method==='convert_staff_call_to_lead'){
     Object.assign(callsSaved.find(row=>row.id===args.p_call_id),{lead_id:'fixture-lead',converted_by:me.user_id,converted_at:new Date().toISOString()});
     return {data:'fixture-lead',error:null};
    }
    throw Error('Unexpected data write');
   }
  };
  await renderStaffCalls();
 });
 const dialog=page.locator('#actionEditor'),form=dialog.locator('form'),results=page.locator('[data-call-results]');
 await page.evaluate(()=>openStaffCallForContact(contacts[0]));
 if(training){
  assert.equal(await form.locator('[data-call-dial-only]').count(),0);
  assert.match(await form.locator('[data-call-dial-help]').innerText(),/Training mode disables dialing/);
  await form.locator('[name=remote]').fill('+255712345679');
  assert.equal(await form.locator('a[href^="tel:"]').count(),0);
  assert.equal(await page.evaluate(()=>callsWritten.length),0);
  await form.locator('[name=workLine]').fill('Training');
  await form.getByRole('button',{name:'Save work call attempt'}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>callsWritten.length),1);
  assert.equal(await page.locator('[data-call-notice] a').count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  continue;
 }
 assert.equal(await form.getByRole('link',{name:'Dial only'}).getAttribute('href'),'tel:+255712345678');
 const remoteNumber=form.locator('[name=remote]'),dialOnly=form.locator('[data-call-dial-only]');
 await remoteNumber.fill('x');
 assert.equal(await dialOnly.getAttribute('href'),null);
 assert.equal(await dialOnly.getAttribute('aria-disabled'),'true');
 assert.equal(await remoteNumber.evaluate(element=>element.validity.valid),false);
 await remoteNumber.fill('+255712345678');
 // Intercept the operating-system handoff, preserving the anchor's click path without placing a call.
 await page.evaluate(()=>document.addEventListener('click',event=>{if(event.target.closest('a[href^="tel:"]'))event.preventDefault();},true));
 await form.getByRole('link',{name:'Dial only'}).click();
 assert.equal(await page.evaluate(()=>callsWritten.length),0);
 assert.equal(await form.locator('[name=outcome]').inputValue(),'attempted');
 await form.locator('[name=workLine]').fill('Work SIM 1');
 await page.evaluate(()=>{failNextWrite=true;});
 await form.getByRole('button',{name:'Save work call attempt'}).click();
 await form.getByText('The save could not be confirmed.',{exact:false}).first().waitFor();
 await form.getByRole('button',{name:'Save work call attempt'}).click();
 await dialog.waitFor({state:'hidden'});
 let sent=await page.evaluate(()=>callsWritten);
 assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);
 assert.deepEqual([sent[1].args.p_fields.direction,sent[1].args.p_fields.outcome,sent[1].args.p_fields.organization_id,sent[1].args.p_fields.contact_id],['outbound','attempted','org','person']);
 assert.equal(await results.locator('[data-call-action="convert"]').count(),0);
 await page.getByRole('button',{name:'Log incoming'}).click();
 await form.locator('[name=remote]').fill('0712 345 678');await form.locator('[name=workLine]').fill('Front desk');
 await form.getByRole('button',{name:/Use matching contact/}).click();
 assert.equal(await form.locator('[name=contact]').inputValue(),'person');
 assert.match(await form.locator('.staff-call-extra > summary').innerText(),/Fixture Person/);
 await form.locator('[name=outcome]').selectOption('missed');
 await form.getByRole('button',{name:'Save work call'}).click();await dialog.waitFor({state:'hidden'});
 const missedRow=results.locator('[data-call-id]').first();
 assert.equal(await missedRow.getByRole('button',{name:'Log callback'}).isVisible(),false);
 await missedRow.locator(':scope > summary').focus();await page.keyboard.press('Enter');
 await results.getByRole('button',{name:'Log callback'}).click();
 assert.equal(await form.locator('[name=remote]').inputValue(),'0712 345 678');assert.equal(await form.locator('[name=workLine]').inputValue(),'Front desk');
 await form.locator('[name=outcome]').selectOption('answered');await form.getByRole('button',{name:'Save work call'}).click();await dialog.waitFor({state:'hidden'});
 sent=await page.evaluate(()=>callsWritten);
 assert.equal(sent[3].args.p_fields.callback_to_id,sent[2].args.p_id);
 const callbackRow=results.locator('[data-call-id]').first();
 await callbackRow.locator(':scope > summary').focus();await page.keyboard.press('Space');
 await results.getByRole('button',{name:'Create lead'}).click();await form.locator('[name=subject]').fill('Fixture product inquiry');
 await form.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});
 assert.match(await results.innerText(),/Converted by Fixture Employee/);assert.equal(await results.getByRole('button',{name:'Open lead'}).count(),1);
 const filterSummary=page.locator('[data-call-filter-panel] > summary'),phoneFilter=page.locator('[data-call-filters] [name=phone]');
 assert.equal(await phoneFilter.isVisible(),false);
 await filterSummary.focus();await page.keyboard.press('Enter');await phoneFilter.fill('0712345678');
 await page.getByRole('button',{name:'Apply filters'}).click();
 assert.deepEqual(await page.evaluate(()=>querySteps.find(step=>step[0]==='in')),['in','remote_digits',['0712345678','255712345678','00255712345678']]);
 assert.equal(await phoneFilter.isVisible(),false);assert.equal(await filterSummary.evaluate(element=>element===document.activeElement),true);
 await page.keyboard.press('Enter');await page.getByRole('button',{name:'Clear filters'}).click();
 assert.equal(await phoneFilter.inputValue(),'');assert.equal(await filterSummary.evaluate(element=>element===document.activeElement),true);
 await page.evaluate(()=>document.documentElement.style.fontSize='200%');
 assert.equal(await filterSummary.evaluate(element=>element.scrollWidth<=element.clientWidth+1),true);
 await page.evaluate(()=>contacts.push({...contacts[0],id:'other-person'}));
 await page.getByRole('button',{name:'Log incoming'}).click();await form.locator('[name=remote]').fill('0712345678');await form.locator('[name=workLine]').click();
 assert.match(await form.locator('[data-call-match]').innerText(),/Several contacts/);assert.equal(await form.locator('[name=organization]').inputValue(),'');
 assert.equal(await page.evaluate(()=>staffCallDialHref('tel:+255712345678')), '');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.equal(await form.evaluate(element=>element.scrollWidth<=element.clientWidth+1),true);
 await page.evaluate(()=>clear());
 assert.deepEqual(await page.evaluate(()=>({
  dialogOpen:actionDialog.open,fields:actionFields.childElementCount,snapshot:actionInitialValues,
  actor:actionFormActor,handler:actionSubmit,screen:staffCallScreen,register:document.querySelector('#staffCalls')?.textContent||''
 })),{dialogOpen:false,fields:0,snapshot:'',actor:null,handler:null,screen:null,register:''});
 assert.deepEqual(errors,[]);
 }
}finally{await browser.close();}
