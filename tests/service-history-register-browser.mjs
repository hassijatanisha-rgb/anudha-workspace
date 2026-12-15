// Local UI fixture only. It has no ERP connection or source records.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const read = name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
try {
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:850}});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main id="content"></main>');
  await page.addStyleTag({content:read('app.bundle.css')});
  const shared=read('app.js').split('\n').find(line=>line.startsWith('const $=') && line.includes('esc='));
  assert.ok(shared);await page.addScriptTag({content:shared});
  await page.evaluate(()=>{
   window.me={user_id:'fixture'};window.view='service';window.serviceSection='ongoing';
   const id='00000000-0000-4000-8000-000000000101';
   const row={source_module:'case',source_id:id,source_number:'CS-000101',source_owner:'Fixture engineer',source_status:'Active',title:'<fixture> inspection',account:'Fixture clinic'};
   window.calls=[];let handoff=null;
   window.client={rpc:async (rpc,args)=>{
    calls.push([rpc,args]);
    if(rpc==='service_portal_page')return {data:{page:0,total:1,rows:[row]}};
    if(rpc==='service_history_targets')return {data:[{target_id:'case-fixture',customer_id:'client-fixture',asset_id:'asset-fixture',number:'JOB-1',summary:'Fixture clinic · Monitor · unit S1'}]};
    if(rpc==='service_history_handoff'){handoff={live_case_id:args.p_target_id,confirmed_at:'2026-01-01'};return {data:args.p_target_id};}
   },from:table=>{const query={select(){return this;},eq(){return this;},single(){return {data:{...row,native_fields:{'Case Number':row.source_number,Fault:row.title,'Problem Solution':'Replaced the probe and verified output.\nA second line.',Note:'<script>throw new Error()</script>\n'+'long '.repeat(200)}}};},maybeSingle(){return {data:table==='service_history_handoffs'?handoff:null};}};return query;}};
  });
  await page.addScriptTag({content:read('service-history-register.js')});
  await page.evaluate(()=>serviceHistoryRegister());
  await page.getByRole('heading',{name:'Ongoing cases'}).waitFor();
  await page.getByLabel('Client name').fill('Fixture clinic');await page.getByLabel('Engineer name').fill('Fixture engineer');
  await page.getByLabel('Machine name or model').fill('monitor');await page.getByLabel('Created or updated on').fill('2026-12-15');
  await page.getByText('More filters',{exact:true}).click();await page.getByLabel('Number or keyword').fill('inspection');
  await page.getByLabel('Last three months').check();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const args=await page.evaluate(()=>calls.filter(x=>x[0]==='service_portal_page').at(-1)[1]);
  assert.deepEqual(args,{p_scope:'ongoing',p_search:'inspection',p_module:'all',p_client:'Fixture clinic',p_engineer:'Fixture engineer',p_machine:'monitor',p_date:'2026-12-15',p_recent:true,p_page:0});
  await page.getByRole('button',{name:'CS-000101'}).click();
  await page.getByRole('heading',{name:'CS-000101'}).waitFor();
  assert.equal(await page.locator('h2:focus').count(),1);
  assert.ok(await page.getByRole('heading',{name:'Engineer’s written report'}).isVisible());
  assert.ok((await page.locator('.service-written-text').innerText()).includes('verified output.\nA second line.'));
  await page.getByText('Original record',{exact:true}).click();assert.ok((await page.locator('.original-fields').innerText()).includes('<script>throw new Error()</script>'));
  assert.equal(await page.locator('.history-fields script').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByLabel('Find an open service case').fill('job');
  await page.getByRole('button',{name:'Find',exact:true}).click();
  await page.getByLabel('Matching service case').selectOption('0');
  await page.getByRole('button',{name:'Confirm handoff'}).click();
  assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='service_history_handoff').length),0);
  await page.getByRole('checkbox').check();
  await page.getByRole('button',{name:'Confirm handoff'}).click();
  await page.getByRole('button',{name:'Open linked service case'}).waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='service_history_handoff').length),1);
  if(process.env.HISTORY_SCREENSHOT_DIR)await page.screenshot({path:process.env.HISTORY_SCREENSHOT_DIR+'/history-'+width+'.png',fullPage:true});
  await page.getByRole('button',{name:'Back to results'}).click();
  assert.equal(await page.locator('button[data-row]:focus').count(),1);
  await page.getByRole('button',{name:'Clear filters'}).click();
  await page.waitForFunction(()=>calls.at(-1)[1].p_date===null && calls.at(-1)[1].p_machine==='');
  for(const [scope,title] of [['reports','Service reports'],['history','Service history'],['review','Status review']]){
   await page.evaluate(s=>{window.serviceSection=s;return serviceHistoryRegister();},scope);
   await page.getByRole('heading',{name:title}).waitFor();assert.equal(await page.evaluate(()=>calls.at(-1)[1].p_scope),scope);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  }
  await page.close();
 }
 console.log('Service history desktop and mobile checks passed.');
}finally {await browser.close();}
