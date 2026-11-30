import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE);
const db=new PGlite();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [staff,peer,owner,noAccess,disabled,branch,otherBranch,contact]=[1,2,3,4,5,10,11,20].map(id);
const migration=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const as=(actor,mfa='aal2')=>db.query("select set_config('test.actor',$1,false),set_config('test.aal',$2,false)",[actor,mfa]);
const save=(call,version,data)=>db.query('select public.save_staff_call($1,$2,$3::jsonb) id',[call,version,JSON.stringify(data)]).then(r=>r.rows[0].id);
const convert=(call,subject='Reagent quote')=>db.query('select public.convert_staff_call_to_lead($1,$2) id',[call,subject]).then(r=>r.rows[0].id);
const getCall=call=>db.query('select * from public.staff_calls where id=$1',[call]).then(r=>r.rows[0]);
const data={direction:'inbound',outcome:'answered',occurred_at:'2026-11-30T08:00:00+03:00',
 work_line:'Reception',remote_number:'+255 712 345 678',caller_name:'Test caller',note:'Requested a quote.'};

await db.exec(`
 create role anon; create role authenticated; create role service_role; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
 create table public.staff(user_id uuid primary key,role text,active boolean,access text[]);
 create function public.inventory_active_staff() returns boolean language sql stable security definer as $$
  select exists(select 1 from public.staff where user_id=auth.uid() and active) and current_setting('test.aal',true)='aal2'$$;
 create function public.inventory_owner() returns boolean language sql stable security definer as $$
  select public.inventory_active_staff() and exists(select 1 from public.staff where user_id=auth.uid() and role='owner')$$;
 create function public.has_access(area text) returns boolean language sql stable security definer as $$
  select public.inventory_active_staff() and exists(select 1 from public.staff where user_id=auth.uid() and (role='owner' or area=any(access)))$$;
 create function public.require_access(area text) returns void language plpgsql as $$begin
  if public.has_access(area) is not true then raise exception 'Access required' using errcode='42501'; end if; end$$;
 create table public.organizations(id uuid primary key,deleted_at timestamptz);
 create table public.contacts(id uuid primary key,organization_id uuid,deleted_at timestamptz);
 create table public.sales_proformas(id uuid primary key,organization_id uuid,deleted_at timestamptz);
 create table public.work_assignments(id uuid primary key);
`);
for(const [user,role,active,areas] of [[staff,'staff',true,['leads']],[peer,'staff',true,['leads']],
 [owner,'owner',true,[]],[noAccess,'staff',true,[]],[disabled,'staff',false,['leads']]]){
 await db.query('insert into auth.users values($1)',[user]);
 await db.query('insert into public.staff values($1,$2,$3,$4)',[user,role,active,areas]);
}
await db.query('insert into public.organizations values($1,null),($2,null)',[branch,otherBranch]);
await db.query('insert into public.contacts values($1,$2,null)',[contact,branch]);
await db.exec(migration('202609300042_sales_leads.sql'));
await db.exec(migration('202610070069_lead_spoke_to_and_handover.sql'));
await db.exec(migration('202611300171_staff_call_register.sql'));

const {rows:[privileges]}=await db.query(`select
 has_table_privilege('authenticated','public.staff_calls','INSERT,UPDATE,DELETE,TRUNCATE') direct_writes,
 has_function_privilege('anon','public.save_staff_call(uuid,integer,jsonb)','execute') anon_save,
 has_function_privilege('service_role','public.convert_staff_call_to_lead(uuid,text)','execute') service_convert`);
assert.deepEqual(privileges,{direct_writes:false,anon_save:false,service_convert:false});
await db.exec('set role authenticated');
await as(staff);
const answered=id(100), missed=id(101),returned=id(102);
assert.equal(await save(answered,0,data),answered);
let row=await getCall(answered);
assert.equal(row.recorded_by,staff);assert.equal(row.handled_by,staff);assert.equal(row.remote_digits,'255712345678');
assert.equal(await save(answered,0,data),answered);
await assert.rejects(save(answered,0,{...data,note:'Different request'}),/changed/);
const corrected={...data,note:'Reagent inquiry'};
assert.equal(await save(answered,1,corrected),answered);
assert.equal(await save(answered,1,corrected),answered);
assert.equal((await getCall(answered)).version,2);
await assert.rejects(save(id(110),0,{...data,recorded_by:peer}),/editable/);
await assert.rejects(save(id(110),0,{...data,direction:'outbound',remote_number:''}),/phone number/);
await assert.rejects(save(id(110),0,{...data,outcome:'attempted'}),/outcome/);
await assert.rejects(save(id(110),0,{...data,remote_number:'12cats3456'}),/phone number/);
await assert.rejects(save(id(110),0,{...data,organization_id:otherBranch,contact_id:contact}),/contact from/);
await assert.rejects(save(id(110),0,{...data,occurred_at:'infinity'}),/time the call/);
const incoming={...data,outcome:'missed',organization_id:branch,contact_id:contact,remote_number:''};
await save(missed,0,incoming);
assert.equal((await getCall(missed)).handled_by,null);
await assert.rejects(convert(missed),/Only an answered/);
await as(peer);
assert.equal((await getCall(missed)).recorded_by,staff);
await assert.rejects(save(missed,1,{...incoming,note:'Changed'}),/Only the employee/);
await assert.rejects(convert(answered),/Only the employee/);
const callback={...data,direction:'outbound',outcome:'no_answer',occurred_at:'2026-11-30T09:00:00+03:00',callback_to_id:missed,organization_id:branch};
await assert.rejects(save(returned,0,{...callback,organization_id:otherBranch}),/earlier missed/);
await assert.rejects(save(returned,0,{...callback,occurred_at:'2026-11-30T07:00:00+03:00'}),/earlier missed/);
await assert.rejects(save(returned,0,{...callback,callback_to_id:returned}),/earlier missed/);
await assert.rejects(save(returned,0,{...callback,organization_id:null}),/earlier missed/);
await save(returned,0,callback);
await save(id(103),0,{...callback,outcome:'attempted'});
assert.equal((await getCall(missed)).outcome,'missed');assert.equal((await getCall(returned)).handled_by,peer);
await assert.rejects(convert(returned),/Only an answered/);
await as(owner);
await assert.rejects(save(missed,1,{...incoming,outcome:'answered'}),/disconnect a recorded callback/);
await save(missed,1,{...incoming,note:'Reception log checked'});
row=await getCall(missed);
assert.equal(row.recorded_by,staff);assert.equal(row.updated_by,owner);assert.equal(row.handled_by,null);
await assert.rejects(convert(answered,' '),/sales inquiry/);
assert.equal((await getCall(answered)).lead_id,null);
const linked=await convert(answered);
assert.equal(await convert(answered),linked);
row=await getCall(answered);
assert.equal(row.lead_id,linked);assert.equal(row.converted_by,owner);assert.equal(row.version,3);
assert.equal(row.handled_by,staff);assert.ok(row.converted_at);
assert.deepEqual((await db.query('select stage,source,caller_phone,details,owner_user_id from public.sales_leads')).rows,
 [{stage:'lead',source:'phone',caller_phone:data.remote_number,details:corrected.note,owner_user_id:owner}]);
assert.deepEqual((await db.query('select action,actor_user_id from public.sales_lead_events')).rows,[{action:'create',actor_user_id:owner}]);
await assert.rejects(save(answered,3,{...data,note:'Changed after conversion'}),/already been converted/);
await save(id(104),0,{...data,caller_name:'',remote_number:''});
await assert.rejects(convert(id(104)),/caller’s name and number/);
const withheld=id(105);
await save(withheld,0,{...incoming,outcome:'answered',caller_name:''});
await db.exec(`reset role;
 create function test_link_failure() returns trigger language plpgsql as $$begin raise exception 'Simulated link failure';end$$;
 create trigger test_link_failure before update of lead_id on public.staff_calls for each row execute function test_link_failure();
 set role authenticated;`);
await assert.rejects(convert(withheld),/Simulated link failure/);
assert.equal((await getCall(withheld)).lead_id,null);
assert.equal((await db.query('select count(*)::int n from public.sales_leads')).rows[0].n,1);
assert.equal((await db.query('select count(*)::int n from public.sales_lead_events')).rows[0].n,1);
await db.exec('reset role;drop trigger test_link_failure on public.staff_calls;set role authenticated');
const knownLead=await convert(withheld);
assert.deepEqual((await db.query('select organization_id,contact_id,caller_phone from public.sales_leads where id=$1',[knownLead])).rows,
 [{organization_id:branch,contact_id:contact,caller_phone:''}]);
for(const [user,aal] of [[staff,'aal1'],[disabled,'aal2'],[noAccess,'aal2']]){
 await as(user,aal);
 assert.equal(await getCall(missed),undefined);
 await assert.rejects(save(id(110),0,data),/Access required/);
 await assert.rejects(convert(answered),/Access required/);
}
await as(staff);
await assert.rejects(db.query("update public.staff_calls set note='Changed' where id=$1",[missed]),/permission denied/);
await db.close();
console.log('PASS staff call register access, attribution, retries, corrections, callbacks and atomic lead conversion');
