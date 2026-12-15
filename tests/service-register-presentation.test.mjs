import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {dom} from './helpers/dom-identity.mjs';
import {installNativeFormControls} from './helpers/native-form-controls.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
function fixture(rows=[],section='history'){
 const document=dom();installNativeFormControls(document);
 const prototype=Object.getPrototypeOf(document.body),matches=prototype.matches;
 prototype.matches=function(selector){return matches.call(this,selector.replace(/\[([\w-]+)=([^\]"]+)\]/g,'[$1="$2"]'));};
 document.body.innerHTML='<main id="content"></main>';
 const calls=[],ctx=vm.createContext({document,me:{user_id:'fixture'},view:'service',serviceSection:section,location:{hash:''},serviceClassifications:['Repairs - Warranty'],
  departmentLabels:[['service','Service'],['sales','Sales']],departmentLabel:key=>key==='sales'?'Sales':'Service',employeeName:()=> 'Assigned employee',
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  bindTaskPreview:(_results,options)=>{ctx.previewOptions=options;return ()=>{};},
  client:{rpc:async(name,args)=>{calls.push({name,args});return {data:['service_portal_page','completed_task_page'].includes(name)?{rows,total:rows.length,page:0}:rows.find(row=>row.source_id===args.p_id)};}}
 });
 for(const file of ['status-ui.js','service-history-register.js'])vm.runInContext(read(file),ctx,{filename:file});
 return {ctx,document,calls,open:()=>ctx.serviceHistoryRegister({container:document.querySelector('#content')})};
}

test('service status chips preserve original labels and distinguish completion from cancellation',()=>{
 const {ctx}=fixture();
 for(const [label,tone] of [['Active','info'],['Inprocess','info'],['Completed','success'],['Resolved','success'],['Done','success'],['done','success'],['completed','success'],['scheduled','info'],['report_required','warning'],['Assignment needs review','warning'],['Cancelled','neutral'],['Canceled','neutral'],['Closed','neutral'],['unrecognized','neutral']]){
  assert.equal(ctx.serviceRecordStatus(label),`<span class="chip chip--${tone}">${label}</span>`);
 }
 for(const label of [null,undefined,'','   '])assert.equal(ctx.serviceRecordStatus(label),'<span class="chip chip--warning">Status missing</span>');
 assert.equal(ctx.serviceRecordStatus('<img src=x onerror="alert(1)">'),'<span class="chip chip--neutral">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</span>');
});

test('completed and review registers retain department columns and exact task status labels',async()=>{
 const row={origin:'erp',source_module:'task',source_id:'fixture-task',source_number:'TASK-1',title:'Review report',department:'sales',assignee_user_id:'employee'};
 const review=fixture([{...row,source_status:'Inprocess',disposition:'ongoing'}],'review');await review.open();
 assert.equal(review.document.querySelector('.chip').textContent,'Assignment needs review');
 assert.equal(review.document.querySelector('.chip').className,'chip chip--warning');
 const completed=fixture([{...row,source_status:'done'}],'completed');await completed.open();
 assert.deepEqual(completed.document.querySelectorAll('th').map(th=>th.textContent),['Subject','Department','Assigned to','Last activity','Status','Reference']);
 assert.equal(completed.document.querySelector('.chip').textContent,'Done');
 assert.equal(completed.document.querySelector('.chip').className,'chip chip--success');
 assert.equal(completed.document.querySelectorAll('td').find(td=>td.dataset.label==='Department').textContent,'Sales');
 assert.equal(completed.calls[0].name,'completed_task_page');assert.equal(completed.calls[0].args.p_department,'all');assert.equal(completed.calls[0].args.p_page,0);
});

test('register rows retain escaped subject, reference, subject preview and all record values',async()=>{
 const row={origin:'erp',source_module:'case',source_id:'fixture-1',source_number:'CS-<101>',source_owner:'Engineer <A>',source_status:'Completed',title:'Inspect <probe>',account:'Clinic <A>',product:'Monitor <B>',model:'M-1',activity_date:'2026-12-15',native_fields:{}};
 const before=JSON.stringify(row),f=fixture([row]);await f.open();
 const table=f.document.querySelector('table'),button=table.querySelector('[data-row]'),cell=label=>table.querySelectorAll('td').find(td=>td.getAttribute('data-label')===label);
 assert.deepEqual(table.querySelectorAll('th').map(th=>[th.textContent,th.getAttribute('scope')]),['Subject','Client and machine','Engineer','Last activity','Status','Reference'].map(text=>[text,'col']));
 assert.equal(button.textContent,'Inspect <probe>');assert.equal(button.getAttribute('aria-describedby'),'service-ref-0');
 assert.equal(table.querySelector('#service-ref-0').textContent,'CS-<101>');
 assert.equal(table.querySelectorAll('button').length,1);assert.equal(table.querySelector('[data-preview]'),null);
 assert.equal(cell('Client and machine').textContent,'Clinic <A>Monitor <B> · M-1');
 assert.equal(cell('Engineer').textContent,'Engineer <A>');
 assert.equal(cell('Last activity').textContent,'2026-12-15');
 assert.equal(table.querySelector('.chip').textContent,'Completed');assert.equal(table.querySelector('.chip').className,'chip chip--success');
 assert.equal(table.querySelectorAll('img,script,probe,a,b').length,0);assert.equal(JSON.stringify(row),before);
 assert.equal(f.ctx.previewOptions.subjectSelector,'.service-record-subject');assert.equal(Object.hasOwn(f.ctx.previewOptions,'previewSelector'),false);
 assert.equal(f.ctx.previewOptions.rowFor(button),row);assert.equal(f.ctx.previewOptions.load,f.ctx.serviceRegisterPreview);
 assert.deepEqual(f.calls.map(call=>call.name),['service_portal_page']);
});

test('opening a result retains its status label, reference and workflow action',async()=>{
 const row={origin:'erp',source_module:'task',source_id:'fixture-task',source_number:'TASK-12',source_owner:'Engineer',source_status:'Canceled',title:'Inspect latch',account:'Clinic',native_fields:{Subject:'Inspect latch',Description:'Check the <latch>.'}};
 const f=fixture([row]);await f.open();f.document.querySelector('[data-row]').onclick();await new Promise(resolve=>setImmediate(resolve));
 const heading=f.document.querySelector('.service-record-heading');
 assert.equal(heading.querySelector('h2').textContent,'Inspect latch');
 assert.equal(heading.querySelector('.chip').textContent,'Canceled');assert.equal(heading.querySelector('.chip').className,'chip chip--neutral');
 assert.equal(heading.querySelector('.service-record-reference').textContent,'TASK-12');
 assert.equal(f.document.querySelector('[data-open-native]').textContent,'Open workflow record');
 assert.equal(f.document.activeElement,heading.querySelector('h2'));
 assert.deepEqual(f.calls.map(call=>call.name),['service_portal_page','service_portal_detail']);
});
