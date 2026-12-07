import {installNativeFormControls,dispatchFocusout} from './helpers/native-form-controls.mjs';
import {workspacePageHeader} from './helpers/page-header.mjs';
import {installWorkspaceDialogFixture} from './helpers/workspace-dialog-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {dom} from './helpers/dom-identity.mjs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8'),app=read('app.js');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const event={preventDefault(){}},record={user_id:'new-staff',role:'staff',active:true,phone:'',department:'sales',access:['records']};
function fixture(kind='create',actor={user_id:'owner',role:'owner'}){
 const document=dom();installNativeFormControls(document);const proto=Object.getPrototypeOf(document.body),originalMatches=proto.matches;
 proto.matches=function(selector){return selector.split(',').some(part=>originalMatches.call(this,part.trim()));};
 Object.defineProperty(proto,'type',{get(){return this.getAttribute('type')||'';},set(value){this.setAttribute('type',value);},configurable:true});
 Object.defineProperty(proto,'className',{get(){return this.attrs.class||'';},set(value){this.attrs.class=value;},configurable:true});
 Object.defineProperty(proto,'classList',{get(){const node=this;return {add(...values){node.className=[...new Set([...node.className.split(' ').filter(Boolean),...values])].join(' ');},remove(...values){node.className=node.className.split(' ').filter(value=>!values.includes(value)).join(' ');},contains(value){return node.className.split(' ').includes(value);}};},configurable:true});
 proto.prepend=function(node){if(this.children[0]!==node)this.insertBefore(node,this.children[0]||null);};proto.removeAttribute=function(key){delete this.attrs[key];};proto.getBoundingClientRect=()=>({left:40,top:40,bottom:80,width:200,height:40});proto.getClientRects=function(){return this.isConnected?[{}]:[];};proto.reset=function(){for(const input of this.querySelectorAll('input'))input.value='';this.wasReset=true;};
 document.addEventListener=()=>{};document.getElementById=id=>document.querySelector('#'+id);document.documentElement={clientWidth:1200,clientHeight:800};
 document.body.innerHTML='<main id="content"><h1>Staff</h1><div data-staff-directory><input id="search"><div data-staff-save-notice></div></div></main><p id="notice"></p>';
 const $=selector=>document.querySelector(selector),calls=[],timers=new Map();let timer=0,patches=0,loads=0;const directory=$('[data-staff-directory]');directory.staffEpoch=1;directory.staffRows=[];directory.staffRefresh=()=>patches++;directory.staffSaveNotices=new Map();directory.staffUnverified=new Set();
 const state={writeWait:null,writeError:null,readWait:null,readError:null,required:kind==='required'};
 const c=vm.createContext({workspacePageHeader,document,$,busy:false,me:actor,view:'staff',navWhileBusy:null,esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),navigator:{clipboard:{writeText:async()=>{}}},window:{ERP_CONFIG:{staffLoginDomain:'staff.example.invalid'},addEventListener(){}},getComputedStyle:()=>({visibility:'visible'}),setTimeout:(fn,delay)=>{timers.set(++timer,{fn,delay});return timer;},clearTimeout:id=>timers.delete(id),load:async()=>{loads++;},FormData:class{constructor(form){this.form=form;}get(name){return this.form.querySelector(`[name="${name}"]`).value;}},client:{functions:{invoke:async(name,args)=>{calls.push({name,args:structuredClone(args)});if(state.writeWait)return state.writeWait.promise;if(state.writeError)throw Error(state.writeError);return {data:{user_id:'new-staff',employee_id:'test.person',full_name:'Test Person',temporary_password:'FICTIONAL-TEST-ONLY',warnings:[]}};}},auth:{updateUser:async args=>{calls.push({name:'updateUser',args:structuredClone(args)});if(state.writeWait)return state.writeWait.promise;if(state.writeError)throw Error(state.writeError);return {};}},rpc:async(name,args)=>{calls.push({name,args:structuredClone(args)});return {data:{user_id:'new-staff',display_name:'Test Person',name_version:1}};},from:table=>({select(columns){calls.push({table,columns});return this;},eq(key,id){calls.at(-1).eq=[key,id];return this;},single:async()=>{if(state.readWait)return state.readWait.promise;if(state.readError)throw Error(state.readError);return {data:record};}})}});
 const dialogs=installWorkspaceDialogFixture(c);
 vm.runInContext(read('action-feedback.js')+'\n'+app.split('\n').find(line=>line.startsWith('function message('))+'\n'+app.slice(app.indexOf('function friendlyError('),app.indexOf('let editSaving=false;')),c);
 for(const file of ['client-rules.js','employee-names.js','staff-access.js','employee-login.js'])vm.runInContext(read(file),c);c.accessCheckboxes=()=>'';c.checkedAreas=()=>['records'];
 if(kind==='create')c.openStaffOnboarding();else if(kind==='reset')c.openStaffPasswordReset('new-staff','Test Person');else c.openChangePassword({required:state.required});
 const dialog=$('dialog'),form=dialog.querySelector('form'),button=form.querySelector('[type="submit"]'),alert=form.querySelector('[role="alert"]');
 for(const [key,value] of Object.entries(kind==='create'?{fullName:'Test Person',phone:'',role:'staff',department:'sales'}:{password:'Fixture-only-123',confirm:'Fixture-only-123'})){const input=form.querySelector(`[name="${key}"]`);if(input)input.value=value;}
 return {c,dialogs,$,document,directory,dialog,form,button,alert,calls,state,timers,patches:()=>patches,loads:()=>loads,submit:()=>form.onsubmit(event)};
}
for(const kind of ['create','reset','own','required'])test(`${kind} uses actual shared busy feedback, refuses duplicate submission and preserves its final disabled state`,async()=>{
 const f=fixture(kind),wait=deferred();f.state.writeWait=wait;const before=f.button.textContent,pending=f.submit();assert.equal(f.c.busy,true);assert.equal(f.button.getAttribute('aria-busy'),'true');assert.equal(f.button.disabled,true);assert.equal(f.button.textContent,before);assert.equal(f.alert.textContent,'');assert.ok(f.$('.action-feedback-busy'));assert.equal(f.button.classList.contains('action-is-busy'),true);await f.submit();assert.equal(f.calls.length,1);
 wait.resolve(kind==='own'||kind==='required'?{}:{data:{user_id:'new-staff',employee_id:'test.person',full_name:'Test Person',temporary_password:'FICTIONAL-TEST-ONLY'}});await pending;assert.equal(f.c.busy,false);assert.equal(f.button.getAttribute('aria-busy'),null);assert.equal(f.button.disabled,kind==='create'||kind==='reset');assert.equal(f.$('.action-feedback-busy'),null);
 if(kind==='create'||kind==='reset'){assert.equal(f.form.hidden,true);assert.match(f.dialog.textContent,/FICTIONAL-TEST-ONLY/);assert.equal(f.calls.filter(call=>call.name==='staff-accounts').length,1);}else{assert.equal(f.form.wasReset,true);assert.deepEqual(f.calls[0].args,{password:'Fixture-only-123',data:{must_change_password:false}});assert.equal(f.loads(),kind==='required'?1:0);}
 if(kind==='reset')assert.deepEqual(f.calls[0].args.body,{action:'reset',user_id:'new-staff'});
});
for(const kind of ['create','reset','own'])test(`${kind} refuses another action before changing its own button state`,async()=>{
 const f=fixture(kind),wait=deferred(),other=f.document.createElement('button');other.textContent='Another action';f.$('#content').append(other);const running=f.c.run(()=>wait.promise,{origin:other});await f.submit();assert.equal(f.calls.length,0);assert.equal(f.button.disabled,false);assert.match(f.alert.textContent,/Another action is still running/);assert.equal(f.dialog.open,true);wait.resolve();await running;
});
test('form failures release the shared lock without losing inputs or caller-owned recovery state',async()=>{
 for(const kind of ['create','reset','own']){const f=fixture(kind);f.state.writeError='Fixture rejected';await f.submit();assert.equal(f.c.busy,false);assert.equal(f.button.disabled,false);assert.equal(f.form.hidden,false);assert.match(f.alert.textContent,/Fixture rejected/);assert.equal(f.calls.length,1);if(kind==='create')assert.equal(f.form.elements.fullName.value,'Test Person');if(kind==='own')assert.equal(f.form.elements.password.value,'Fixture-only-123');}
});
test('replacement actors and detached dialogs suppress late credential or password success and error state',async()=>{
 for(const kind of ['create','reset','own','required'])for(const change of ['actor','detach'])for(const failed of [false,true]){const f=fixture(kind),wait=deferred();f.state.writeWait=wait;const pending=f.submit();if(change==='actor')f.c.me={...f.c.me};else f.dialog.remove();const text=f.alert.textContent;if(failed)wait.reject(Error('Old failure'));else wait.resolve(kind==='own'||kind==='required'?{}:{data:{temporary_password:'STALE-CREDENTIAL',full_name:'Old Person',employee_id:'old.person'}});await pending;assert.equal(f.alert.textContent,text);assert.equal(f.form.wasReset,undefined);assert.equal(f.loads(),0);assert.doesNotMatch(f.dialog.textContent,/STALE-CREDENTIAL|Old failure/);assert.equal(f.c.busy,false);}
});
test('created employee read recovery uses the shared lock while retaining credentials and never calls Create again',async()=>{
 const f=fixture();f.state.readError='Offline';await f.submit();const retry=f.$('[data-created-staff-retry]'),wait=deferred();f.state.readError=null;f.state.readWait=wait;const pending=retry.onclick();assert.equal(f.c.busy,true);assert.equal(retry.getAttribute('aria-busy'),'true');assert.equal(f.button.disabled,true);assert.match(f.dialog.textContent,/FICTIONAL-TEST-ONLY/);await retry.onclick();assert.equal(f.calls.filter(call=>call.name==='staff-accounts').length,1);wait.resolve({data:record});await pending;assert.equal(f.patches(),1);assert.equal(f.c.busy,false);assert.equal(f.button.disabled,true);assert.equal(f.calls.filter(call=>call.table==='staff').length,2);
});
test('staff saved-read recovery buttons enter shared run and preserve the current handler guards',async()=>{
 const f=fixture('own'),wait=deferred();let reads=0;f.directory.staffSaveNotices.set('one',{text:'Saved; read failed',error:true,retry:async()=>{reads++;await wait.promise;}});f.c.staffRefreshNotices(f.directory);const retry=f.$('[data-staff-retry]'),pending=retry.onclick();assert.equal(f.c.busy,true);assert.equal(retry.getAttribute('aria-busy'),'true');await retry.onclick();assert.equal(reads,1);wait.resolve();await pending;assert.equal(f.c.busy,false);assert.equal(retry.disabled,false);
});
test('membership saved-read retry refuses global busy before disabling and never replays its writer',async()=>{
 const f=fixture('own');f.dialog.remove();const form=f.document.createElement('form');form.innerHTML='<input name="email" value="person@example.invalid"><input name="locked" value="retained" disabled><select name="role"></select><select name="active"></select><button type="submit">Save membership</button>';form.elements.role.value='staff';form.elements.active.value='true';f.$('#content').append(form);f.state.readError='Offline';await f.c.run(()=>f.c.saveStaffMembership(form),{origin:form.querySelector('button')});const retry=form.querySelector('[data-staff-membership-retry]');assert.ok(retry);const wait=deferred(),busy=f.c.run(()=>wait.promise);await retry.onclick();assert.equal(retry.disabled,false);assert.equal(f.calls.filter(call=>call.name==='manage_staff_email').length,1);wait.resolve();await busy;
 f.state.readError=null;const pending=retry.onclick();assert.equal(f.c.busy,true);assert.equal(retry.disabled,true);await pending;assert.equal(f.c.busy,false);assert.equal(form.querySelector('[type="submit"]').disabled,false);assert.equal(form.staffSavePending,false);assert.equal(form.elements.locked.disabled,true);assert.equal(form.elements.email.disabled,false);assert.equal(f.calls.filter(call=>call.name==='manage_staff_email').length,1);
});
for(const kind of ['create','reset','own','required'])test(`${kind} shares dialog sizing and blocks dismissal during writes`,async()=>{
 const f=fixture(kind),binding=f.dialogs.bindings.get(f.dialog),wait=deferred();assert.equal(f.dialogs.opened[0].size,kind==='create'?'large':'small');assert.equal(f.dialogs.opened[0].trigger,f.document.body);assert.equal(binding.isDirty(),kind==='create'||kind==='own'||kind==='required');
 f.state.writeWait=wait;const pending=f.submit();assert.equal(binding.isBusy(),true);assert.equal(await f.dialog.querySelector('[data-close]').onclick(),false);assert.equal(f.dialog.isConnected,true);assert.equal(f.dialogs.closeCalls,0);
 wait.resolve(kind==='own'||kind==='required'?{}:{data:{user_id:'new-staff',employee_id:'test.person',full_name:'Test Person',temporary_password:'FICTIONAL-TEST-ONLY'}});await pending;
 if(kind!=='required'){assert.equal(binding.isBusy(),false);assert.equal(binding.isDirty(),false);const close=f.dialog.querySelector('[data-step="done"] [data-close]')||f.dialog.querySelector('[data-close]');await close.onclick();assert.equal(f.dialog.isConnected,false);}
});
for(const kind of ['create','own'])test(`${kind} protects unsaved and rejected values until discard is accepted`,async()=>{
 const f=fixture(kind),close=f.dialog.querySelector('[data-close]'),binding=f.dialogs.bindings.get(f.dialog);assert.equal(await close.onclick(),false);assert.equal(f.calls.length,0);
 f.state.writeError='Rejected';await f.submit();assert.equal(binding.isDirty(),true);assert.equal(await close.onclick(),false);assert.equal(f.dialog.isConnected,true);
 const wait=deferred();f.dialogs.discard=true;f.dialogs.wait=wait;const pending=close.onclick();assert.equal(f.dialog.isConnected,true);wait.resolve(true);await pending;assert.equal(f.dialog.isConnected,false);assert.equal(f.calls.length,1);
});
test('password dirty checks never serialize password fields into a form snapshot',()=>{
 const f=fixture('own');f.c.workspaceFormSnapshot=()=>assert.fail('Passwords do not need a serialized snapshot');assert.equal(f.dialogs.bindings.get(f.dialog).isDirty(),true);f.form.reset();assert.equal(f.dialogs.bindings.get(f.dialog).isDirty(),false);
});
for(const change of ['none','actor','route','cancelled-exit'])test(`required password waits for exit and verifies ${change} before loading`,async()=>{
 const f=fixture('required'),wait=deferred();f.dialogs.wait=wait;assert.equal(f.dialog.querySelector('[data-close]').hidden,true);assert.equal(await f.dialog.querySelector('[data-close]').onclick(),false);const pending=f.submit();await new Promise(setImmediate);assert.equal(f.dialogs.closeCalls,1);assert.equal(f.loads(),0);assert.equal(f.form.elements.password.value,'');assert.equal(f.dialog.isConnected,true);
 if(change==='actor')f.c.me={...f.c.me};if(change==='route')f.c.view='personal';wait.resolve(change!=='cancelled-exit');await pending;assert.equal(f.loads(),change==='none'?1:0);assert.equal(f.calls.filter(call=>call.name==='updateUser').length,1);
});

const fieldProblem=control=>control.closest('label').querySelector('.field-error')?.textContent||'';
const change=(form,control=form.elements.role||form.elements.password)=>{for(const {fn}of form.events.change||[])fn.call(form,{target:control});};
for(const kind of ['create','own','required'])test(`${kind} starts with a top summary and shows only departed invalid fields`,()=>{
 const f=fixture(kind),control=f.form.elements[kind==='create'?'fullName':'password'];assert.equal(f.form.noValidate,true);assert.equal(f.alert.textContent,'');assert.ok(f.form.children.indexOf(f.alert)<f.form.children.indexOf(control.closest('label')));assert.equal(f.form.querySelector('.field-error'),null);
 control.value='';f.button.focus();dispatchFocusout(control);assert.equal(f.alert.textContent,'1 field needs attention');assert.equal(control.getAttribute('aria-invalid'),'true');assert.match(fieldProblem(control),kind==='create'?/Complete/:/at least 8/);assert.equal(f.document.activeElement,f.button);assert.equal(f.calls.length,0);
 control.value=kind==='create'?'Test Person':'Fixture-only-123';dispatchFocusout(control);assert.equal(f.alert.textContent,'');assert.equal(control.getAttribute('aria-invalid'),null);assert.equal(control.getAttribute('aria-describedby'),null);
});
test('onboarding submit counts native and existing domain errors and focuses the first control in DOM order',async()=>{
 const f=fixture(),{fullName,phone,role,department}=f.form.elements;fullName.value='';phone.value='no country code';role.value='head';department.value='';department.focus();dispatchFocusout(department);assert.equal(f.alert.textContent,'1 field needs attention');assert.match(fieldProblem(department),/department this head/);assert.equal(phone.getAttribute('aria-invalid'),null);
 await f.submit();assert.equal(f.alert.textContent,'3 fields need attention');assert.equal(f.document.activeElement,fullName);assert.equal(fullName.scrolledIntoView.block,'center');assert.equal(f.calls.length,0);assert.equal(f.button.disabled,false);assert.match(fieldProblem(phone),/country code/);
 fullName.value='A';dispatchFocusout(fullName);assert.match(fieldProblem(fullName),/at least 2/);fullName.value='  Test   Person  ';phone.value=' +255 (712) 345678 ';department.value='sales';dispatchFocusout(department);assert.equal(f.alert.textContent,'');await f.submit();assert.equal(f.calls.filter(c=>c.name==='staff-accounts').length,1);assert.deepEqual(f.calls[0].args.body,{action:'create',full_name:'Test Person',phone:'+255 (712) 345678',role:'head',department:'sales',access:['records']});
});
test('role changes recalculate a departed department error without changing untouched fields',()=>{
 const f=fixture(),{role,department}=f.form.elements;role.value='head';department.value='';dispatchFocusout(department);assert.equal(f.alert.textContent,'1 field needs attention');role.value='staff';change(f.form);assert.equal(f.alert.textContent,'');assert.equal(department.getAttribute('aria-invalid'),null);role.value='head';change(f.form);assert.equal(f.alert.textContent,'1 field needs attention');department.value='sales';change(f.form);assert.equal(f.alert.textContent,'');
});
test('department heads retain their own role and department in the exact create payload',async()=>{
 const f=fixture('create',{user_id:'head',role:'head',department:'sales'});assert.equal(f.form.elements.role,null);assert.equal(f.form.elements.department,null);await f.submit();assert.deepEqual(f.calls[0].args.body,{action:'create',full_name:'Test Person',phone:'',role:'staff',department:'sales',access:['records']});
});
for(const [phone,valid]of [['',true],[' +255712345678 ',true],['+1 (234) 567-8901',true],['123456789',false],['+1234567',false],['+12345678',true],['+123456789012345678901',true],['+1234567890123456789012',false],['+255abc1234',false]])test(`onboarding preserves the phone rule for ${JSON.stringify(phone)}`,()=>{
 const f=fixture(),control=f.form.elements.phone;control.value=phone;dispatchFocusout(control);assert.equal(!!fieldProblem(control),!valid);assert.equal(f.calls.length,0);
});
test('native field validity and length limits remain gates with literal inline text',async()=>{
 const f=fixture(),control=f.form.elements.fullName;control.value='x'.repeat(121);await f.submit();assert.equal(f.calls.length,0);assert.match(fieldProblem(control),/120/);control.value='Test Person';control.setCustomValidity('Fixture <img src=x> is invalid');dispatchFocusout(control);assert.match(fieldProblem(control),/<img src=x>/);assert.equal(control.closest('label').querySelector('img'),null);assert.equal(f.alert.textContent,'1 field needs attention');control.setCustomValidity('');dispatchFocusout(control);assert.equal(f.alert.textContent,'');
});
for(const kind of ['own','required'])test(`${kind} maps password mismatch to confirmation and updates departed dependencies without moving focus`,async()=>{
 const f=fixture(kind),{password,confirm}=f.form.elements;confirm.value='Different-123';confirm.setAttribute('aria-describedby','password-help');f.button.focus();dispatchFocusout(confirm);assert.match(fieldProblem(confirm),/do not match/);assert.equal(password.getAttribute('aria-invalid'),null);assert.equal(f.alert.textContent,'1 field needs attention');assert.equal(f.document.activeElement,f.button);
 password.value='Different-123';dispatchFocusout(password,confirm);assert.equal(f.alert.textContent,'');assert.equal(confirm.getAttribute('aria-describedby'),'password-help');password.value='Fixture-only-123';dispatchFocusout(password,confirm);assert.equal(f.alert.textContent,'1 field needs attention');await f.submit();assert.equal(f.document.activeElement,confirm);assert.equal(f.calls.length,0);confirm.value=password.value;dispatchFocusout(confirm);assert.equal(f.alert.textContent,'');await f.submit();assert.equal(f.calls.filter(call=>call.name==='updateUser').length,1);assert.equal(f.calls[0].args.password,'Fixture-only-123');assert.equal(f.loads(),kind==='required'?1:0);
});
for(const [password,valid]of [['1234567',false],['12345678',true],['x'.repeat(72),true],['x'.repeat(73),false],['        ',true],[' aBc123 ',true],[' aBc12 ',false]])test(`password validation preserves exact raw length ${password.length}, whitespace ${password.trim().length!==password.length}`,async()=>{
 const f=fixture('own');f.form.elements.password.value=f.form.elements.confirm.value=password;await f.submit();assert.equal(f.calls.length,valid?1:0);if(valid)assert.equal(f.calls[0].args.password,password);else{assert.equal(f.alert.textContent,'2 fields need attention');assert.equal(f.document.activeElement,f.form.elements.password);assert.equal(f.form.elements.password.value,password);}
});
test('valid-length passwords still respect native custom validity without reflecting password content',async()=>{
 const f=fixture('own'),control=f.form.elements.password;control.setCustomValidity('Fixture policy error');await f.submit();assert.equal(f.calls.length,0);assert.match(fieldProblem(control),/Fixture policy error/);assert.doesNotMatch(f.dialog.textContent,/Fixture-only-123/);assert.equal(f.document.activeElement,control);control.setCustomValidity('');dispatchFocusout(control);assert.equal(f.alert.textContent,'');
});
for(const kind of ['create','own','required'])test(`${kind} suppresses stale blur, change, and submission callbacks`,async()=>{
 for(const stale of ['actor','route','detach',...(kind==='create'?['role']:[])]){const f=fixture(kind),control=f.form.elements[kind==='create'?'fullName':'password'];control.value='';if(stale==='actor')f.c.me={...f.c.me};if(stale==='route')f.c.view='personal';if(stale==='detach')f.dialog.remove();if(stale==='role')f.c.me.role='staff';dispatchFocusout(control);change(f.form);await f.submit();assert.equal(f.alert.textContent,'');assert.equal(f.form.querySelector('.field-error'),null);assert.equal(f.calls.length,0);}
});
for(const kind of ['create','own','required'])test(`${kind} keeps validation quiet during a pending write and preserves writer locks`,async()=>{
 const f=fixture(kind),wait=deferred();f.state.writeWait=wait;const pending=f.submit(),control=f.form.elements[kind==='create'?'fullName':'password'];control.value='';dispatchFocusout(control);change(f.form);await f.submit();assert.equal(f.alert.textContent,'');assert.equal(f.form.querySelector('.field-error'),null);assert.equal(f.calls.length,1);assert.equal(f.button.disabled,true);assert.equal(await f.dialog.querySelector('[data-close]').onclick(),false);
 wait.reject(Error('Fixture rejected'));await pending;assert.equal(f.button.disabled,false);assert.match(f.alert.textContent,/Fixture rejected/);assert.equal(control.value,'');
});
test('hidden completed onboarding cannot replace its final feedback with validation or replay creation',async()=>{
 const f=fixture();await f.submit();const control=f.form.elements.fullName;f.alert.textContent='Retained completed feedback';control.value='';dispatchFocusout(control);change(f.form);await f.submit();assert.equal(f.alert.textContent,'Retained completed feedback');assert.equal(f.form.querySelector('.field-error'),null);assert.equal(f.form.hidden,true);assert.equal(f.button.disabled,true);assert.equal(f.calls.filter(call=>call.name==='staff-accounts').length,1);
});
for(const kind of ['create','own','required'])test(`${kind} keeps action layout stable from empty-field change and focusout until submit validates`,async()=>{
 const f=fixture(kind),control=f.form.elements[kind==='create'?'fullName':'password'];control.value='';if(kind!=='create')f.form.elements.confirm.value='';const before=f.form.innerHTML;f.button.focus();change(f.form,control);dispatchFocusout(control,f.button);assert.equal(f.form.innerHTML,before);assert.equal(f.alert.textContent,'');assert.equal(f.calls.length,0);assert.equal(f.document.activeElement,f.button);
 await f.submit();assert.equal(f.alert.textContent,kind==='create'?'1 field needs attention':'2 fields need attention');assert.equal(f.document.activeElement,control);assert.equal(f.calls.length,0);
});
for(const kind of ['create','own','required'])test(`${kind} retains corrected-field feedback through change then focusout to Save and writes once on submit`,async()=>{
 const f=fixture(kind),control=f.form.elements[kind==='create'?'fullName':'confirm'];control.value='';dispatchFocusout(control);const error=control.closest('label').querySelector('.field-error'),before=f.form.innerHTML;control.value=kind==='create'?'Test Person':'Fixture-only-123';f.button.focus();change(f.form,control);dispatchFocusout(control,f.button);assert.equal(f.form.innerHTML,before);assert.equal(control.closest('label').querySelector('.field-error'),error);assert.equal(f.alert.textContent,'1 field needs attention');assert.equal(f.calls.length,0);
 await f.submit();assert.equal(f.calls.filter(call=>call.name===(kind==='create'?'staff-accounts':'updateUser')).length,1);assert.equal(f.form.querySelector('.field-error'),null);assert.equal(f.loads(),kind==='required'?1:0);
});
for(const kind of ['create','own','required'])test(`${kind} leaves Cancel and external actions in place while ordinary field departure still validates`,async()=>{
 const f=fixture(kind),control=f.form.elements[kind==='create'?'fullName':'confirm'];control.value='';dispatchFocusout(control);control.value=kind==='create'?'Test Person':'Fixture-only-123';const before=f.form.innerHTML,cancel=f.dialog.querySelector('[data-close]'),external=f.document.createElement('button');f.document.body.append(external);change(f.form,control);dispatchFocusout(control,cancel);assert.equal(f.form.innerHTML,before);assert.equal(await cancel.onclick(),false);dispatchFocusout(control,external);assert.equal(f.form.innerHTML,before);assert.equal(f.calls.length,0);
 dispatchFocusout(control,f.form.elements[kind==='create'?'phone':'password']);assert.equal(f.alert.textContent,'');assert.equal(f.form.querySelector('.field-error'),null);
});

test('required password change permits confirmed local sign-out and retains the gate on failure',async()=>{
 for(const failed of [true,false]){
  const f=fixture('required'),calls=[];let signedOut=false;
  f.c.client.auth.signOut=async options=>{calls.push(options.scope);return failed?{error:Error('Offline')}:{error:null};};
  f.c.login=()=>{signedOut=true;};await f.dialog.querySelector('[data-password-signout]').onclick();
  assert.deepEqual(calls,['local']);assert.equal(signedOut,!failed);assert.equal(f.loads(),0);
  if(failed){assert.match(f.alert.textContent,/Could not sign out/);assert.equal(await f.dialog.querySelector('[data-close]').onclick(),false);}
 }
});

test('checklist import previews the selected file, cancels and applies once only on request',async()=>{
 const f=fixture('own'),target=f.document.createElement('section');f.document.body.append(target);
 target.innerHTML='<input id="checklistImport"><p id="checklistPreview"></p><div id="checklistActions" hidden><button id="checklistApply"></button><button id="checklistCancel"></button></div>';
 const bind=app.slice(app.indexOf('function bindChecklistImport('),app.indexOf('async function staff()'));vm.runInContext(bind,f.c);
 const input=target.querySelector('input'),status=target.querySelector('#checklistPreview'),apply=target.querySelector('#checklistApply'),cancel=target.querySelector('#checklistCancel');
 const calls=[];f.c.run=fn=>fn();f.c.client.rpc=async(name,args)=>{calls.push({name,args});return {};};
 f.c.bindChecklistImport(target,()=>true);
 const slow=deferred();input.files=[{name:'old.json',text:()=>slow.promise}];const earlier=input.onchange();
 input.files=[{name:'test <fixture>.json',text:async()=>'[{},{}]'}];await input.onchange();slow.resolve('[]');await earlier;
 assert.match(status.textContent,/test <fixture>.json · 2 checklist records/);assert.equal(calls.length,0);
 cancel.onclick();assert.equal(calls.length,0);await apply.onclick();assert.equal(calls.length,0);
 await input.onchange();await apply.onclick();await apply.onclick();assert.equal(calls.length,1);assert.equal(calls[0].name,'import_checklist');assert.equal(calls[0].args.p_rows.length,2);assert.match(status.textContent,/Imported 2/);
});
