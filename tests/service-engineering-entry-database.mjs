// Disposable PostgreSQL service entry, identity, retry and visibility checks.
import assert from 'node:assert/strict';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const {db,id,OWNER,SALES,ENGINEER,ORG,CONTACT,MACHINE,one,admin,load,as,dates}=await createOrderFixture();
const team=id(501),other=id(502);
const save=(request,module,fields,{owner=ENGINEER,teamIds=[],organization=ORG,product=MACHINE,contact=null,relation=null,related=null}={})=>
 one('select save_service_engineering_entry($1,$2,$3,$4::uuid[],$5,$6,$7,$8,$9,$10::jsonb) result',
 [request,module,owner,teamIds,organization,product,contact,relation,related,JSON.stringify(fields)]).then(row=>row.result);
const caseFields={Fault:'Display flickers',Accessories:'Power cord',Subject:'Repairs - Warranty',Project:'Abott Fund','Task Code':'SF',Model:'Fixture model','Serial Number':'FIX-519',
 'Service Schedule':dates.delivery,'Problem Solution':'Reseated connector','Amount/Charges(Amount)':'200.00',Comment:'Check on delivery'};
const taskFields={Subject:'Follow up with clinic','Due Date':dates.delivery+'T09:30',Description:'Review the scheduled repair',Phone:['+255 000 00000'],Email:['service@example.test'],'Issue Description':'Intermittent display'};
try{
 await db.exec('reset role;create role service_role');
 await db.query("insert into auth.users(id) values ($1),($2)",[team,other]);
 await db.query("insert into staff values ($1,true,'staff','service','{service}','Team engineer'),($2,true,'staff','service','{service}','Unrelated engineer')",[team,other]);
 for(const migration of ['202610200115_independent_service_intake.sql','202612150179_service_case_classification.sql','202612150180_service_history_register.sql','202612150186_service_engineering_portal.sql','202612150187_service_engineering_entry.sql'])await load(migration);
 await db.exec('grant select on products,organizations,contacts to authenticated;set role authenticated');
 await admin('insert into organizations(id,name,location) values($1,$2,$3)',[id(550),'Other fixture clinic','Other site']);
 await as(OWNER);
 assert.equal((await db.query('select * from service_engineering_roster()')).rows.length,3);
 const c=id(510),t=id(511);
 const receipt=await save(c,'case',caseFields,{contact:CONTACT});assert.equal(receipt.source_id,c);assert.match(receipt.source_number,/^SRV-/);
 assert.deepEqual(await save(c,'case',caseFields,{contact:CONTACT}),receipt);
 await assert.rejects(()=>save(c,'case',{...caseFields,Fault:'Different request'},{contact:CONTACT}),/different details/);
 const work=await one('select * from service_cases where id=$1',[c]);
 assert.equal(work.assigned_user_id,ENGINEER);assert.equal(work.status,'scheduled');assert.equal(work.task_code,'SF');assert.equal(work.service_classification,caseFields.Subject);
 assert.equal((await one('select count(*)::int n from service_history_records')).n,0);
 assert.equal((await one('select fields from service_engineering_entries where id=$1',[c])).fields.Accessories,'Power cord');
 assert.equal((await one("select service_portal_detail('case',$1) row",[c])).row.native_fields['Problem Solution'],'Reseated connector');
 for(const [fields,opts,pattern] of [
  [{...caseFields,Accessories:'  '},{},/accessories/],[caseFields,{owner:SALES},/Service engineer/],
  [{...caseFields,Project:'Unknown project'},{},/listed project/],[{...caseFields,'Serial Number':'',Subject:'Made up subject'},{},/classification/],
  [caseFields,{organization:id(550),contact:CONTACT},/current contact/],[caseFields,{organization:id(550)},/identity does not match/],[caseFields,{organization:id(599)},/current customer/],[{...caseFields,'Serial Number':'',id:'forged'},{},/Unknown entry/],
  [caseFields,{},/already has an open job/]]){
  await assert.rejects(()=>save(id(515),'case',fields,opts),pattern);
 }
 const taskOpts={teamIds:[team],relation:'Ticket',related:c};
 const tr=await save(t,'task',taskFields,taskOpts);assert.match(tr.source_number,/^TK-/);assert.deepEqual(await save(t,'task',taskFields,taskOpts),tr);
 const row=await one('select * from team_tasks where id=$1',[t]);assert.equal(row.status,'open');assert.equal(new Date(row.due_at).toISOString(),dates.delivery+'T06:30:00.000Z');
 const detail=(await one("select service_portal_detail('task',$1) row",[t])).row;
 assert.equal(detail.related_case_id,c);assert.equal(detail.native_fields['Related To Id'],c);assert.deepEqual(detail.native_fields.Email,taskFields.Email);
 for(const [opts,pattern] of [[{teamIds:[SALES]},/Service team/],[{teamIds:[team,team]},/distinct/],[{relation:'Ticket',related:id(598)},/current related/]]){
  await assert.rejects(()=>save(id(518),'task',taskFields,opts),pattern);
 }
 await assert.rejects(()=>save(id(519),'task',{...taskFields,Email:['bad address']}),/email/);
 await as(team);assert.ok(await one('select id from team_tasks where id=$1',[t]));assert.ok(await one('select id from service_engineering_entries where id=$1',[t]));
 await as(other);assert.equal(await one('select id from team_tasks where id=$1',[t]),undefined);assert.equal(await one('select id from service_engineering_entries where id=$1',[t]),undefined);
 await as(SALES);await assert.rejects(()=>save(id(520),'task',taskFields),/access/);
 await assert.rejects(()=>db.query("insert into service_engineering_entries(id,module,fields,owner_id,created_by) values($1,'task','{}',$2,$2)",[id(521),SALES]),/permission/);
 console.log('Service engineering entry, verified identities, native work, retries, due dates and task privacy passed.');
}finally{await db.close();}
