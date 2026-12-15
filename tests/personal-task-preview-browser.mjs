// Exercise the production renderer and its read-only previews against synthetic staff-visible records.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
try{
 for(const width of [1280,390]){
  const touch=width===390,page=await browser.newPage({viewport:{width,height:800},hasTouch:touch});
  await page.route('**/*',route=>route.request().url()==='https://fixture.test/'?route.fulfill({contentType:'text/html',body:'<main id="content"></main>'}):route.abort());
  await page.goto('https://fixture.test/');
  for(const file of ['app.bundle.css','team-task-progress.css','task-preview.css'])await page.addStyleTag({content:read(file)});
  await page.addScriptTag({content:read('app.js').split('\n').find(line=>line.startsWith('const $=')&&line.includes('esc='))});
  await page.evaluate(()=>{
   Object.assign(window,{me:{user_id:'fixture-worker',role:'staff'},view:'personal',personalSection:'task',readLog:[],
    hasArea:area=>area==='service',workspaceRefreshRetaining:()=>true,workspaceSkeleton:()=>'',
    workspacePageHeader:({title,actions})=>'<header><h1>'+title+'</h1>'+actions+'</header>',
    employeeName:()=> 'Fixture worker',statusTone:()=> 'ok',bindWorkspaceDisclosure:()=>{},clearWorkspaceDisclosureMotion:()=>{},workspaceDisclosureOpen:node=>!!node?.open,
    run:fn=>fn(),all:async()=>[],message:msg=>{throw Error(msg);}});
   const task={id:'figure-task',title:'Review the field report',task_number:'TASK-01',details:'Instructions <fixture> from the assigned record.',
    close_note:'',due_at:'2099-10-09T08:00:00Z',status:'open',urgency:'normal',version:1,reschedule_count:0,assigned_by:'fixture-worker',assignee_user_id:'fixture-worker'};
   const group={rows:[],page:0,pages:1,total:0};
   window.client={rpc:async name=>{
    if(name!=='team_task_page')throw Error(name);
    return {data:{groups:{forMe:{...group,rows:[{...task,service_record_available:true}],total:1},gave:{...group},finished:{...group},results:{...group}}}};
   },from:table=>{
    const query={table,where:[],order:[]};
    const read=()=>{
     readLog.push(query);
     if(table==='team_task_events'&&query.where.some(([key,value])=>key==='task_id'&&value===task.id))return {data:[{note:'Newest progress <fixture>'}]};
     if(table==='team_tasks'&&query.where.some(([key,value])=>key==='id'&&value===task.id))return {data:task};
     return {data:null,error:{message:'Unavailable'}};
    };
    return {select(fields){query.fields=fields;return this;},eq(key,value){query.where.push([key,value]);return this;},
     order(key,options){query.order.push([key,options.ascending]);return this;},limit(count){query.limit=count;return Promise.resolve(read());},
     single(){return Promise.resolve(read());},maybeSingle(){return Promise.resolve(read());}};
   }};
  });
  for(const file of ['task-preview.js','team-tasks.js'])await page.addScriptTag({content:read(file)});
  await page.evaluate(()=>teamTasksWorkspace());
  const open=page.locator('[data-team-task-open]'),preview=page.getByRole('button',{name:'Preview Review the field report'}),panel=page.getByRole('tooltip');
  assert.equal(await page.getByRole('link',{name:'Engineering tasks'}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Completed tasks'}).getAttribute('href'),'#/go/personal/completed');
  assert.ok(await page.getByRole('button',{name:'New engineering task'}).isVisible());
  assert.equal(await page.evaluate(()=>readLog.length),0);
  if(touch)await preview.tap();else await open.hover();
  await panel.getByText('Newest progress <fixture>').waitFor();
  assert.ok(await panel.getByText('Instructions <fixture> from the assigned record.').isVisible());
  assert.equal(await panel.locator('fixture').count(),0);
  assert.equal(await page.locator('.team-task.card').count(),0);
  const reads=await page.evaluate(()=>readLog);
  assert.deepEqual(reads.find(q=>q.table==='team_tasks'),{table:'team_tasks',where:[['id','figure-task']],order:[],fields:'details,close_note'});
  assert.deepEqual(reads.find(q=>q.table==='team_task_events'),{table:'team_task_events',where:[['task_id','figure-task'],['action','progress']],order:[['created_at',false],['id',false]],fields:'note',limit:1});
  assert.equal(reads.length,2);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  await page.evaluate(()=>{window.retainedShell=document.querySelector('.team-tasks');return teamTasksWorkspace();});
  assert.ok(await page.evaluate(()=>retainedShell===document.querySelector('.team-tasks')));
  await preview.focus();await panel.getByText('Newest progress <fixture>').waitFor();
  assert.equal(await page.evaluate(()=>readLog.length),4);
  await open.click();await page.locator('.team-task.card').getByRole('heading',{name:'Review the field report'}).waitFor();
  const [preserved,available]=await page.evaluate(async()=>{
   const original=teamTasks[0],group=teamTaskMore.get('forMe'),source={...original,task_origin:'sangam',assigned_by:null,title:'Imported inspection'};
   group.rows.push(source);group.total++;
   const saved={...original,title:'Updated native task',version:original.version+1};delete saved.service_record_available;
   await updateTeamTaskRecord(original,saved,me,teamTaskEpoch);
   return [group.rows[1]===source,group.rows[0].service_record_available];
  });
  assert.ok(preserved&&available);await page.getByRole('button',{name:'Service record',exact:true}).waitFor();
  await page.evaluate(async()=>{
   const group=teamTaskMore.get('forMe'),finished=teamTaskMore.get('finished');
   finished.rows=[{...group.rows[0],status:'done'}];finished.total=1;group.rows=[];group.total=0;
   renderTeamTaskGroups();await openTeamTask(finished.rows[0].id,{linked:true});
  });
  assert.ok(await page.locator('[data-team-task-group=finished]').evaluate(node=>node.open));
  assert.equal(await page.locator('[data-team-task="figure-task"]').count(),1);
  assert.equal(await page.locator('[data-team-task-saved-detail]').count(),0);
  await page.close();
 }
}finally{await browser.close();}
