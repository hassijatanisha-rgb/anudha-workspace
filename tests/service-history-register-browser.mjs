// Local UI fixture only. It has no ERP connection or source records.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const read = name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
try {
 for(const width of [390,1280]){
  const touch=width===390;
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:touch});
  await page.route('**/*',route=>route.request().url()==='https://fixture.test/'?route.fulfill({contentType:'text/html',body:'<main id="content"></main>'}):route.abort());
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('app.bundle.css')});
  await page.addStyleTag({content:read('service-history-register.css')});
  await page.addStyleTag({content:read('task-preview.css')});
  const shared=read('app.js').split('\n').find(line=>line.startsWith('const $=') && line.includes('esc='));
  assert.ok(shared);await page.addScriptTag({content:shared});
  const classifications=read('service-workflow.js').match(/const serviceClassifications=\[[^\]]+\];/);
  assert.ok(classifications);await page.addScriptTag({content:classifications[0]});
  await page.evaluate(()=>{
   window.me={user_id:'fixture'};window.hasArea=()=>true;window.employeeName=()=> 'Fixture employee';window.teamTaskTime=date=>date;
   window.view='service';window.serviceSection='ongoing';
   const id='00000000-0000-4000-8000-000000000101';
   const row={source_module:'case',source_id:id,source_number:'CS-000101',source_owner:'Fixture engineer',source_status:'Active',title:'Repairs - Warranty',fault:'<fixture> inspection',account:'Fixture clinic',disposition:'ongoing'};
   const task={...row,source_module:'task',source_number:'TASK-301',source_status:'Inprocess',title:'SF – Inspect latch'};
   const records=[row,{...row,source_number:'CS-102',source_id:'case-102',source_status:'Resolved',title:'Check pressure regulator',disposition:'history'},
    {...row,source_number:'CS-103',source_id:'case-103',source_status:null,title:'Equipment Repairs',disposition:'review'},
    {...task,department:'unassigned',source_owner:null},
    {...task,origin:'erp',source_number:'TASK-302',source_id:'task-302',source_status:'done',title:'EF – Review probe order',department:'service',is_engineering:true,disposition:'history'},
    {...task,origin:'crm',source_number:'TASK-303',source_id:'00000000-0000-4000-8000-000000000303',source_status:'Completed',title:'SF – Completed source inspection',department:'service',disposition:'history'},
    {...task,origin:'erp',source_number:'TK-304',source_id:'task-304',source_status:'done',title:'Close the sales report',department:'sales',is_engineering:false,disposition:'history'},
    ...Array.from({length:46},(_,i)=>({...task,source_number:'TASK-R'+i,source_id:'task-review-'+i,source_status:null,title:i===0?'TASK-R0':'Check assignment '+(i+1),fault:'',disposition:'review'}))];
   window.calls=[];let handoff=null;
   window.client={rpc:async (rpc,args)=>{
    calls.push([rpc,args]);
    if(rpc==='completed_task_page'){
     const rows=records.filter(r=>r.source_module==='task'&&r.disposition==='history'&&(args.p_department==='all'||r.department===args.p_department));
     return {data:{page:0,total:rows.length,rows}};
    }
    if(rpc==='service_portal_page'){
     const rows=records.filter(r=>r.source_module===args.p_module && (args.p_scope==='reports'?r===row:r.disposition===args.p_scope||args.p_module==='task'&&args.p_scope==='review'&&r.disposition==='ongoing'));
     return {data:{page:0,total:rows.length,rows}};
    }
    if(rpc==='service_portal_detail'){
     const selected=records.find(r=>r.source_module===args.p_module && r.source_id===args.p_id);
     return {data:{...selected,native_fields:{Subject:selected.title,'Task Code':'EF','Recent task updates':[{Note:'Fixture update from engineer'}],'Due Date':'2026-12-19'}}};
    }
    if(rpc==='service_history_targets')return {data:[{target_id:'case-fixture',customer_id:'client-fixture',asset_id:'asset-fixture',number:'JOB-1',summary:'Fixture clinic · Monitor · unit S1'}]};
    if(rpc==='service_history_handoff'){handoff={live_case_id:args.p_target_id,confirmed_at:'2026-01-01'};return {data:args.p_target_id};}
   },from:table=>{const filters={};return {select(){return this;},eq(key,value){filters[key]=value;return this;},
    order(){return this;},limit(){return Promise.resolve({data:[{id:'e',created_at:'2025-11-01',note:'Sales progress fixture'}]});},
    async single(){const selected=records.find(r=>r.source_id===filters.source_id && r.source_module===filters.source_module);
     calls.push(['readRecord',{...filters}]);
     if(window.holdSource===selected.source_id)await new Promise(resolve=>{window.releaseSource=resolve;});
     const followup=selected.disposition==='review'?{}:selected.source_module==='task'?{'Comments / History':'Follow up on the <fixture> latch',Description:'Inspect the replacement fitting.'}:{Comment:'Check again after <fixture> calibration.'};
     return {data:{...selected,native_fields:{Subject:selected.title,Fault:selected.fault,'Task Code':selected.source_module==='case'?'old-ticket-code':'SF','Problem Solution':'Replaced the probe and verified output.\nA second line.',...followup,Note:'<script>throw new Error()</script>\n'+'long '.repeat(200)}}};},
    maybeSingle(){if(table==='team_tasks'&&filters.id==='task-304'&&filters.status==='done')return {data:{task_number:'TK-304',task_code:'SF',title:'Close the sales report',details:'Archived sales details',status:'done',close_note:'Posted successfully.',due_at:'2025-11-01',closed_at:'2025-11-01'}};
     return {data:table==='service_history_handoffs' && filters.source_module==='case'?handoff:null};}};}};
  });
  await page.addScriptTag({content:read('staff-access.js').split('\n').filter(l=>l.startsWith('const departmentLabels')||l.startsWith('function departmentLabel(')).join('\n')});
  await page.addScriptTag({content:read('status-ui.js')});
  await page.addScriptTag({content:read('task-preview.js')});
  await page.addScriptTag({content:read('service-history-register.js')});
  const preview=page.locator('[data-task-preview-panel]');
  const previewSubject=()=>page.locator('.service-record-subject').first();
  const openPreview=async(subject=previewSubject())=>{
   if(touch){await subject.evaluate(node=>{if(document.activeElement===node)node.blur();});await subject.focus();}
   else{await page.mouse.move(0,0);await subject.hover();}
  };
  await page.evaluate(()=>serviceHistoryRegister());
  await page.getByRole('heading',{name:'Ongoing tickets'}).waitFor();
  assert.ok(await page.getByRole('button',{name:'New ticket'}).isVisible());
  assert.equal(await page.getByRole('button',{name:'New engineering task'}).count(),0);
  assert.equal(await page.getByLabel('Record type').count(),0);
  assert.equal(await page.getByRole('button',{name:/^Preview /}).count(),0);
  await openPreview();
  await preview.getByText('Check again after <fixture> calibration.').waitFor();
  assert.match(await preview.innerText(),/Replaced the probe/);
  assert.equal(await preview.locator('fixture,script').count(),0);
  assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='readRecord').length),1);
  if(process.env.HISTORY_SCREENSHOT_DIR)await page.screenshot({path:process.env.HISTORY_SCREENSHOT_DIR+'/preview-'+width+'.png'});
  await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
  await page.getByLabel('Client name').fill('Fixture clinic');await page.getByLabel('Engineer name').fill('Fixture engineer');
  await page.getByLabel('Machine name or model').fill('monitor');await page.getByLabel('Created or updated on').fill('2026-12-15');
  await page.getByText('More filters',{exact:true}).click();await page.getByLabel('Number or keyword').fill('inspection');
  await page.getByLabel('Last three months').check();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const args=await page.evaluate(()=>calls.filter(x=>x[0]==='service_portal_page').at(-1)[1]);
  assert.deepEqual(args,{p_scope:'ongoing',p_search:'inspection',p_module:'case',p_client:'Fixture clinic',p_engineer:'Fixture engineer',p_machine:'monitor',p_date:'2026-12-15',p_recent:true,p_page:0});
  assert.equal(await page.locator('tbody tr td:last-child').innerText(),'CS-000101');
  await page.getByRole('button',{name:'<fixture> inspection',exact:true}).click();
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
  await page.getByRole('button',{name:'Check pressure regulator',exact:true}).waitFor();
  await page.getByText('More filters',{exact:true}).click();
  await page.getByLabel('Tickets needing status review').check();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByText('CS-103',{exact:true}).waitFor();
  assert.equal(await page.locator('button[data-row]').innerText(),'<fixture> inspection');
  await page.evaluate(()=>{window.serviceSection='review';return serviceHistoryRegister();});
  await page.getByRole('heading',{name:'Tasks needing review'}).waitFor();
  await page.getByRole('button',{name:'Check assignment 46',exact:true}).waitFor();
  assert.equal(await page.locator('button[data-row]').count(),47);
  await page.getByText('Assignment needs review',{exact:true}).waitFor();
  const reviewSubject=page.getByRole('button',{name:'SF – Inspect latch',exact:true});
  await reviewSubject.focus();
  await preview.getByText('Follow up on the <fixture> latch').waitFor();
  await page.keyboard.press('Escape');
  await reviewSubject.click();await page.getByLabel('Find an open team task').waitFor();
  await page.getByText('Original record',{exact:true}).click();
  assert.equal(await page.getByRole('link',{name:'Open Sangam task'}).getAttribute('href'),'https://anudha.sangamcrm.com/tasks/00000000-0000-4000-8000-000000000101');
  await page.getByRole('button',{name:'Back to results'}).click();
  await page.evaluate(async()=>{
   const id='00000000-0000-4000-8000-000000000101';
   const base=window.client.from;
   window.client.from=function(table){const query=base(table);const read=query.single;query.single=async()=>{const response=await read();response.data.source_status='  iNprOcEss  ';return response;};return query;};
   try{await serviceHistoryRegister({section:'review',record:{source_module:'task',origin:'crm',source_id:id},onContinue:()=>{window.continued=true;}});}
   finally{window.client.from=base;}
  });
  await page.getByRole('button',{name:'Continue task'}).click();assert.ok(await page.evaluate(()=>window.continued));
  await page.evaluate(()=>serviceHistoryRegister());
  if(!touch){
   const count=await page.evaluate(()=>{
    const before=calls.filter(x=>x[0]==='readRecord').length;
    for(const button of document.querySelectorAll('[data-row]')){
     button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
     button.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));
    }
    return before;
   });
   await page.getByRole('button',{name:'Check assignment 46',exact:true}).hover();
   await preview.getByText('No comments or task details recorded.').waitFor();
   assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='readRecord').length),count+1);
  }
  await page.evaluate(()=>{
   location.hash='/go/personal/completed';view='personal';window.personalSection='completed';
   document.querySelector('#content').innerHTML='<h1>My tasks</h1><section id="archive"></section>';
   return serviceHistoryRegister({container:document.querySelector('#archive'),section:'completed',isCurrent:()=>view==='personal' && personalSection==='completed'});
  });
  await page.getByRole('heading',{name:'Completed tasks',level:2}).waitFor();
  const selectDepartment=async(key,label)=>{
   const before=await page.evaluate(()=>calls.filter(x=>x[0]==='completed_task_page').length);
   if(touch)await page.getByRole('combobox',{name:'Department'}).selectOption(key);
   else await page.getByRole('button',{name:label,exact:true}).click();
   await page.waitForFunction(key=>calls.filter(x=>x[0]==='completed_task_page').at(-1)[1].p_department===key,key);
   assert.equal(await page.locator('select[name=department]').inputValue(),key);
   assert.equal(await page.locator('button[data-department][aria-pressed=true]').getAttribute('data-department'),key);
   assert.equal(await page.evaluate(()=>calls.filter(x=>x[0]==='completed_task_page').length),before+1);
  };
  assert.equal(await page.locator('select[name=department]').inputValue(),'all');
  assert.equal(await page.locator('[data-row]').count(),3);
  await selectDepartment('service','Service');
  await page.waitForFunction(()=>document.querySelectorAll('[data-row]').length===2);
  assert.deepEqual(await page.evaluate(()=>calls.filter(x=>x[0]==='completed_task_page').at(-1)[1]),{p_department:'service',p_page:0});
  await openPreview();
  await preview.getByText('Fixture update from engineer').waitFor();
  await preview.getByText('2026-12-19').waitFor();
  await page.getByRole('button',{name:'EF – Review probe order',exact:true}).click();
  await page.getByRole('heading',{name:'EF – Review probe order'}).waitFor();
  assert.equal(await page.locator('dt').filter({hasText:'Task Code'}).locator('+ dd').innerText(),'EF');
  await page.getByRole('button',{name:'Back to results'}).click();
  await page.getByRole('button',{name:'SF – Completed source inspection',exact:true}).click();
  await page.getByRole('heading',{name:'SF – Completed source inspection'}).waitFor();
  await page.getByText('Original record',{exact:true}).click();
  assert.match(await page.getByRole('link',{name:'Open Sangam task'}).getAttribute('href'),/303$/);
  await page.getByRole('button',{name:'Back to results'}).click();
  assert.equal(await page.locator('select[name=department]').inputValue(),'service');
  if(process.env.HISTORY_SCREENSHOT_DIR)await page.screenshot({path:process.env.HISTORY_SCREENSHOT_DIR+'/tasks-'+width+'.png',fullPage:true});
  await page.evaluate(()=>{window.holdSource='00000000-0000-4000-8000-000000000303';});
  await openPreview(page.locator('.service-record-subject').last());await page.waitForFunction(()=>typeof window.releaseSource==='function');
  await selectDepartment('sales','Sales');
  await page.getByRole('button',{name:'Close the sales report',exact:true}).waitFor();
  await page.evaluate(()=>{window.releaseSource();window.holdSource=null;});
  assert.equal(await preview.getByText('Follow up on the <fixture> latch').count(),0);
  await page.getByRole('button',{name:'Close the sales report',exact:true}).click();
  await page.getByText('Archived sales details',{exact:true}).waitFor();
  await page.getByText('Posted successfully.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to results'}).click();
  await selectDepartment('service','Service');
  await page.getByRole('button',{name:'SF – Completed source inspection',exact:true}).waitFor();
  await page.evaluate(()=>{window.releaseSource=null;window.holdSource='00000000-0000-4000-8000-000000000303';});
  await openPreview(page.locator('.service-record-subject').last());await page.waitForFunction(()=>typeof window.releaseSource==='function');
  await page.evaluate(()=>{window.me={user_id:'other-fixture'};window.releaseSource();});
  assert.equal(await preview.getByText('Follow up on the <fixture> latch').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.close();
 }
 console.log('Service history desktop and mobile checks passed.');
}finally {await browser.close();}
