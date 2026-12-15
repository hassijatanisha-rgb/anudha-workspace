import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const {db,id,OWNER,SALES,ENGINEER,OUTSIDER,ACCOUNTS,as,one,admin,load}=await createOrderFixture();
const page=(department='all',number=0)=>one('select completed_task_page($1,$2) data',[department,number]).then(row=>row.data);
const ids=rows=>rows.map(row=>row.source_id);
const native=(n,giver,assignee,status='done')=>admin(`
 insert into team_tasks(id,task_number,title,urgency,due_at,assigned_by,assignee_user_id,status,closed_at,closed_by)
 values($1,$2,$3,'normal',now(),$4,$5,$6,case when $6='open' then null else '2022-02-10 22:00Z'::timestamptz end,
 case when $6='open' then null else $5::uuid end)`,[id(n),'TK-'+n,'Native '+n,giver,assignee,status]);
const source=(n,status,overrides={})=>admin(`
 insert into service_history_records(source_module,source_id,native_fields)
 values('task',$1,$2::jsonb)`,[id(n),JSON.stringify({id:id(n),'Task No':'CRM-'+n,Subject:'History '+n,Owner:'Original engineer',
 'Activity Status':status,'Created At':'02/01/2022 01:00 PM','Updated At':'05/01/2022 01:00 PM',...overrides})]);
const link=(n,target)=>admin("insert into service_history_handoffs(source_module,source_id,team_task_id,confirmed_by) values('task',$1,$2,$3)",[id(n),id(target),OWNER]);

try{
 await db.exec('reset role;create role service_role');
 // The order fixture already includes the department column. Install its real restricted-directory reader.
 const departmentSql=readFileSync(new URL('../supabase/migrations/202610010054_staff_departments.sql',import.meta.url),'utf8');
 await db.exec(departmentSql.match(/create function public\.staff_departments\(\)[\s\S]*?\$\$;/)[0]);
 for(const migration of ['202610200115_independent_service_intake.sql','202612150179_service_case_classification.sql',
  '202612150180_service_history_register.sql','202612150186_service_engineering_portal.sql',
  '202612150187_service_engineering_entry.sql','202612150192_completed_task_page.sql'])await load(migration);
 await db.exec('set role authenticated');

 const teammate=id(600),inactive=id(601);
 await admin('insert into auth.users(id) values ($1),($2)',[teammate,inactive]);
 await admin("insert into staff values ($1,true,'staff','service','{service}','Fixture teammate'),($2,false,'staff','','{}','Former colleague')",[teammate,inactive]);
 await native(610,SALES,ENGINEER);
 await native(611,OWNER,ENGINEER);
 await native(612,SALES,inactive);
 await native(613,OWNER,ACCOUNTS);
 await native(614,SALES,ENGINEER,'open');
 await native(615,SALES,ENGINEER,'cancelled');
 await native(616,SALES,SALES);
 await admin("insert into service_engineering_entries(id,module,fields,owner_id,team_ids,created_by) values ($1,'task','{}',$2,array[$3::uuid],$4)",[id(610),ENGINEER,teammate,SALES]);
 for(const [n,status] of [[620,'Completed'],[621,' completed '],[622,'Closed'],[623,'Canceled'],[624,'Cancelled'],[625,'Inprocess'],[626,'Unclear'],[627,'Completed'],[628,'Completed']])await source(n,status);
 await source(629,' completed ',{'Created At':'unknown','Updated At':''});
 await link(621,610);
 await link(627,611);
 await link(628,614);
 await admin("insert into service_history_records(source_module,source_id,native_fields) values('case',$1,$2)",[id(630),JSON.stringify({id:id(630),'Case Number':'C-630',Owner:'Fixture',Status:'Completed'})]);
 await admin("update service_history_records set verified_staff_id=$1 where source_id=$2",[SALES,id(620)]);

 await as(SALES);
 const sales=await page();
 assert.deepEqual(ids(sales.rows),[610,612,616].map(id));
 assert.deepEqual(sales.rows.map(row=>row.department),['service','unassigned','sales']);
 assert.equal(sales.rows[0].is_engineering,false,'Service membership is private to approved Service readers');
 assert.equal(sales.rows[0].activity_date,'2022-02-11');
 assert.deepEqual(ids((await page('unassigned')).rows),[id(612)]);
 assert.equal((await page('service')).total,1,'giver can see their completed task assigned across departments');
 await as(ACCOUNTS);
 assert.deepEqual(ids((await page()).rows),[id(613)],'department head receives only native tasks authorized by task RLS');
 await as(OUTSIDER);
 assert.deepEqual(await page(),{page:0,pages:1,total:0,rows:[]});
 await as(teammate);
 const service=await page('service');
 assert.deepEqual(ids(service.rows),[610,620,629].map(id),'private linked work, duplicate sources and open or unknown outcomes are excluded');
 assert.ok(service.rows.every(row=>row.is_engineering && row.source_module==='task'));
 assert.equal(service.rows[1].department,'service','an imported Service task keeps its original department');
 assert.equal(service.rows[1].source_owner,'Original engineer');
 assert.equal(service.rows[1].activity_date,'2022-01-05');
 assert.equal(service.rows[2].activity_date,null);
 await as(ENGINEER);
 assert.deepEqual(ids((await page()).rows),[610,611,620,629].map(id));
 assert.equal((await page()).rows[1].is_engineering,true,'a native handoff can open Service detail without engineering intake');
 await as(OWNER);
 assert.deepEqual(ids((await page()).rows),[610,611,612,613,616,620,629].map(id));

 await admin(`insert into team_tasks(id,task_number,title,urgency,due_at,assigned_by,assignee_user_id,status,closed_at,closed_by)
  select gen_random_uuid(),'PAGE-'||n,'Archived sales task','normal',now(),$1,$1,'done',now(),$1 from generate_series(1,40) n`,[SALES]);
 const pages=await Promise.all([0,1,2].map(n=>page('sales',n)));
 assert.deepEqual(pages.map(p=>[p.page,p.pages,p.total,p.rows.length]),[[0,3,41,20],[1,3,41,20],[2,3,41,1]]);
 assert.equal(new Set(pages.flatMap(p=>ids(p.rows))).size,41);
 assert.deepEqual(await page('sales',1000000),pages[2]);
 await admin("update staff set department='marketing' where user_id=$1",[ENGINEER]);
 assert.deepEqual(ids((await page('marketing')).rows),[610,611].map(id),'native work follows the current assignee department');
 assert.deepEqual(ids((await page('service')).rows),[620,629].map(id),'unlinked imports keep the Service department');
 await admin(`create policy archive_test_hide on team_tasks as restrictive for select to authenticated using(id<>'${id(610)}'::uuid)`);
 assert.deepEqual(ids((await page('marketing')).rows),[id(611)],'later restrictive policies apply even to owner');
 await as(inactive);
 await assert.rejects(page(),/Active staff/);
 await as(SALES);
 for(const args of [[null,0],['unrecognized',0],['all',null],['all',-1],['all',1000001]])await assert.rejects(page(...args),/valid department and task page/);
 assert.deepEqual(await one("select prosecdef,provolatile from pg_proc where oid='public.completed_task_page(text,integer)'::regprocedure"),{prosecdef:false,provolatile:'s'});
 await admin("create or replace function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal','aal1')$$");
 await as(ACCOUNTS);
 await assert.rejects(page(),/Active staff/,'accounts membership still requires MFA');
 await db.exec('set role anon');
 await assert.rejects(page(),/permission denied/);
 console.log('Completed task archive passed department, permissions, import handoff, status, date and pagination checks.');
}finally{await db.close();}
