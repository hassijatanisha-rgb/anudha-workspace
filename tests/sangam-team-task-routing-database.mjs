// Disposable PostgreSQL fixture with the real handoff, task, deadline and RLS policies.
import assert from 'node:assert/strict';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const {db,id,OWNER,SALES,ENGINEER,OUTSIDER,one,admin,load,as}=await createOrderFixture();
const page=(n=0)=>one('select team_task_page($1) value',[n]).then(r=>r.value.groups);
const review=()=>one("select service_portal_page('review','','task') value").then(r=>r.value.rows);
const accept=(n,due=null)=>one('select continue_sangam_team_task($1,$2) task',[id(n),due]).then(r=>r.task);
const nativeCount=()=>one('select count(*)::int n from team_tasks').then(r=>r.n);
const add=(n,status,owner=ENGINEER,due='18/03/2025 12:30 PM',fields={})=>admin(
 "insert into service_history_records(source_module,source_id,native_fields,verified_staff_id) values('task',$1,$2::jsonb,$3)",
 [id(n),JSON.stringify({id:id(n),'Task No':'S-'+n,Owner:owner?'Recorded engineer':'Former engineer','Activity Status':status,
  Subject:'Fixture service task '+n,Description:'Original work instructions','Due Date':due,'Comments / History':'Original call notes',...fields}),owner]);
try{
 await db.exec('reset role;create role service_role');
 for(const m of ['202610080076_task_result_needs_words.sql','202610200113_task_progress_history.sql','202610200115_independent_service_intake.sql',
  '202610290140_team_task_page.sql','202610290153_team_task_undo.sql','202611090163_inactive_team_task_page.sql',
  '202612150179_service_case_classification.sql','202612150180_service_history_register.sql','202612150186_service_engineering_portal.sql',
  '202612150187_service_engineering_entry.sql','202612150188_service_invoker_access.sql','202612150189_team_task_code.sql',
  '202612150191_sangam_team_task_routing.sql'])await load(m);
 await db.exec('grant select on staff,organizations,products to authenticated;set role authenticated');
 await admin("update staff set department='service',access='{service}' where user_id=$1",[OUTSIDER]);
 await add(201,'Inprocess',ENGINEER,undefined,{Subject:'SF: Check fixture','Task Code':'QF'});
 await add(202,'Inprocess',ENGINEER,null,{Subject:'  ASF; follow up with clinic'});await add(203,'Inprocess',null);
 await add(204,'Inprocess',OUTSIDER);await add(205,'Completed');await add(206,'Cancelled');await add(207,null);
 await add(208,'Inprocess',SALES);await add(209,'Inprocess',ENGINEER,'31/02/2026 02:00 PM');
 await as(ENGINEER);
 const before=await nativeCount();
 const mine=(await page()).forMe;
 assert.deepEqual(mine.rows.map(r=>r.id),[201,202,209].map(id));
 assert.equal(mine.rows[0].assigned_by,null);assert.equal(mine.rows[0].task_origin,'sangam');
 assert.equal(new Date(mine.rows[0].due_at).toISOString(),'2025-03-18T09:30:00.000Z');
 assert.equal(mine.rows[1].due_at,null);assert.equal(mine.rows[2].due_at,null);
 for(const [stamp,value] of [['18/03/2025 12:30 AM','2025-03-17T21:30:00.000Z'],['18/03/2025 01:45 PM','2025-03-18T10:45:00.000Z']]){
  assert.equal(new Date((await one('select sangam_task_due_at($1) parsed',[stamp])).parsed).toISOString(),value);
 }
 assert.equal(await nativeCount(),before);
 assert.deepEqual((await review()).map(r=>r.source_id).sort(),[203,207,208].map(id));
 await as(OUTSIDER);assert.deepEqual((await page()).forMe.rows.map(r=>r.id),[id(204)]);
 await assert.rejects(accept(201),/unavailable/);
 await as(OWNER);await assert.rejects(accept(201),/engineer|unavailable/);assert.equal((await page()).forMe.total,0);
 await as(SALES);assert.equal((await page()).forMe.total,0);await assert.rejects(accept(208),/Service access/);await assert.rejects(review(),/Service access/);
 await as(ENGINEER);
 for(const n of [203,205,206,207,208])await assert.rejects(accept(n),/unavailable/);
 await assert.rejects(accept(201,'2025-03-18T08:00:00Z'),/Keep the Sangam deadline/);
 for(const due of [null,'2020-01-01T00:00:00Z','infinity'])await assert.rejects(accept(202,due),/future deadline/);
 assert.equal(await nativeCount(),before);
 const task=await accept(201),native=await one('select * from team_tasks where id=$1',[task]);
 assert.equal(await accept(201),task);assert.equal(await nativeCount(),before+1);
 assert.equal(native.task_code,'QF','explicit code takes precedence over a subject prefix');
 assert.equal(native.assigned_by,ENGINEER);assert.equal(native.assignee_user_id,ENGINEER);assert.equal(native.details,'Original work instructions');
 assert.equal(new Date(native.due_at).toISOString(),'2025-03-18T09:30:00.000Z');
 assert.equal((await one("select confirmed_by from service_history_handoffs where source_module='task' and source_id=$1",[id(201)])).confirmed_by,ENGINEER);
 const after=(await page()).forMe;
 assert.equal(after.total,mine.total);assert.equal(after.rows.some(r=>r.id===id(201)),false);
 assert.equal(after.rows.find(r=>r.id===task).service_record_available,true);
 const source=(await one("select service_portal_detail('task',$1) d",[task])).d.native_fields['Sangam history'][0];
 assert.equal(source['Source ID'],id(201));assert.equal(source['Comments / History'],'Original call notes');assert.equal(source['Original status'],'Inprocess');
 assert.equal((await one('select raise_team_task_overdue_alerts() n')).n,0);
 await one('select append_team_task_progress($1,$2,$3)',[id(311),task,'Checked the equipment']);
 const req=await one("select * from request_team_task_reschedule($1,$2,1,now()+interval '2 days',$3)",[id(312),task,'Clinic requested an afternoon visit']);
 assert.equal(req.status,'pending');await as(OWNER);
 await one("select decide_team_task_reschedule($1,'approved','Confirmed the appointment')",[req.id]);
 await as(ENGINEER);
 const done=await one("select * from close_team_task($1,2,'done','Verified operation with clinic staff')",[task]);assert.equal(done.status,'done');
 assert.equal(await accept(201),task);assert.equal((await page()).forMe.rows.some(r=>r.id===task||r.id===id(201)),false);
 assert.equal((await one("select source_status from service_history_records where source_id=$1",[id(201)])).source_status,'Inprocess');
 const future=new Date(Date.now()+5*86400000).toISOString();const undated=await accept(202,future);
 assert.equal((await one('select task_code from team_tasks where id=$1',[undated])).task_code,'ASF');
 for(const [n,fields] of [[214,{Subject:'SF2 inspection'}],[215,{Subject:'sf: lower case'}],[216,{Subject:'Follow up SF'}],[217,{Subject:'SF: fixture','Task Code':'X-unknown'}]]){
  await add(n,'Inprocess',ENGINEER,undefined,fields);const adopted=await accept(n);
  assert.equal((await one('select task_code from team_tasks where id=$1',[adopted])).task_code,null);
 }
 assert.equal(new Date((await one('select due_at from team_tasks where id=$1',[undated])).due_at).toISOString(),future);

 // A manual handoff made while a queue was open converges on the existing target.
 await add(210,'Inprocess');
 await one("select service_history_handoff('task',$1,$2,null,null,true)",[id(210),undated]);
 const previousCount=await nativeCount();assert.equal(await accept(210),undated);assert.equal(await nativeCount(),previousCount);
 // A link to a reassigned, now-private task does not disclose its target ID on a stale retry.
 await as(OUTSIDER);
 const otherTask=await one("select * from save_team_task($1,0,'Other work','','normal',now()+interval '1 day',$2)",[id(350),OUTSIDER]);
 await add(211,'Inprocess');await admin("insert into service_history_handoffs(source_module,source_id,team_task_id,confirmed_by) values('task',$1,$2,$3)",[id(211),otherTask.id,OUTSIDER]);
 await as(ENGINEER);await assert.rejects(accept(211),/unavailable/);
 for(let n=400;n<423;n++)await add(n,'Inprocess');
 const first=(await page()).forMe,last=(await page(9999)).forMe;
 assert.equal(first.rows.length,20);assert.equal(last.page,1);
 assert.equal(new Set([...first.rows,...last.rows].map(r=>r.id)).size,first.total);
 await admin('update staff set active=false where user_id=$1',[ENGINEER]);await assert.rejects(page(),/Active staff/);await assert.rejects(accept(209),/Active Service/);
 await as(OWNER);assert.ok((await review()).some(r=>r.source_id===id(209)));
 for(const role of ['anon','service_role'])assert.equal((await one("select has_function_privilege($1,'public.continue_sangam_team_task(uuid,timestamptz)','EXECUTE') allowed",[role])).allowed,false);
 console.log('Sangam personal queue, acceptance, provenance, deadline approval, completion, review and access checks passed.');
}finally{await db.close();}
