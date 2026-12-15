import {installDisclosureMotion} from './helpers/disclosure-motion.mjs';
import {workspacePageHeader} from './helpers/page-header.mjs';
import {statusTone} from './helpers/status-ui.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const event={preventDefault(){}};
// Actual task create/reassign/close callbacks with DOM identity; native focus/layout are separate browser checks.
function dom(){
 const decode=s=>String(s).replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&amp;','&');let document;
 const dataName=key=>'data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
 class Node{
  constructor(tag='',attrs={}){this.tag=tag;this.attrs=attrs;this.children=[];this.parentElement=null;this.events={};this.classList={toggle:(key,on)=>{const names=new Set((this.attrs.class||'').split(' ').filter(Boolean));if(on)names.add(key);else names.delete(key);this.attrs.class=[...names].join(' ');}};this._text='';this.disabled='disabled'in attrs;this.hidden='hidden'in attrs;this.value=attrs.value||'';this.selectionStart=this.selectionEnd=0;this.scrollLeft=0;this.open='open'in attrs;this.dataset=new Proxy({},{get:(_,key)=>this.attrs[dataName(key)],set:(_,key,value)=>(this.attrs[dataName(key)]=value,true),ownKeys:()=>Object.keys(this.attrs).filter(key=>key.startsWith('data-')).map(key=>key.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})});}
  get organization(){return this.elements.organization;}get date(){return this.elements.date;}get amount(){return this.elements.amount;}get method(){return this.elements.method;}get deposit(){return this.elements.deposit;}get reference(){return this.elements.reference;}get memo(){return this.elements.memo;}get reason(){return this.elements.reason;}
  get className(){return this.attrs.class||'';}set className(value){this.attrs.class=value;}get id(){return this.attrs.id;}get isConnected(){return this===document.body||!!this.parentElement?.isConnected;}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}set textContent(value){this.replaceChildren();this._text=String(value);}
  set innerHTML(value){this.replaceChildren(...parse(value));}get innerHTML(){return this._text+this.children.map(child=>child.outerHTML).join('');}
  get outerHTML(){return this.tag?`<${this.tag}${Object.entries(this.attrs).map(([key,value])=>` ${key}="${value}"`).join('')}>${this.innerHTML}</${this.tag}>`:this._text;}
  get nextElementSibling(){const rows=this.parentElement?.children.filter(node=>node.tag)||[];return rows[rows.indexOf(this)+1]||null;}
  showModal(){this.open=true;this.attrs.open='';}close(){this.open=false;delete this.attrs.open;this.emit('close');}
  get firstElementChild(){return this.children.find(node=>node.tag)||null;}
  setAttribute(key,value){this.attrs[key]=value;}getAttribute(key){return this.attrs[key]??null;}
  contains(node){return this===node||this.children.some(child=>child.contains(node));}
  matches(selector){
   let no=true;selector=selector.replace(/:not\(([^)]+)\)/g,(_,negative)=>{if(this.matches(negative))no=false;return '';});if(!no)return false;
   if(selector===':disabled')return this.disabled;
   const attrs=[...selector.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];if(attrs.some(([,key,value])=>!(key in this.attrs)||value!==undefined&&this.attrs[key]!==value))return false;
   selector=selector.replace(/\[[^\]]+\]/g,'');const id=selector.match(/#([\w-]+)/)?.[1],klass=selector.match(/\.([\w-]+)/)?.[1],tag=selector.match(/^[a-z]+/)?.[0];return (!id||this.id===id)&&(!klass||(this.attrs.class||'').split(' ').includes(klass))&&(!tag||this.tag===tag);
  }
  closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector)||null;}
  querySelectorAll(selector){const out=[],selectors=selector.split(',').map(value=>value.trim());const visit=node=>{for(const child of node.children){if(child.tag&&selectors.some(value=>{const parts=value.split(/\s+/);return child.matches(parts.at(-1))&&(parts.length===1||child.parentElement?.closest(parts.slice(0,-1).join(' ')));}))out.push(child);visit(child);}};visit(this);return out;}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  prepend(...nodes){for(const node of [...nodes].reverse())this.insertBefore(node,this.children[0]||null);}
  scrollIntoView(){}reportValidity(){return true;}
  append(...nodes){for(const node of nodes)this.insertBefore(node,null);}
  insertBefore(node,before){node.remove();const at=before?this.children.indexOf(before):this.children.length;assert.notEqual(at,-1);this.children.splice(at,0,node);node.parentElement=this;}
  replaceChildren(...nodes){for(const node of [...this.children])node.remove();this._text='';this.append(...nodes);}
  replaceWith(node){const parent=this.parentElement;assert.ok(parent,'Replacement requires an attached old node');parent.insertBefore(node,this);this.remove();}
  remove(){if(!this.parentElement)return;if(this.isConnected&&this.contains(document.activeElement))document.activeElement=document.body;const parent=this.parentElement;parent.children.splice(parent.children.indexOf(this),1);this.parentElement=null;}
  insertAdjacentHTML(position,html){if(position==='afterbegin'){for(const node of parse(html).reverse())this.insertBefore(node,this.children[0]||null);}else{assert.equal(position,'beforeend');this.append(...parse(html));}}
  after(node){this.parentElement.insertBefore(node,this.nextElementSibling);}
  addEventListener(name,fn,options){(this.events[name]??=[]).push({fn,once:!!options?.once});}
  emit(name){for(const event of [...(this.events[name]||[])]){event.fn();if(event.once)this.events[name].splice(this.events[name].indexOf(event),1);}}
  focus(){document.activeElement=this;}setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
  get elements(){return new Proxy({},{get:(_,name)=>this.querySelector(`[name="${name}"]`)});}
 }
 function parse(html){const root=new Node(),stack=[root];for(const token of String(html).match(/<[^>]+>|[^<]+/g)||[]){if(token.startsWith('</')){const closed=stack.pop();if(closed?.tag==='select')closed.value=(closed.querySelector('option[selected]')||closed.querySelector('option'))?.value||'';continue;}if(token.startsWith('<')){const tag=token.match(/^<([\w-]+)/)?.[1];if(!tag)continue;const attrs={};for(const match of token.slice(tag.length+1,-1).matchAll(/([\w-]+)(?:="([^"]*)")?/g))attrs[match[1]]=decode(match[2]??'');const node=new Node(tag,attrs);stack.at(-1).append(node);if(!['input','br','hr','img','meta','link'].includes(tag))stack.push(node);}else{const node=new Node();node._text=decode(token);stack.at(-1).append(node);}}return [...root.children];}
 document={createElement(tag){const node=new Node(tag);if(tag==='template'){node.content=new Node();Object.defineProperty(node,'innerHTML',{set:value=>node.content.innerHTML=value});}return node;}};document.body=new Node('body');document.activeElement=document.body;document.querySelector=selector=>document.body.querySelector(selector);document.querySelectorAll=selector=>document.body.querySelectorAll(selector);return document;
}
const keys=['forMe','gave','results','finished','inactive'],rank={do_now:0,urgent:1,normal:2};
const task=(id='task',patch={})=>({id,task_number:'TK-'+id,title:'Call hospital '+id,details:'Full instructions',urgency:'normal',due_at:'2098-01-03T09:00:00Z',assignee_user_id:'worker',assigned_by:'worker',status:'open',version:1,reschedule_count:0,closed_at:null,closed_by:null,close_note:'',...patch});
const summary=row=>Object.fromEntries(['id','task_number','title','urgency','due_at','assignee_user_id','assigned_by','status','closed_at'].map(key=>[key,row[key]]));
function groups(records,offsets={}){
 const parts={forMe:[],gave:[],results:[],finished:[],inactive:[]};for(const row of records){const key=row.status==='open'?(row.assignee_user_id==='worker'?'forMe':'gave'):(row.assignee_user_id!=='worker'&&row.assigned_by==='worker'?'results':'finished');parts[key].push(row);}
 return Object.fromEntries(keys.map(key=>{const all=parts[key].sort((a,b)=>rank[a.urgency]-rank[b.urgency]||Date.parse(a.due_at)-Date.parse(b.due_at)||a.id.localeCompare(b.id)),pages=Math.max(1,Math.ceil(all.length/20)),page=Math.min(offsets[key]||0,pages-1);return [key,{total:all.length,pages,page,rows:all.slice(page*20,page*20+20).map(summary)}];}));
}
const values={title:'New <instructions>',details:'Preserve <details>',urgency:'urgent',due:'2098-01-02T09:00',assignee:'worker'};
async function fixture(kind='create'){
 const document=dom();document.body.innerHTML='<main id="content"><section class="team-tasks"><header><input id="retainedSearch" value="hospital"></header><section><h2>Tasks</h2><div id="manualTasks"></div></section><div id="orderSteps"><details open><summary>My handoffs</summary><button>Existing handoff action</button></details></div><div id="teamTaskRelated"><details open><summary>Existing deadline panel</summary></details></div><div id="teamTaskFinished"></div></section></main>';
 const node=selector=>document.querySelector(selector),calls=[],messages=[],decorated=[],forms=[],session={user_id:'worker',role:'owner'};let manualWrites=0,finishedWrites=0,contentWrites=0;
 for(const [element,increment] of [[node('#content'),()=>contentWrites++],[node('#manualTasks'),()=>manualWrites++],[node('#teamTaskFinished'),()=>finishedWrites++]]){const descriptor=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element),'innerHTML');Object.defineProperty(element,'innerHTML',{get:()=>descriptor.get.call(element),set:value=>{increment();descriptor.set.call(element,value);}});}
 const c=vm.createContext({workspacePageHeader,statusTone,document,$:node,me:session,view:'personal',personalSection:'task',window:{scrollX:3,scrollY:420,scrollTo({left,top}){this.scrollX=left;this.scrollY=top;}},CSS:{escape:String},crypto:{randomUUID:()=> 'new-id'},employeeDirectory:new Map([['worker',{user_id:'worker',active:true}],['other',{user_id:'other',active:true}]]),employeeName:id=>'Employee '+id,esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),message:(...args)=>messages.push(args),run:fn=>c.running=fn(),decorateTaskDeadlineNotes:card=>decorated.push(card),renderMyHandoffs:()=>assert.fail('Do not reload handoffs'),renderDeadlineRequests:()=>assert.fail('Do not reload deadline panel'),actionForm:(_,fields,submit)=>{const dialog=document.createElement('dialog');dialog.innerHTML='<form>'+fields+'</form>';document.body.append(dialog);dialog.showModal();dialog.querySelector('input,textarea')?.focus();c.actionDialog=dialog;forms.push({dialog,submit});}});
 vm.runInContext('function workspaceSkeleton(kind,label)'+read('workspace-refresh.js').split('function workspaceSkeleton(kind,label)')[1].split('function workspaceLoading')[0],c);
 installDisclosureMotion(c);vm.runInContext(read('team-tasks.js'),c);const get=code=>vm.runInContext(code,c);c.syncTeamTaskActor();get('teamTaskEpoch=4');
 c.original=task('task',{due_at:'2098-01-01T09:00:00Z'});c.records=[c.original,...Array.from({length:20},(_,i)=>task('other-'+String(i).padStart(2,'0'),{assigned_by:'manager'})),task('gave',{assignee_user_id:'other'}),task('closed',{status:'done',closed_at:'2026-10-28T08:00:00Z',close_note:'Called hospital confirmed stock'})];c.initial=groups(c.records);c.setTeamTaskGroups(c.initial);c.seed=c.original;get("teamTasks=[seed];teamTaskSelectedId='task';teamTaskHistoryLoaded.add('task');teamTaskEvents.set('task',[{id:'assignment',task_id:'task',action:'assignment',note:'Initial assignment',actor_user_id:'worker',created_at:'2026-10-28T08:00:00Z'}])");c.renderTeamTaskGroups();node('[data-team-task="task"] .team-task-assignments').open=true;decorated.length=0;
 const entered={...values,assignee:kind==='reassign'?'other':'worker'},saved=kind==='create'?task('new-id',{task_number:'TK-NEW',title:entered.title,details:entered.details,urgency:entered.urgency,due_at:new Date(entered.due).toISOString()}):kind==='reassign'?{...c.original,version:2,title:entered.title,details:entered.details,urgency:entered.urgency,due_at:new Date(entered.due).toISOString(),assignee_user_id:'other'}:{...c.original,version:2,status:kind==='done'?'done':'cancelled',close_note:'Called hospital confirmed delivery',closed_at:'2026-10-29T09:00:00Z',closed_by:'worker'};
 c.saved=saved;c.readRow=saved;c.client={rpc:async(name,args)=>{calls.push({name,args});if(name==='team_task_page'){if(c.pageError)throw Error(c.pageError);return {data:{groups:c.badGroups||groups(c.records,{forMe:args.p_for_me_page,gave:args.p_gave_page,results:args.p_results_page,finished:args.p_finished_page})}};}if(c.writeError)throw Error(c.writeError);c.records=c.records.filter(row=>row.id!==saved.id);c.records.push(saved);return {data:c.invalid!==undefined?c.invalid:saved};},from:table=>({select(columns){calls.push({table,columns});return this;},eq(key,id){calls.at(-1).eq=[key,id];return this;},maybeSingle:async()=>{if(c.readError)throw Error(c.readError);return {data:c.readRow};}})};
 c.all=async(table,columns,build)=>{const call={table};const q={in(key,ids){call.ids=[...ids];return this;},order(){return this;}};build(q);calls.push(call);if(c.historyError)throw Error(c.historyError);return [{id:'history',task_id:saved.id,action:'assignment',note:'Confirmed <history>',actor_user_id:'worker',created_at:'2026-10-29T09:00:00Z'}];};c.initialWorkspace=c.teamTasksWorkspace;c.teamTasksWorkspace=()=>assert.fail('No full task reload');
 const open=()=>kind==='create'||kind==='reassign'?c.openTeamTaskEditor(kind==='create'?null:c.original):c.openTeamTaskClose(c.original,kind==='done'?'done':'cancel');open();
 const submit=async()=>{await forms.at(-1).submit(kind==='create'||kind==='reassign'?entered:{note:saved.close_note});forms.at(-1).dialog.close();};
 const replace=change=>{if(change==='actor')c.me={...session};else if(change==='route')c.personalSection='notes';else if(change==='epoch')get('teamTaskEpoch++');else node('#manualTasks').remove();};
 return {c,get,node,document,calls,messages,decorated,forms,entered,saved,submit,replace,writes:()=>({manualWrites,finishedWrites,contentWrites})};
}
for(const kind of ['create','reassign','done','cancel'])test(`${kind} patches one confirmed detail and reconciles one exact task page while preserving panels, equal cards and pagers`,async()=>{
 const f=await fixture(kind),search=f.node('#retainedSearch'),handoffs=f.node('#orderSteps'),deadline=f.node('#teamTaskRelated'),group=f.node('[data-team-task-group="forMe"]'),groupSummary=group.querySelector('summary'),pager=group.querySelector('[data-direction="next"]'),other=f.node('[data-team-task="other-05"]'),closed=f.node('[data-team-task-group="finished"]');await f.submit();
 assert.deepEqual(f.writes(),{manualWrites:1,finishedWrites:1,contentWrites:0});assert.equal(f.node('#retainedSearch'),search);assert.equal(f.node('#orderSteps'),handoffs);assert.equal(f.node('#teamTaskRelated'),deadline);assert.equal(f.node('[data-team-task-group="forMe"]'),group);assert.equal(group.querySelector('summary'),groupSummary);assert.equal(group.querySelector('[data-direction="next"]'),pager);assert.equal(f.node('[data-team-task="other-05"]'),other);assert.equal(f.node('[data-team-task-group="finished"]'),closed);assert.equal(closed.open,false);assert.deepEqual([f.c.window.scrollX,f.c.window.scrollY],[3,420]);
 assert.equal(f.calls.filter(call=>call.name==='team_task_page').length,1);assert.equal(f.calls.filter(call=>call.table==='team_task_events').length,1);assert.deepEqual(f.calls.find(call=>call.table==='team_task_events').ids,[f.saved.id]);assert.equal(f.calls.some(call=>call.table==='team_tasks'),false);assert.equal(f.get(`teamTasks.find(row=>row.id==='${f.saved.id}').version`),f.saved.version);assert.equal(f.get('teamTaskSelectedId'),f.saved.id);assert.equal(f.get(`teamTaskRecordErrors.has('${f.saved.id}')`),false);
 const expected=groups(f.c.records);for(const key of keys){assert.equal(f.get(`teamTaskMore.get('${key}').total`),expected[key].total);assert.equal(f.get(`teamTaskMore.get('${key}').page`),expected[key].page);assert.match(f.node(`[data-team-task-group="${key}"] summary`).textContent,new RegExp(' · '+expected[key].total+'$'));assert.ok(f.node(`[data-team-task-page="${key}"]`).querySelectorAll('[data-team-task]').length<=20);}
 const saved=f.node(`[data-team-task="${f.saved.id}"]`);assert.ok(saved);assert.match(saved.textContent,/Confirmed <history>/);if(kind!=='create')assert.equal(saved.querySelector('.team-task-assignments').open,true);if(kind!=='create')assert.ok(f.node('[data-team-task-saved-detail]'));assert.equal(f.document.activeElement,saved.querySelector('[data-team-task-collapse]'));assert.match(f.node('[data-team-task-save-notice]').textContent,kind==='create'?/Task sent/:kind==='reassign'?/Task updated/:kind==='done'?/Task marked done/:/Task cancelled/);
 await f.submit();assert.equal(f.calls.filter(call=>call.name&&call.name!=='team_task_page').length,1);
});
test('the confirmed changed task is visible before deferred history and page reads settle',async()=>{
 const f=await fixture('reassign'),wait=deferred();f.c.all=()=>wait.promise;const saving=f.submit();await new Promise(setImmediate);assert.equal(f.get('teamTasks[0].version'),2);assert.match(f.node('[data-team-task="task"]').textContent,/New <instructions>/);assert.ok(f.node('[data-team-task="task"]').querySelector('[data-team-task-edit]').disabled);wait.resolve([]);await saving;assert.equal(f.get('teamTaskRecordErrors.has("task")'),false);
});
test('create and close preserve exact write arguments, stable create UUID and in-flight duplicate guards',async()=>{
 for(const kind of ['create','reassign','done','cancel']){const f=await fixture(kind),wait=deferred();let sent=[];f.c.client.rpc=async(name,args)=>{if(name==='team_task_page')return {data:{groups:groups([...f.c.records.filter(row=>row.id!==f.saved.id),f.saved])}};sent.push({name,args});return wait.promise;};const saving=f.submit();f.forms.at(-1).submit(kind==='create'||kind==='reassign'?f.entered:{note:f.saved.close_note});assert.equal(sent.length,1);wait.resolve({data:f.saved});await saving;
 const args=JSON.parse(JSON.stringify(sent[0].args));assert.deepEqual(args,kind==='create'||kind==='reassign'?{p_id:f.saved.id,p_expected_version:kind==='create'?0:1,p_title:f.entered.title,p_details:f.entered.details,p_urgency:f.entered.urgency,p_due_at:new Date(f.entered.due).toISOString(),p_assignee:f.entered.assignee,p_task_code:''}:{p_id:'task',p_expected_version:1,p_action:kind==='done'?'done':'cancel',p_note:f.saved.close_note});}
 const f=await fixture();f.c.writeError='Uncertain transport';await assert.rejects(f.submit(),/Uncertain transport/);f.c.writeError='';await f.submit();assert.equal(f.calls.filter(call=>call.name==='save_team_task')[0].args.p_id,f.calls.filter(call=>call.name==='save_team_task')[1].args.p_id);
});
test('ordinary tasks offer selectable codes and reopen with their saved choice or a historical prefix',async()=>{
 const f=await fixture(),field=f.forms.at(-1).dialog.querySelector('select');
 assert.equal(field.getAttribute('required'),null);assert.equal(field.value,'');
 for(const value of ['SF','EF'])assert.ok(field.querySelector(`option[value="${value}"]`));
 f.entered['Task Code']='SF';f.saved.task_code='SF';await f.submit();
 assert.equal(f.calls[0].args.p_task_code,'SF');assert.match(f.node('[data-team-task="new-id"]').textContent,/Task code · SF/);
 for(const code of ['SF','sF-<2>']){
  f.c.openTeamTaskEditor({...f.saved,task_code:code});
  assert.equal(f.forms.at(-1).dialog.querySelector('select').value,code);
 }
});
test('history or register read failure retains saved state and only read-only Retry can recover',async()=>{
 for(const error of ['historyError','pageError']){const f=await fixture('reassign'),other=f.node('[data-team-task="other-05"]');f.c[error]='Offline';await f.submit();assert.equal(f.get('teamTasks[0].version'),2);assert.match(f.node('[data-team-task-save-notice]').textContent,/Task updated.*could not refresh/);assert.equal(f.node('[data-team-task="other-05"]'),other);assert.ok(f.node('[data-team-task-save-retry]'));assert.ok(f.node('[data-team-task="task"]').querySelector('[data-team-task-edit]').disabled);
 f.c[error]='';f.node('[data-team-task-save-retry]').onclick();await f.c.running;assert.equal(f.get('teamTaskRecordErrors.has("task")'),false);assert.equal(f.calls.filter(call=>call.name==='save_team_task').length,1);assert.deepEqual(f.calls.find(call=>call.table==='team_tasks').eq,['id','task']);assert.equal(f.node('[data-team-task="other-05"]'),other);assert.equal(f.calls.filter(call=>call.name==='team_task_page').length,2);}
});
test('incomplete successful receipts never fabricate a record or repeat the write; verified current row recovers',async()=>{
 for(const kind of ['create','reassign','done','cancel'])for(const invalid of [null,{},[task(),task()],{id:'wrong'},task('new-id',{version:20}),task('task',{version:1})]){const f=await fixture(kind);f.c.invalid=invalid;
  if(kind==='done'||kind==='cancel'){await assert.rejects(f.submit(),/saved task/);assert.equal(f.forms.at(-1).dialog.open,true);assert.ok(f.node('[data-team-task-close-check]'));assert.equal(f.calls.filter(call=>call.name==='team_task_page').length,0);await f.submit();}
  else{await f.submit();assert.ok(f.node('[data-team-task-save-retry]'));assert.equal(f.calls.filter(call=>call.name==='team_task_page').length,0);await f.submit();f.node('[data-team-task-save-retry]').onclick();await f.c.running;}
  assert.equal(f.get(`teamTaskRecordErrors.has('${f.saved.id}')`),false);assert.equal(f.calls.filter(call=>call.name&&call.name!=='team_task_page').length,1);
 }
});
test('malformed page totals remain a saved read failure rather than inventing membership or totals',async()=>{
 const f=await fixture('done'),before=f.get('teamTaskMore.get("forMe").total');f.c.badGroups=groups(f.c.records);f.c.badGroups.forMe.total=99;await f.submit();assert.equal(f.get('teamTaskMore.get("forMe").total'),before);assert.equal(f.get('teamTasks[0].status'),'done');assert.match(f.node('[data-team-task-save-notice]').textContent,/register could not be confirmed/);assert.ok(f.node('[data-team-task-save-retry]'));
});
test('late write or scoped recovery success and failure cannot leak across session, section, epoch or disconnected pane',async()=>{
 for(const kind of ['create','reassign','done','cancel'])for(const change of ['actor','route','epoch','disconnect'])for(const outcome of ['success','reject']){const f=await fixture(kind),wait=deferred();f.c.client.rpc=()=>wait.promise;const saving=f.forms.at(-1).submit(kind==='create'||kind==='reassign'?f.entered:{note:f.saved.close_note});f.replace(change);const before=f.document.body.innerHTML;if(outcome==='reject')wait.reject(Error('Old write'));else wait.resolve({data:f.saved});await saving;assert.equal(f.document.body.innerHTML,before);assert.equal(f.messages.length,0);
 const g=await fixture(kind);g.c.invalid={};if(kind==='done'||kind==='cancel')await assert.rejects(g.submit(),/saved task/);else await g.submit();const reading=deferred();g.c.client.from=()=>({select(){return this;},eq(){return this;},maybeSingle:()=>reading.promise});let pending;if(kind==='done'||kind==='cancel')pending=g.get('teamTaskRecordErrors.get("task").retry')();else{g.node('[data-team-task-save-retry]').onclick();pending=g.c.running;}g.replace(change);const html=g.document.body.innerHTML;if(outcome==='reject')reading.reject(Error('Old read'));else reading.resolve({data:g.saved});await pending;assert.equal(g.document.body.innerHTML,html);}
});
test('unrelated focus and an already-open group remain unchanged after save and exact group reconciliation',async()=>{
 const f=await fixture('reassign'),search=f.node('#retainedSearch'),group=f.node('[data-team-task-group="gave"]');group.open=true;group.ontoggle();const prior=f.node('[data-team-task="gave"]');f.forms.at(-1).dialog.close();search.focus();search.selectionStart=1;search.selectionEnd=3;await f.submit();assert.equal(f.document.activeElement,search);assert.equal(search.selectionStart,1);assert.equal(search.selectionEnd,3);assert.equal(group.open,true);assert.equal(f.node('[data-team-task="gave"]'),prior);assert.equal(f.node('[data-team-task-saved-detail]'),null);
});
test('closing the final task on a second page uses the authoritative clamped page and exact remaining count',async()=>{
 const f=await fixture('done');f.c.original.due_at='2098-02-01T09:00:00Z';f.c.saved.due_at=f.c.original.due_at;f.c.setTeamTaskGroups(groups(f.c.records,{forMe:1}));f.c.renderTeamTaskGroups();const group=f.node('[data-team-task-group="forMe"]'),pager=group.querySelector('[data-direction="previous"]');await f.submit();
 assert.equal(f.calls.find(call=>call.name==='team_task_page').args.p_for_me_page,1);assert.equal(f.get('teamTaskMore.get("forMe").total'),20);assert.equal(f.get('teamTaskMore.get("forMe").page'),0);assert.equal(group.querySelectorAll('[data-team-task]').length,20);assert.equal(group.querySelector('[data-direction="previous"]'),pager);assert.equal(pager.disabled,true);assert.equal(group.querySelector('[data-direction="next"]').disabled,true);assert.match(f.node('[data-team-task-saved-detail]').textContent,/Called hospital confirmed delivery/);
});
test('a saved register failure remains read-only through closing and reopening the task',async()=>{
 const f=await fixture('reassign');f.c.pageError='Offline';await f.submit();f.get("teamTaskSelectedId=''");f.c.renderTeamTaskGroups();f.c.pageError='';await f.c.openTeamTask('task');
 assert.equal(f.calls.filter(call=>call.name==='save_team_task').length,1);assert.equal(f.calls.filter(call=>call.name==='team_task_page').length,2);assert.equal(f.get('teamTaskRecordErrors.has("task")'),false);assert.equal(f.get('teamTaskMore.get("gave").total'),2);
});
test('late follow-up histories or page responses cannot update an obsolete task workspace',async()=>{
 for(const change of ['actor','route','epoch','disconnect'])for(const outcome of ['success','reject']){const f=await fixture('done'),wait=deferred();f.c.all=()=>wait.promise;const pending=f.forms.at(-1).submit({note:f.saved.close_note});await new Promise(setImmediate);f.replace(change);const html=f.document.body.innerHTML;if(outcome==='reject')wait.reject(Error('Old history'));else wait.resolve([]);await pending;assert.equal(f.document.body.innerHTML,html);assert.equal(f.messages.length,0);}
});
test('an overlapping page request is never overwritten by an earlier saved-task snapshot',async()=>{
 const f=await fixture('done'),history=deferred();f.c.all=()=>history.promise;const pending=f.submit();await new Promise(setImmediate);f.get('teamTaskPages.forMe=1');const groups=await f.c.loadTeamTasks();f.c.reconcileSavedTeamTaskGroups(groups);history.resolve([]);await pending;
 assert.equal(f.get('teamTaskRecordErrors.get("task").kind'),'page');assert.ok(f.node('[data-team-task-save-retry]'));assert.equal(f.get('teamTaskMore.get("forMe").page'),groups.forMe.page);assert.equal(f.calls.filter(call=>call.name==='close_team_task').length,1);
});
test('New task waits for a verified initial register and remains disabled on a read failure',async()=>{
 for(const failed of [false,true]){const f=await fixture(),wait=deferred();f.c.workspaceRefreshRetaining=()=>false;f.c.renderMyHandoffs=async()=>true;f.c.renderDeadlineRequests=undefined;f.c.client.rpc=()=>wait.promise;const pending=f.c.initialWorkspace();assert.equal(f.node('#teamTaskNew').disabled,true);if(failed)wait.reject(Error('Offline'));else wait.resolve({data:{groups:groups(f.c.records)}});await pending;assert.equal(f.node('#teamTaskNew').disabled,failed);if(failed)assert.ok(f.node('#teamTaskRetry'));}
});
