// Disposable PGlite only. Real authorization/password functions; fictional Auth transport claims.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
const read=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),staff=id(2),head=id(3),otherOwner=id(4),nonstaff=id(5);
let checks=0;
const check=async fn=>{await fn();checks++;};
const loadFunction=async(file,name)=>{
 const sql=read(file).match(new RegExp(String.raw`create(?: or replace)? function public\.${name}\([\s\S]*?\bas\s+(\$[a-z_]*\$)[\s\S]*?\1;`,'i'))?.[0];
 assert.ok(sql,name);await db.exec(sql);
};
const as=async(actor,sql,args=[],{role='authenticated',aal='aal2',age=0}={})=>{
 await db.query("select set_config('test.actor',$1,false),set_config('test.aal',$2,false),set_config('test.age',$3,false)",[actor??'',aal,String(age)]);
 await db.exec(`set role ${role}`);
 try{return (await db.query(sql,args)).rows;}finally{await db.exec('reset role');await db.exec("set test.actor=''");}
};
const allowed=async(actor,options)=>(await as(actor,'select is_account_oversight_owner() value',[],options))[0].value;
const roster=async(actor=owner,options)=>(await as(actor,'select account_oversight_staff() value',[],options))[0].value;
const events=async(actor=owner,{user=null,before=null,limit=50,...options}={})=>(await as(actor,'select account_oversight_events($1,$2,$3) value',[user,before,limit],options))[0].value;
const audit=async()=> (await db.query('select * from account_oversight_audit order by id')).rows;
const authWrite=async(sql,args=[])=>{await db.exec("set test.actor=''");await db.query(sql,args);};
try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('test.aal',true),'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint-coalesce(nullif(current_setting('test.age',true),''),'0')::bigint)))$$;
 create table auth.users(id uuid primary key,email text,encrypted_password text,raw_app_meta_data jsonb,raw_user_meta_data jsonb,last_sign_in_at timestamptz);
 create table auth.mfa_factors(user_id uuid,status text);
 create table public.staff(user_id uuid primary key references auth.users(id),display_name text,role text not null default 'staff',department text not null default '',active boolean not null default true,access text[] not null default '{}');
 create table public.accounting_memberships(user_id uuid primary key references auth.users(id),active boolean not null default false);
 create table public.staff_account_events(user_id uuid,action text,note text,actor_user_id uuid);
 grant usage on schema auth to authenticated;
 insert into auth.users values
 ('${owner}','private-owner@fixture.invalid','FICTIONAL-OWNER-HASH','{}','{"employee_id":"untrusted-owner-id","secret":"AUTH-METADATA-PRIVATE"}','2020-01-01'),
 ('${staff}','employee.fixture@staff.anudha.com','FICTIONAL-STAFF-HASH','{}','{"secret":"AUTH-METADATA-PRIVATE"}','2020-02-01'),
 ('${head}','head@fixture.invalid','FICTIONAL-HEAD-HASH','{}','{}',null),
 ('${otherOwner}','other-owner@fixture.invalid','FICTIONAL-OTHER-HASH','{}','{}',null),
 ('${nonstaff}','nonstaff@fixture.invalid','FICTIONAL-NONSTAFF-HASH','{}','{}',null);
 insert into public.staff values
 ('${owner}','Designated Owner','owner','management',true,'{}'),
 ('${staff}','Employee Fixture','staff','sales',true,'{leads}'),
 ('${head}','Head Fixture','head','sales',true,'{leads}'),
 ('${otherOwner}','Other Owner','owner','management',true,'{}');`);
 await loadFunction('202610140080_require_two_step.sql','two_step_required');
 await db.exec(read('202610160099_password_replacement.sql'));
 await loadFunction('202610010058_two_step_sign_in.sql','is_owner');
 await loadFunction('202610050060_department_heads_and_access.sql','can_manage_staff');
 await loadFunction('202610050060_department_heads_and_access.sql','manage_staff');
 await db.exec(read('202612150180_private_account_oversight.sql'));

 await check(async()=>{
  assert.equal(await allowed(owner),false,'unconfigured installation fails closed');
  await assert.rejects(roster(),/Private account oversight/);await assert.rejects(events(),/Private account oversight/);
  assert.equal((await audit()).length,0,'migration does not invent earlier events');
  const config=(await db.query('select * from account_oversight_config')).rows;
  assert.equal(config.length,1);assert.equal(config[0].designated_user_id,null);assert.ok(config[0].tracking_started_at);
  await assert.rejects(db.exec('insert into account_oversight_config(singleton) values(false)'),/check constraint/);
 });
 await check(async()=>{
  for(const role of ['anon','authenticated','service_role']){
   for(const table of ['account_oversight_config','account_oversight_audit'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'])
    assert.equal((await db.query('select has_table_privilege($1,$2,$3) value',[role,table,privilege])).rows[0].value,false,`${role} ${table} ${privilege}`);
   assert.equal((await db.query("select has_sequence_privilege($1,'account_oversight_audit_id_seq','USAGE') value",[role])).rows[0].value,false);
   for(const fn of ['audit_account_oversight_auth()','audit_account_oversight_staff()','audit_account_oversight_accounting()','guard_account_oversight_membership()','deny_account_oversight_audit_mutation()'])
    assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') value",[role,fn])).rows[0].value,false);
  }
  const tables=(await db.query("select relrowsecurity from pg_class where oid in ('account_oversight_config'::regclass,'account_oversight_audit'::regclass)")).rows;
  assert.ok(tables.every(t=>t.relrowsecurity));
  assert.equal((await db.query("select count(*)::int n from pg_policies where tablename in ('account_oversight_config','account_oversight_audit')")).rows[0].n,0);
  await db.query('update account_oversight_config set designated_user_id=$1',[owner]);
  assert.equal(await allowed(owner),true);
 });
 await check(async()=>{
  const snapshot=await roster();assert.equal(snapshot.staff.length,4);assert.ok(snapshot.tracking_started_at);
  for(const row of snapshot.staff)assert.deepEqual(Object.keys(row).sort(),['access','active','department','display_name','employee_id','last_sign_in_at','must_change_password','role','user_id']);
  assert.equal(snapshot.staff.find(s=>s.user_id===staff).employee_id,'employee.fixture');
  assert.equal(snapshot.staff.find(s=>s.user_id===owner).employee_id,null,'no email or arbitrary metadata fallback');
  assert.equal(new Date(snapshot.staff.find(s=>s.user_id===staff).last_sign_in_at).toISOString(),'2020-02-01T00:00:00.000Z');
  assert.equal(snapshot.staff.find(s=>s.user_id===head).last_sign_in_at,null);
  assert.deepEqual((await events()).events,[],'existing last sign-in is a snapshot only');
  assert.doesNotMatch(JSON.stringify(snapshot),/@|FICTIONAL-|AUTH-METADATA-PRIVATE|encrypted_password|raw_app_meta_data|raw_user_meta_data/);
 });
 await check(async()=>{
  for(const actor of [staff,head,otherOwner,null]){
   assert.equal(await allowed(actor),false);await assert.rejects(roster(actor),/Private account oversight/);await assert.rejects(events(actor,{user:owner}),/Private account oversight/);
  }
  for(const role of ['anon','service_role']){
   await assert.rejects(allowed(owner,{role}),/permission denied/);await assert.rejects(roster(owner,{role}),/permission denied/);await assert.rejects(events(owner,{role}),/permission denied/);
  }
  for(const actor of [owner,staff,head,otherOwner]){
   for(const table of ['account_oversight_audit','account_oversight_config','auth.users'])await assert.rejects(as(actor,`select * from ${table}`),/permission denied/);
   for(const sql of ['insert into account_oversight_config(singleton,designated_user_id) values(true,$1)','update account_oversight_config set designated_user_id=$1','delete from account_oversight_config where designated_user_id=$1',"insert into account_oversight_audit(user_id,action) values($1,'signed_in')"])
    await assert.rejects(as(actor,sql,[actor]),/permission denied/);
  }
 });
 await check(async()=>{
  const canManage=async(actor,target)=>(await as(actor,'select can_manage_staff($1) value',[target]))[0].value;
  assert.equal(await canManage(otherOwner,owner),false,'other owner cannot reset private owner password/MFA');
  assert.equal(await canManage(head,owner),false);assert.equal(await canManage(owner,owner),true);
  assert.equal(await canManage(otherOwner,staff),true,'ordinary owner management unchanged');
  assert.equal(await canManage(head,staff),true,'same-department staff management unchanged');
  assert.equal(await canManage(head,otherOwner),false);
  const edge=readFileSync(new URL('../supabase/functions/staff-accounts/index.ts',import.meta.url),'utf8');
  for(const action of ['reset','reset_two_step']){
   const part=edge.slice(edge.indexOf(`if (body.action === '${action}')`));
   assert.ok(part.indexOf('if (!(await mayManage(target)))')<part.indexOf(action==='reset'?'admin.auth.admin.updateUserById':'admin.auth.admin.mfa.listFactors'));
  }
 });
 await check(async()=>{
  for(const [role,active] of [['staff',true],['owner',false]])await assert.rejects(as(otherOwner,'select manage_staff($1,$2,$3)',[owner,role,active]),/own membership/);
  assert.equal(await allowed(owner),true);
  await db.exec('grant select,update,delete on public.staff to authenticated');
  await assert.rejects(as(otherOwner,'delete from staff where user_id=$1',[owner]),/own membership/);
  await assert.rejects(as(otherOwner,"update staff set access='{leads}' where user_id=$1",[owner]),/own membership/);
  await assert.rejects(as(null,'update staff set active=false where user_id=$1',[owner]),/own membership/);
  await as(otherOwner,'update staff set active=active where user_id=$1',[owner]);
  await db.exec('revoke select,update,delete on public.staff from authenticated');
  await as(owner,'select manage_staff($1,$2,$3)',[owner,'staff',true]);assert.equal(await allowed(owner),false);await assert.rejects(events(),/Private account oversight/);
  await authWrite("update staff set role='owner' where user_id=$1",[owner]);assert.equal(await allowed(owner),true,'privileged database recovery');
  await as(owner,'select manage_staff($1,$2,$3)',[owner,'owner',false]);assert.equal(await allowed(owner),false);await assert.rejects(roster(),/Private account oversight/);
  await authWrite('update staff set active=true where user_id=$1',[owner]);assert.equal(await allowed(owner),true);
  await authWrite("update staff set role='staff' where user_id=$1",[otherOwner]);
  await assert.rejects(as(owner,'select manage_staff($1,$2,$3)',[owner,'staff',true]),/At least one active owner/);
  await authWrite("update staff set role='owner' where user_id=$1",[otherOwner]);
 });
 await check(async()=>{
  for(const options of [{aal:'aal1'},{age:31*86400}]){assert.equal(await allowed(owner,options),false);await assert.rejects(roster(owner,options),/Private account oversight/);await assert.rejects(events(owner,options),/Private account oversight/);}
  await authWrite("update auth.users set raw_app_meta_data='{"+ '"must_change_password":true' +"}' where id=$1",[owner]);
  assert.equal(await allowed(owner),false);await assert.rejects(roster(),/Private account oversight/);
  await authWrite("update auth.users set raw_app_meta_data='{}' where id=$1",[owner]);assert.equal(await allowed(owner),true);
 });
 await check(async()=>{
  const before=(await audit()).length;
  await authWrite('update auth.users set last_sign_in_at=last_sign_in_at where id=$1',[staff]);
  await authWrite('update auth.users set last_sign_in_at=clock_timestamp() where id=$1',[nonstaff]);assert.equal((await audit()).length,before);
  await authWrite('update auth.users set last_sign_in_at=clock_timestamp() where id=$1',[staff]);
  const entry=(await audit()).at(-1);assert.equal(entry.action,'signed_in');assert.equal(entry.user_id,staff);assert.equal(entry.actor_user_id,staff);assert.deepEqual(entry.details,{});
  assert.ok(new Date(entry.recorded_at)>=new Date((await roster()).tracking_started_at));
  await authWrite('update auth.users set last_sign_in_at=null where id=$1',[staff]);assert.equal((await audit()).length,before+1);
 });
 await check(async()=>{
  await authWrite("update auth.users set raw_app_meta_data=$1 where id=$2",[JSON.stringify({must_change_password:true,password_reset_nonce:'FICTIONAL-NONCE-INITIAL'}),staff]);
  await authWrite('update auth.users set encrypted_password=$1 where id=$2',['FICTIONAL-PERSONAL-HASH-ONE',staff]);
  assert.equal((await audit()).at(-1).action,'password_changed');
  assert.equal((await roster()).staff.find(s=>s.user_id===staff).must_change_password,false,'real BEFORE trigger clears first-login gate');
  for(const nonce of ['FICTIONAL-NONCE-ONE','FICTIONAL-NONCE-TWO']){
   await authWrite('update auth.users set encrypted_password=$1,raw_app_meta_data=$2 where id=$3',['FICTIONAL-RESET-HASH-'+nonce,JSON.stringify({must_change_password:true,password_reset_nonce:nonce}),staff]);
   const entry=(await audit()).at(-1);assert.equal(entry.action,'password_reset');assert.equal(entry.actor_user_id,null,'Auth service has no invented administrator actor');assert.deepEqual(entry.details,{});
   assert.equal((await roster()).staff.find(s=>s.user_id===staff).must_change_password,true,'repeated reset retains password requirement');
  }
  const count=(await audit()).length;
  await authWrite('update auth.users set encrypted_password=encrypted_password where id=$1',[staff]);
  await authWrite('update auth.users set raw_user_meta_data=$1 where id=$2',[JSON.stringify({must_change_password:false,password_reset_nonce:'USER-SUPPLIED-NONCE',password:'NEVER-EXPOSE-THIS'}),staff]);
  assert.equal((await audit()).length,count,'metadata edits cannot fabricate password events');
  assert.equal((await roster()).staff.find(s=>s.user_id===staff).must_change_password,true);
  await authWrite('update auth.users set encrypted_password=$1 where id=$2',['FICTIONAL-PERSONAL-HASH-TWO',staff]);
  assert.equal((await audit()).at(-1).action,'password_changed');assert.equal((await roster()).staff.find(s=>s.user_id===staff).must_change_password,false);
 });
 await check(async()=>{
  const before=(await audit()).length;
  await db.query("select set_config('test.actor',$1,false)",[otherOwner]);
  await db.query("update staff set role='head',access='{leads,travel}',active=false,department='stores' where user_id=$1",[staff]);await db.exec("set test.actor=''");
  const changed=(await audit()).slice(before);assert.equal(changed.length,4);assert.ok(changed.every(e=>e.actor_user_id===otherOwner&&e.user_id===staff));
  assert.deepEqual(changed.map(e=>e.action),['role_changed','access_changed','login_disabled','department_changed']);
  assert.deepEqual(changed[1].details,{field:'areas',before:['leads'],after:['leads','travel']});
  assert.deepEqual(changed[2].details,{before:true,after:false});
  await authWrite('update staff set role=role,access=access,active=active,department=department where user_id=$1',[staff]);assert.equal((await audit()).length,before+4);
  await authWrite('update staff set active=true where user_id=$1',[staff]);assert.equal((await audit()).at(-1).action,'login_enabled');
  await db.query('insert into staff(user_id,display_name) values($1,$2)',[nonstaff,'New Employee']);
  const created=(await audit()).at(-1);assert.equal(created.action,'staff_created');assert.deepEqual(created.details,{role:'staff',department:'',active:true,access:[]});
 });
 await check(async()=>{
  const before=(await audit()).length;
  await db.query('insert into accounting_memberships(user_id,active) values($1,false)',[staff]);assert.equal((await audit()).length,before);
  await db.query('update accounting_memberships set active=true where user_id=$1',[staff]);
  assert.deepEqual((await audit()).at(-1).details,{field:'accounting',before:false,after:true});
  await db.query('update accounting_memberships set active=active where user_id=$1',[staff]);assert.equal((await audit()).length,before+1);
  await db.query('delete from accounting_memberships where user_id=$1',[staff]);
  assert.equal((await audit()).at(-1).action,'access_changed');assert.deepEqual((await audit()).at(-1).details,{field:'accounting',before:true,after:false});
 });
 await check(async()=>{
  const complete=(await events(owner,{limit:100})).events;
  assert.ok(complete.length>10);const found=[];let before=null;
  do{const page=await events(owner,{limit:3,before});found.push(...page.events);assert.ok(page.events.length<=3);before=page.next_before_id;assert.equal(page.has_more,before!==null);}while(before!==null);
  assert.deepEqual(found,complete);assert.equal(new Set(found.map(e=>e.id)).size,found.length);
  const first=await events(owner,{limit:2});
  await authWrite('update auth.users set last_sign_in_at=clock_timestamp() where id=$1',[staff]);
  const second=await events(owner,{limit:2,before:first.next_before_id});assert.ok(second.events.every(e=>e.id<first.next_before_id));
  const personal=await events(owner,{user:staff,limit:100});assert.ok(personal.events.length>5&&personal.events.every(e=>e.user_id===staff));
  const empty=await events(owner,{user:id(99)});assert.deepEqual(empty,{events:[],has_more:false,next_before_id:null});
  for(const limit of [null,0,-1,101,2147483647])await assert.rejects(events(owner,{limit}),/between 1 and 100/);
  for(const value of [0,-1])await assert.rejects(events(owner,{before:value}),/Before ID/);
  for(const entry of complete)assert.deepEqual(Object.keys(entry).sort(),['action','actor_user_id','details','id','recorded_at','user_id']);
 });
 await check(async()=>{
  for(const sql of ['update account_oversight_audit set action=action','delete from account_oversight_audit','truncate account_oversight_audit'])await assert.rejects(db.exec(sql),/immutable/);
  const snapshot=await audit();
  for(const sql of ["update account_oversight_audit set details='{}'","delete from account_oversight_audit",'truncate account_oversight_audit'])await assert.rejects(as(owner,sql),/permission denied/);
  assert.deepEqual(await audit(),snapshot);
  const privateData=JSON.stringify({roster:await roster(),history:await events(owner,{limit:100}),audit:snapshot});
  assert.doesNotMatch(privateData,/@|FICTIONAL-|AUTH-METADATA-PRIVATE|NEVER-EXPOSE|USER-SUPPLIED-NONCE|encrypted_password|raw_app_meta_data|raw_user_meta_data|password_reset_nonce/);
 });
 await check(async()=>{
  // Audit writes share the original transaction: failure cannot leave a silent password change.
  await db.exec("create function fixture_oversight_fail() returns trigger language plpgsql as $$begin raise exception 'Injected audit failure';end$$;create trigger fixture_oversight_fail before insert on account_oversight_audit for each row execute function fixture_oversight_fail()");
  const before=(await db.query('select encrypted_password from auth.users where id=$1',[staff])).rows[0].encrypted_password;
  await assert.rejects(authWrite('update auth.users set encrypted_password=$1 where id=$2',['FICTIONAL-ROLLED-BACK-HASH',staff]),/Injected audit failure/);
  assert.equal((await db.query('select encrypted_password from auth.users where id=$1',[staff])).rows[0].encrypted_password,before);
  await db.exec('drop trigger fixture_oversight_fail on account_oversight_audit');
 });
 await check(async()=>{
  await db.exec("insert into auth.users(id,email) select gen_random_uuid(),'fixture.invalid' from generate_series(1,996);insert into staff(user_id) select id from auth.users where email='fixture.invalid'");
  await assert.rejects(roster(),/up to 1000/,'oversize roster fails explicitly rather than silently truncating');
 });
 console.log(`PASS: ${checks} private account oversight groups; real owner/MFA/password guards, exclusive UUID, takeover protection, trigger capture, safe fields, immutable history and keyset pagination. Disposable PGlite; live Auth transport and concurrent PostgreSQL sessions are not exercised.`);
}finally{await db.close();}
