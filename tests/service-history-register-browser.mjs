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
  const classifications=read('service-workflow.js').match(/const serviceClassifications=\[[^\]]+\];/);
  assert.ok(classifications);await page.addScriptTag({content:classifications[0]});
  await page.evaluate(()=>{
   window.me={user_id:'fixture'};window.view='service';window.serviceSection='ongoing';
   const id='00000000-0000-4000-8000-000000000101';
   const row={source_module:'case',source_id:id,source_number:'CS-000101',source_owner:'Fixture engineer',source_status:'Active',title:'Repairs - Warranty',fault:'<fixture> inspection',account:'Fixture clinic',disposition:'ongoing'};
   const task={...row,source_module:'task',source_number:'TASK-301',source_status:'Inprocess',title:'SF – Inspect latch'};
   const records=[row,{...row,source_number:'CS-102',source_id:'case-102',source_status:'Resolved',title:'Check pressure regulator',disposition:'history'},
    {...row,source_number:'CS-103',source_id:'case-103',source_status:null,title:'Equipment Repairs',disposition:'review'},
    task,{...task,origin:'erp',source_number:'TASK-302',source_id:'task-302',source_status:'done',title:'EF – Review probe order',disposition:'history'},
    ...Array.from({length:46},(_,i)=>({...task,source_number:'TASK-R'+i,source_id:'task-review-'+i,source_status:null,title:'Check assignment '+(i+1),disposition:'review'}))];
   window.calls=[];let handoff=null;
   window.client={rpc:async (rpc,args)=>{
    calls.push([rpc,args]);
    if(rpc==='service_portal_page'){
     const rows=records.filter(r=>r.source_module===args.p_module && (args.p_scope==='reports'?r===row:r.disposition===args.p_scope));
     return {data:{page:0,total:rows.length,rows}};
    }
    if(rpc==='service_portal_detail'){
     const selected=records.find(r=>r.source_module===args.p_module && r.source_id===args.p_id);
     return {data:{...selected,native_fields:{Subject:selected.title,'Task Code':'EF'}}};
    }
    if(rpc==='service_history_targets')return {data:[{target_id:'case-fixture',customer_id:'client-fixture',asset_id:'asset-fixture',number:'JOB-1',summary:'Fixture clinic · Monitor · unit S1'}]};
    if(rpc==='service_history_handoff'){handoff={live_case_id:args.p_target_id,confirmed_at:'2026-01-01'};return {data:args.p_target_id};}
   },from:table=>{const filters={};return {select(){return this;},eq(key,value){filters[key]=value;return this;},
    single(){const selected=records.find(r=>r.source_id===filters.source_id && r.source_module===filters.source_module);
     return {data:{...selected,native_fields:{Subject:selected.title,Fault:selected.fault,'Task Code':selected.source_module==='case'?'old-ticket-code':'SF','Problem Solution':'Replaced the probe and verified output.\nA second line.',Note:'<script>throw new Error()</script>\n'+'long '.repeat(200)}}};},
    maybeSingle(){return {data:table==='service_history_handoffs' && filters.source_module==='case'?handoff:null};}};}};
  });
  await page.addScriptTag({content:read('service-history-register.js')});
  await page.evaluate(()=>serviceHistoryRegister());
  await page.getByRole('heading',{name:'Ongoing tickets'}).waitFor();
  assert.ok(await page.getByRole('button',{name:'New ticket'}).isVisible());
  assert.equal(await page.getByRole('button',{name:'New engineering task'}).count(),0);
  assert.equal(await page.getByLabel('Record type').count(),0);
  await page.getByLabel('Client name').fill('Fixture clinic');await page.getByLabel('Engineer name').fill('Fixture engineer');
  await page.getByLabel('Machine name or model').fill('monitor');await page.getByLabel('Created or updated on').fill('2026-12-15');
  await page.getByText('More filters',{exact:true}).click();await page.getByLabel('Number or keyword').fill('inspection');
  await page.getByLabel('Last three months').check();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const args=await page.evaluate(()=>calls.filter(x=>x[0]==='service_portal_page').at(-1)[1]);
  assert.deepEqual(args,{p_scope:'ongoing',p_search:'inspection',p_module:'case',p_client:'Fixture clinic',p_engineer:'Fixture engineer',p_machine:'monitor',p_date:'2026-12-15',p_recent:true,p_page:0});
  assert.equal(await page.locator('tbody tr td:last-child').innerText(),'CS-000101');
  await page.getByRole('button',{name:'<fixture> inspection'}).click();
  await page.getByRole('heading',{name:'<fixture> inspection'}).waitFor();
  assert.equal(await page.locator('.service-record-heading .service-record-reference').innerText(),'CS-000101');
  assert.equal(await page.locator('h2:focus').count(),1);
  assert.ok(await page.getByRole('heading',{name:'Engineer’s written report'}).isVisible());
  assert.ok((await page.locator('.service-written-text').innerText()).includes('verified output.\nA second line.'));
  await page.getByText('Original record',{exact:true}).click();assert.ok((await page.locator('.original-fields').innerText()).includes('<script>throw new Error()</script>'));
  assert.doesNotMatch(await page.locator('.history-detail').innerText(),/Task Code|old-ticket-code/i);
  assert.equal(await page.locator('.history-fields script').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByLabel('Find an open service ticket').fill('job');
  await page.getByRole('button',{name:'Find',exact:true}).click();
  await page.getByLabel('Matching service ticket').selectOption('0');
  await page.getByRole('button',{name:'Confirm handoff'}).click();
  assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='service_history_handoff').length),0);
  await page.getByRole('checkbox').check();
  await page.getByRole('button',{name:'Confirm handoff'}).click();
  await page.getByRole('button',{name:'Open linked service ticket'}).waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='service_history_handoff').length),1);
  if(process.env.HISTORY_SCREENSHOT_DIR)await page.screenshot({path:process.env.HISTORY_SCREENSHOT_DIR+'/history-'+width+'.png',fullPage:true});
  await page.getByRole('button',{name:'Back to results'}).click();
  assert.equal(await page.locator('button[data-row]:focus').count(),1);
  await page.getByRole('button',{name:'Clear filters'}).click();
  await page.waitForFunction(()=>calls.at(-1)[1].p_date===null && calls.at(-1)[1].p_machine==='');
  for(const [scope,title] of [['reports','Service reports'],['history','Service history']]){
   await page.evaluate(s=>{window.serviceSection=s;return serviceHistoryRegister();},scope);
   await page.getByRole('heading',{name:title}).waitFor();
   assert.deepEqual(await page.evaluate(()=>[calls.at(-1)[1].p_scope,calls.at(-1)[1].p_module]),[scope,'case']);
   assert.equal(await page.getByRole('button',{name:/^(SF|EF)/}).count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  }
  await page.getByRole('button',{name:'Check pressure regulator'}).waitFor();
  await page.getByText('More filters',{exact:true}).click();
  await page.getByLabel('Tickets needing status review').check();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByText('CS-103',{exact:true}).waitFor();
  assert.equal(await page.locator('button[data-row]').innerText(),'<fixture> inspection');
  await page.evaluate(()=>{window.serviceSection='tasks';return serviceHistoryRegister();});
  await page.getByRole('heading',{name:'Engineering tasks'}).waitFor();
  assert.ok(await page.getByRole('button',{name:'New engineering task'}).isVisible());
  assert.equal(await page.getByRole('button',{name:'New ticket'}).count(),0);
  await page.getByRole('button',{name:'SF – Inspect latch'}).click();
  await page.getByRole('heading',{name:'SF – Inspect latch'}).waitFor();
  await page.getByLabel('Find an open team task').waitFor();
  await page.getByRole('button',{name:'Back to results'}).click();
  await page.getByLabel('Task status').selectOption('history');
  await page.getByRole('button',{name:'EF – Review probe order'}).click();
  await page.getByRole('heading',{name:'EF – Review probe order'}).waitFor();
  assert.equal(await page.locator('dt').filter({hasText:'Task Code'}).locator('+ dd').innerText(),'EF');
  await page.getByRole('button',{name:'Open workflow record'}).waitFor();
  await page.getByRole('button',{name:'Back to results'}).click();
  if(process.env.HISTORY_SCREENSHOT_DIR)await page.screenshot({path:process.env.HISTORY_SCREENSHOT_DIR+'/tasks-'+width+'.png',fullPage:true});
  await page.getByLabel('Task status').selectOption('review');
  await page.getByRole('button',{name:'Check assignment 46'}).waitFor();
  assert.equal(await page.locator('button[data-row]').count(),46);
  assert.deepEqual(await page.evaluate(()=>[calls.at(-1)[1].p_scope,calls.at(-1)[1].p_module]),['review','task']);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.evaluate(()=>{location.hash='/go/service/review';return serviceHistoryRegister();});
  assert.equal(await page.getByLabel('Task status').inputValue(),'review');
  await page.close();
 }
 console.log('Service history desktop and mobile checks passed.');
}finally {await browser.close();}
