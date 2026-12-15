import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {dom} from './helpers/dom-identity.mjs';
import {statusTone} from './helpers/status-ui.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const people=Array.from({length:10},(_,n)=>({user_id:'person-'+n,display_name:'Employee '+n,employee_id:'employee.'+n,role:n?'staff':'owner',department:'sales',active:n!==2,access:['leads'],last_sign_in_at:n?'2026-12-15T09:30:00Z':null,must_change_password:n===1}));
const snapshot={tracking_started_at:'2026-12-15T08:00:00Z',staff:people};
const event=(id,user='person-1')=>({id,user_id:user,actor_user_id:user,action:'signed_in',recorded_at:'2026-12-15T09:30:00Z',details:{}});
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {resolve,promise};};
function fixture(handler){
 const document=dom();document.body.innerHTML='<div data-account-oversight-entry></div>';
 const calls=[],ctx=vm.createContext({document,me:{user_id:'owner',role:'owner'},view:'staff',sessionLoadEpoch:1,workspaceLeaveSequence:1,statusTone,Date,console,
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  client:{rpc:async(name,args)=>{calls.push({name,args});const custom=handler?.(name,args);if(custom!==undefined)return custom;return {data:name==='is_account_oversight_owner'?true:name==='account_oversight_staff'?snapshot:{events:[event(100)],has_more:false,next_before_id:null}};}},
  bindWorkspaceDialogDismiss:dialog=>()=>dialog.close(),showWorkspaceDialog:dialog=>dialog.showModal()
 });
 for(const file of ['staff-access.js','account-oversight.js'])vm.runInContext(read(file),ctx,{filename:file});
 const entry=document.querySelector('[data-account-oversight-entry]');
 return {ctx,entry,document,calls,async open(){await ctx.bindAccountOversightEntry();return entry.querySelector('[data-account-oversight-open]')?.onclick();},select:selector=>document.querySelector(selector)};
}

test('entry and every open require strict server authorization, independent of owner role',async()=>{
 for(const data of [false,null,'true',1]){
  const f=fixture(name=>name==='is_account_oversight_owner'?{data}:undefined);await f.open();
  assert.equal(f.select('[data-account-oversight-open]'),null);assert.deepEqual(f.calls.map(call=>call.name),['is_account_oversight_owner']);
 }
 const f=fixture();await f.open();assert.deepEqual(f.calls.map(call=>call.name),['is_account_oversight_owner','is_account_oversight_owner','account_oversight_staff','account_oversight_events']);
 assert.equal(f.select('[data-account-oversight-dialog]').open,true);
 const revoked=fixture((name)=>name==='is_account_oversight_owner'?{data:revoked.calls.length===1}:undefined);await revoked.open();
 assert.match(revoked.select('[data-oversight-notice]').textContent,/not available/);assert.equal(revoked.calls.some(call=>call.name==='account_oversight_staff'),false);
});

test('failed entry access checks fail closed with a working retry',async()=>{
 let fail=true;const f=fixture(name=>name==='is_account_oversight_owner'?fail?{error:{message:'offline'}}:{data:true}:undefined);
 await f.open();assert.equal(f.select('[data-account-oversight-open]'),null);assert.match(f.entry.textContent,/could not be checked/);
 fail=false;await f.select('[data-account-oversight-retry]').onclick();assert.ok(f.select('[data-account-oversight-open]'));
});

test('late authorization checks do not expose entry controls after session, navigation or DOM replacement',async()=>{
 for(const change of ['session','view','navigation','detached','reload']){
  const pending=deferred(),f=fixture(()=>pending.promise),load=f.ctx.bindAccountOversightEntry();
  if(change==='session')f.ctx.me={...f.ctx.me};else if(change==='view')f.ctx.view='contacts';else if(change==='navigation')f.ctx.workspaceLeaveSequence++;else if(change==='reload')f.ctx.sessionLoadEpoch++;else f.entry.remove();
  pending.resolve({data:true});await load;assert.equal(f.entry.querySelector('button'),null);
 }
});

test('entry remains usable after a cancelled navigation while stale-session clicks do nothing',async()=>{
 const f=fixture();await f.ctx.bindAccountOversightEntry();f.ctx.workspaceLeaveSequence++;
 await f.select('[data-account-oversight-open]').onclick();assert.ok(f.select('[data-account-oversight-dialog]'));
 f.select('[data-account-oversight-dialog]').close();const calls=f.calls.length;f.ctx.me={...f.ctx.me};
 await f.select('[data-account-oversight-open]').onclick();assert.equal(f.calls.length,calls);assert.equal(f.select('[data-account-oversight-dialog]'),null);
});

test('account cards escape all names and IDs, bound the page, and show status without password material',()=>{
 const f=fixture(),row={...people[1],display_name:'<img src=x onerror=bad()>',employee_id:'" autofocus onfocus="bad()',access:['<script>'],password:'SECRET',encrypted_password:'HASH'};
 const state={search:'',staffPage:0},html=f.ctx.accountOversightStaffHtml([row,...people],state);
 assert.doesNotMatch(html,/<img|<script>|SECRET|HASH/);assert.match(html,/&lt;img/);assert.match(html,/&quot; autofocus/);assert.equal((html.match(/class="oversight-person"/g)||[]).length,8);
 assert.match(html,/Password replacement needed/);assert.match(html,/Login disabled/);assert.match(html,/Last sign-in/);
 state.search='employee.9';state.staffPage=9;const searched=f.ctx.accountOversightStaffHtml(people,state);assert.match(searched,/Employee 9/);assert.equal(state.staffPage,0);assert.doesNotMatch(searched,/Employee 1</);
 state.search='absent';assert.match(f.ctx.accountOversightStaffHtml(people,state),/No accounts match/);
});

test('events render only documented action details and retain unlisted account identities',()=>{
 const f=fixture(),html=f.ctx.accountOversightEventsHtml([
  {...event(1,'<unlisted>'),actor_user_id:'<actor>',details:{password:'SECRET',ip:'PRIVATE-IP'}},
  {...event(2),action:'access_changed',details:{field:'areas',before:['leads'],after:['<script>']}},
  {...event(3),action:'access_changed',details:{field:'accounting',before:false,after:true}},
  {...event(4),action:'role_changed',details:{before:'staff',after:'<role>'}}
 ],people);
 assert.doesNotMatch(html,/<unlisted>|<actor>|<script>|<role>|SECRET|PRIVATE-IP/);
 assert.match(html,/Unlisted account · &lt;unlisted&gt;/);assert.match(html,/Unlisted account · &lt;actor&gt;/);assert.match(html,/Sign-in recorded/);assert.match(html,/Accounting disabled → Accounting enabled/);
});

test('staff controls change the actual rendered slice and employee selection requests matching activity',async()=>{
 const f=fixture();await f.open();assert.equal(f.document.querySelectorAll('[data-oversight-person]').length,8);
 f.select('[data-oversight-staff-page="next"]').onclick();assert.equal(f.document.querySelectorAll('[data-oversight-person]').length,2);
 assert.match(f.select('[data-oversight-staff]').textContent,/Employee 9/);
 await f.select('[data-oversight-person="person-9"]').onclick();assert.deepEqual({...f.calls.at(-1).args},{p_user_id:'person-9',p_before_id:null,p_limit:50});
 const search=f.select('[data-oversight-search]');search.value='employee.2';search.oninput({target:search});assert.equal(f.document.querySelectorAll('[data-oversight-person]').length,1);assert.match(f.select('[data-oversight-staff]').textContent,/Employee 2/);
});

test('activity paging uses the returned cursor, replaces the bounded page and resets to latest',async()=>{
 const f=fixture((name,args)=>name==='account_oversight_events'?{data:args.p_before_id?{events:[event(49)],has_more:false,next_before_id:null}:{events:Array.from({length:50},(_,i)=>event(100-i)),has_more:true,next_before_id:51}}:undefined);await f.open();
 assert.equal(f.select('[data-oversight-events]').querySelectorAll('li').length,50);
 await f.select('[data-oversight-older]').onclick();assert.equal(f.calls.at(-1).args.p_before_id,51);assert.equal(f.select('[data-oversight-events]').querySelectorAll('li').length,1);assert.equal(f.select('[data-oversight-older]').disabled,true);
 await f.select('[data-oversight-latest]').onclick();assert.equal(f.calls.at(-1).args.p_before_id,null);assert.equal(f.select('[data-oversight-events]').querySelectorAll('li').length,50);
});

test('filter changes discard prior activity responses and reset paging',async()=>{
 const slow=deferred();let hold=false;
 const f=fixture((name,args)=>name==='account_oversight_events'&&hold?args.p_user_id==='person-1'?slow.promise:{data:{events:[event(88,'person-2')],has_more:false,next_before_id:null}}:undefined);await f.open();hold=true;
 const filter=f.select('[data-oversight-filter]');filter.value='person-1';const pending=filter.onchange({target:filter});filter.value='person-2';await filter.onchange({target:filter});
 slow.resolve({data:{events:[event(89,'person-1')],has_more:true,next_before_id:89}});await pending;
 assert.match(f.select('[data-oversight-events]').textContent,/Employee 2/);assert.doesNotMatch(f.select('[data-oversight-events]').textContent,/Employee 1/);assert.equal(f.select('[data-oversight-older]').disabled,true);assert.equal(f.calls.at(-1).args.p_before_id,null);
});

test('activity errors and malformed cursors stay bounded and retry the same page',async()=>{
 for(const failure of [{error:{message:'private server detail'}},{data:{events:[],has_more:true,next_before_id:80}},{data:{events:Array.from({length:51},(_,i)=>event(i)),has_more:false}}]){
  let fail=true;const f=fixture(name=>name==='account_oversight_events'&&fail?failure:undefined);await f.open();
  assert.match(f.select('[data-oversight-events-status]').textContent,/could not be loaded/);assert.doesNotMatch(f.select('[data-oversight-events-status]').textContent,/private server detail/);assert.equal(f.select('[data-oversight-older]').disabled,true);
  fail=false;await f.select('[data-oversight-event-retry]').onclick();assert.equal(f.select('[data-oversight-event-retry]'),null);assert.match(f.select('[data-oversight-events-status]').textContent,/1 event shown/);
 }
});

test('late roster and activity reads cannot populate a closed dialog or replacement session',async()=>{
 for(const rpc of ['account_oversight_staff','account_oversight_events'])for(const change of ['session','view','navigation','detached','close']){
  const slow=deferred();let requested=false;const f=fixture(name=>name===rpc?(requested=true,slow.promise):undefined),opening=f.open();
  for(let n=0;n<20&&!requested;n++)await Promise.resolve();assert.equal(requested,true);
  const dialog=f.select('[data-account-oversight-dialog]'),before=dialog.innerHTML;
  if(change==='session')f.ctx.me={...f.ctx.me};else if(change==='view')f.ctx.view='contacts';else if(change==='navigation')f.ctx.workspaceLeaveSequence++;else if(change==='close')dialog.close();else f.entry.remove();
  slow.resolve({data:rpc==='account_oversight_staff'?snapshot:{events:[event(300)],has_more:false,next_before_id:null}});await opening;assert.equal(dialog.innerHTML,before);
 }
});

test('snapshot errors offer retry, coverage is explicit and refresh rechecks authorization',async()=>{
 let fail=true;const f=fixture(name=>name==='account_oversight_staff'&&fail?{error:{message:'offline'}}:undefined);await f.open();assert.match(f.select('[data-oversight-notice]').textContent,/could not be loaded/);
 fail=false;await f.select('[data-oversight-retry]').onclick();assert.match(f.select('[data-oversight-content]').textContent,/Activity recording started/);assert.match(f.select('[data-oversight-content]').textContent,/Earlier activity is not included/);assert.match(f.select('[data-oversight-content]').textContent,/does not confirm access to ERP pages/);
 const before=f.calls.length;await f.select('[data-oversight-refresh]').onclick();assert.equal(f.calls[before].name,'is_account_oversight_owner');
});

test('real sign-out clearing removes a populated private dialog and discards its pending response',async()=>{
 const slow=deferred();let hold=false;const f=fixture(name=>hold&&name==='account_oversight_events'?slow.promise:undefined);await f.open();
 const dialog=f.select('[data-account-oversight-dialog]');assert.match(dialog.textContent,/Employee 1/);
 hold=true;const filter=f.select('[data-oversight-filter]');filter.value='person-2';const pending=filter.onchange({target:filter});
 f.document.body.insertAdjacentHTML('beforeend','<nav id="nav"></nav><div id="identity"></div><div id="fields"></div>');
 Object.assign(f.ctx,{organizations:[],contacts:[],products:[],duplicates:new Map(),clearEmployeeNames(){},$:selector=>f.select(selector)});
 vm.runInContext(read('app.js').split('\n').find(line=>line.startsWith('function clear()')),f.ctx);f.ctx.clear();
 assert.equal(f.ctx.me,null);assert.equal(f.select('[data-account-oversight-dialog]'),null);assert.equal(dialog.open,false);
 const cleared=dialog.innerHTML;slow.resolve({data:{events:[event(300)],has_more:false,next_before_id:null}});await pending;
 assert.equal(dialog.innerHTML,cleared);assert.equal(f.select('[data-account-oversight-dialog]'),null);
});

test('authored assets and Staff binding include oversight without a role-based permission grant',()=>{
 assert.match(read('index.src.html'),/href="account-oversight\.css"/);assert.match(read('index.src.html'),/src="account-oversight\.js"/);assert.match(read('employee-login.js'),/data-account-oversight-entry/);assert.match(read('employee-login.js'),/bindAccountOversightEntry\(\)/);
 assert.doesNotMatch(read('account-oversight.js'),/localStorage|sessionStorage|staffAccountsCall|\.from\(|functions\.invoke/);
});
