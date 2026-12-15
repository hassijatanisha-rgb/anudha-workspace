'use strict';

const serviceRegisterTitles = {ongoing:'Ongoing tickets', history:'Service history', reports:'Service reports', completed:'Completed tasks', review:'Tasks needing review'};
const serviceRegisterDescriptions = {
 ongoing:'Open service tickets, including work started more than three months ago.',
 history:'Completed, resolved and cancelled service tickets.',
 reports:'Read the work engineers recorded for each machine.',
 review:'Check the status or assignment against the original record.'
};

function serviceRecordSubject(record) {
 const fields=record.native_fields;
 const subject=value=>{
  const text=typeof value==='string'?value.trim():'';
  return [record.source_number,record.source_id].some(ref=>ref && String(ref).toLowerCase()===text.toLowerCase())?'':text;
 };
 const title=subject(fields?.Subject) || subject(record.title);
 const fault=subject(fields?.Fault) || subject(record.fault);
 if(record.source_module==='task')return title || subject(fields?.Description) || fault || 'Untitled task';
 // Older Sangam tickets used five classifications that are absent from the current intake form.
 const classification=serviceClassifications.includes(title) || ['Unused','Equipment Repairs','Equipment Services','Equipment Supplies','Medical Consumables'].includes(title);
 return (classification && fault) || title || fault || 'Untitled ticket';
}

function serviceHistoryOpen(record) {
 return record.source_module === 'case' && record.source_status === 'Active' ||
        record.source_module === 'task' && record.source_status === 'Inprocess';
}

function serviceRecordStatus(status) {
 const key=String(status || '').trim().toLowerCase();
 const tone=statusTone(['active','inprocess'].includes(key)?'in_progress':key==='canceled'?'cancelled':key==='assignment needs review'?'warning':key || 'warning');
 return `<span class="chip chip--${tone}">${esc(key?status:'Status missing')}</span>`;
}

function serviceHistoryValue(value) {
 if (value === undefined || value === null || value === '') return '<span class="muted">—</span>';
 if (Array.isArray(value)) return value.map(serviceHistoryValue).join('<br>');
 if (typeof value === 'object') return Object.entries(value).map(([key,v])=>`<div><strong>${esc(key)}</strong> ${serviceHistoryValue(v)}</div>`).join('');
 return esc(String(value));
}

function serviceRegisterFields(native, labels) {
 const rows = labels.filter(([key])=>native[key] != null && String(native[key]).trim() !== '');
 return rows.map(([key,label])=>`<div><dt>${esc(label || key)}</dt><dd>${serviceHistoryValue(native[key])}</dd></div>`).join('');
}

function serviceRecordBody(record) {
 const fields = record.native_fields;
 const task = record.source_module === 'task';
 const work = task ? fields.Description : fields['Problem Solution'];
 const groups = task ? [
  ['Task', [['Task Code'],['Related To'],['Related To Module','Related record type'],['Due Date'],['Activity Status'],['Owner'],['Assigned by'],['Team'],['Completed on']]],
  ['Technical support', [['Company Name'],['Product Name'],['Name','Contact name'],['Model'],['Phone'],['Email'],['Serial Number'],['Issue Description']]],
  ['Follow-up', [['Comments / History'],['Recent task updates'],['Closing note'],['Created At'],['Updated At']]]
 ] : [
  ['Equipment and client', [['Account Name'],['Contact'],['Phone Number'],['Product'],['Model'],['Serial Number'],['Accessories'],['Project'],['City']]],
  ['Work details', [['Fault'],['Subject'],['Service Description'],['Service Schedule'],['Service Charges'],['Amount/Charges(Amount)','Amount / charges'],['Comment'],['Report accessories'],['Training attendees'],['Owner'],['Team'],['Status'],['Created At'],['Updated At']]]
 ];
 if (fields['Sangam history'] || fields['Intake findings']) groups.push(['Related service work',[['Sangam history'],['Intake findings']]]);
 const overview = groups.map(([title,labels])=>{
  const rows = serviceRegisterFields(fields,labels);
  return rows ? `<section class="panel"><h3>${esc(title)}</h3><dl class="history-fields">${rows}</dl></section>` : '';
 }).join('');
 return `<section class="panel service-written"><h3>${task?'Task description':'Engineer’s written report'}</h3>
  ${work && String(work).trim()? `<div class="service-written-text">${serviceHistoryValue(work)}</div>` : `<p class="muted">${task?'No description recorded.':'No written report recorded.'}</p>`}</section>${overview}`;
}

function ordinaryCompletedTask(row){
 return row.origin==='erp'&&row.source_module==='task'&&Object.hasOwn(row,'is_engineering')&&!(row.is_engineering&&hasArea('service'));
}

async function completedTeamTaskRead(row){
 const [task,events]=await Promise.all([
  client.from('team_tasks').select('id,task_number,task_code,title,details,status,assigned_by,assignee_user_id,due_at,closed_at,close_note').eq('id',row.source_id).eq('status','done').maybeSingle(),
  client.from('team_task_events').select('id,action,note,created_at').eq('task_id',row.source_id).eq('action','progress').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50)
 ]);
 if(task.error||events.error||!task.data)return {error:task.error||events.error||Error('This completed task is unavailable.')};
 const t=task.data;
 return {data:{...row,title:t.title,source_number:t.task_number,source_status:t.status,native_fields:{
  'Task Code':t.task_code,Description:t.details,Owner:employeeName(t.assignee_user_id),'Assigned by':employeeName(t.assigned_by),
  'Due Date':teamTaskTime(t.due_at),'Completed on':teamTaskTime(t.closed_at),'Closing note':t.close_note,
  'Recent task updates':events.data.map(e=>({Date:e.created_at,Note:e.note}))
 }}};
}

function serviceRegisterRead(row, preview=false) {
 if(ordinaryCompletedTask(row))return completedTeamTaskRead(row);
 if(row.origin==='erp')return client.rpc('service_portal_detail',{p_module:row.source_module,p_id:row.source_id});
 const columns=preview?'native_fields':'*,organization:organizations(id,name,parent_id),staff_member:staff(user_id,display_name)';
 return client.from('service_history_records').select(columns).eq('source_module',row.source_module).eq('source_id',row.source_id).single();
}

async function serviceRegisterPreview(row) {
 if(ordinaryCompletedTask(row))return teamTaskPreviewEntries(row.source_id);
 const response=await serviceRegisterRead(row,true);
 if(response.error || !response.data?.native_fields)throw Error('Could not load the preview.');
 const fields=response.data.native_fields, task=row.source_module==='task', entries=[];
 const add=(label,value)=>{
  if(typeof value==='string' && value.trim())entries.push([label,value.trim()]);
 };
 const history=Array.isArray(fields['Sangam history'])?fields['Sangam history']:[];
 const sourceComment=history.find(item=>typeof item?.['Comments / History']==='string' && item['Comments / History'].trim());
 add('Comments',fields['Comments / History'] || fields.Comment || sourceComment?.['Comments / History']);
 if(task){
  const updates=fields['Recent task updates'];
  if(Array.isArray(updates))add('Latest update',updates.find(update=>typeof update?.Note==='string' && update.Note.trim())?.Note);
  add('Closing note',fields['Closing note']);
  add('Description',fields.Description || fields['Issue Description'] || row.fault);
  add('Due date',fields['Due Date']);
 }else{
  add('Engineer’s report',fields['Problem Solution']);
  add('Fault',fields.Fault || row.fault);
  add('Service description',fields['Service Description']);
 }
 if(!entries.length)entries.push(['Comments',task?'No comments or task details recorded.':'No comments or service details recorded.']);
 return entries;
}

function completedDepartmentFilter(){
 const options=[['all','All departments'],...departmentLabels.filter(([key])=>key),['unassigned','No department']];
 return `<label class="completed-department-select">Department<select name="department">${options.map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('')}</select></label>
  <fieldset class="completed-department-buttons"><legend>Department</legend><div class="actions">${options.map(([key,label])=>`<button type="button" data-department="${esc(key)}" aria-pressed="${key==='all'}">${esc(label)}</button>`).join('')}</div></fieldset>`;
}

function serviceHistoryRegister({container=$('#content'),section=serviceSection,isCurrent,record,onReturn,onContinue}={}) {
 const actor = me;
 const completed=section==='completed',tasks=completed||section==='tasks'||section==='review',register=tasks&&!completed?'review':section;
 const pageSize=completed?20:50;
 const noun=tasks?'tasks':section==='reports'?'reports':'tickets';
 const titleTag=isCurrent?'h2':'h1';
 container.innerHTML = `<section class="service-history-register"><div class="heading"><div><${titleTag}>${esc(serviceRegisterTitles[register])}</${titleTag}>
  ${serviceRegisterDescriptions[register]?`<p class="muted">${esc(serviceRegisterDescriptions[register])}</p>`: ''}</div>
  ${section==='ongoing'?'<button type="button" data-new="case" class="primary-action">New ticket</button>':''}</div>
  <form class="panel service-portal-search${completed?' completed-task-filter':''}" aria-label="${completed?'Filter completed tasks':'Search service records'}">
   ${completed?completedDepartmentFilter():`
   <label>Client name<input name="client" maxlength="160" type="search"></label>
   <label>Engineer name<input name="engineer" maxlength="160" type="search"></label>
   <label>Created or updated on<input name="date" type="date"></label>
   <label>Machine name or model<input name="machine" maxlength="160" type="search"></label>
   <details><summary>More filters</summary><div class="service-extra-filters">
    <label>Number or keyword<input name="search" maxlength="200" type="search"></label>
    ${section==='history'?'<label class="service-check"><input type="checkbox" name="review"> Tickets needing status review</label>':''}
   </div></details>
   <label class="service-recent"><input name="recent" type="checkbox"> Last three months</label>
   <div class="actions"><button class="primary-action" type="submit">Search</button><button type="button" data-clear>Clear filters</button></div>`}
  </form>
  <p class="service-search-status" role="status" aria-live="polite"></p>
  <div class="history-results"></div><section class="history-detail" aria-label="Record details"></section></section>`;
 const root = container.firstElementChild, form = root.querySelector('form'), results = root.querySelector('.history-results'), detail = root.querySelector('.history-detail');
 const status = root.querySelector('[role=status]'), heading = root.querySelector('.heading');
 const current = () => root.isConnected && me === actor && (isCurrent?isCurrent():view === 'service' && serviceSection === section);
 let page=0, request=0, detailRequest=0, selectedButton, filters=readFilters(), pageRows=[];
 const closePreview=bindTaskPreview(results,{
  subjectSelector:'.service-record-subject',
  rowFor:control=>pageRows[Number(control.dataset.index)],
  load:serviceRegisterPreview,current
 });

 function readFilters() {
  const f=form.elements;
  if(completed)return {p_department:f.department.value};
  return {p_scope:tasks?'review':f.review?.checked?'review':section,p_search:f.search.value.trim(),p_module:tasks?'task':'case',p_client:f.client.value.trim(),
   p_engineer:f.engineer.value.trim(),p_machine:f.machine.value.trim(),p_date:f.date.value || null,p_recent:f.recent.checked};
 }

 async function showPage(n) {
  const sequence = ++request;
  ++detailRequest;
  closePreview();pageRows=[];
  detail.replaceChildren();
  results.setAttribute('aria-busy','true');
  status.textContent = 'Searching…';
  try {
   const response = await client.rpc(completed?'completed_task_page':'service_portal_page', {...filters,p_page:n});
   if (!current() || sequence !== request) return;
   if (response.error) throw response.error;
   const data = response.data;
   if (!data || !Array.isArray(data.rows) || data.rows.length>pageSize || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.page)) throw Error('Could not read the results. Try searching again.');
   page=data.page;pageRows=data.rows;
   if (!data.rows.length) { results.replaceChildren(); status.textContent=`No matching ${noun}.`; return; }
   status.textContent=`${page*pageSize+1}–${page*pageSize+data.rows.length} of ${data.total.toLocaleString()} ${data.total===1?noun.slice(0,-1):noun}`;
   results.innerHTML = `<div class="history-table"><table><thead><tr><th scope="col">Subject</th><th scope="col">${completed?'Department':'Client and machine'}</th><th scope="col">${completed?'Assigned to':'Engineer'}</th><th scope="col">Last activity</th><th scope="col">Status</th><th scope="col">Reference</th></tr></thead>
    <tbody>${data.rows.map((row,i)=>`<tr><td class="service-record-main"><button type="button" class="service-record-subject" data-row="${i}" data-index="${i}" aria-describedby="service-ref-${i}">${esc(serviceRecordSubject(row))}</button></td>
     ${completed?`<td data-label="Department">${esc(row.department&&row.department!=='unassigned'?departmentLabel(row.department):'No department')}</td>`:`<td data-label="Client and machine">${serviceHistoryValue(row.account)}<small>${esc([row.product,row.model].filter(Boolean).join(' · '))}</small></td>`}
     <td data-label="${completed?'Assigned to':'Engineer'}">${serviceHistoryValue(row.source_owner||(row.assignee_user_id&&employeeName(row.assignee_user_id)))}</td><td data-label="Last activity" class="service-record-activity">${serviceHistoryValue(row.activity_date)}</td>
     <td data-label="Status">${serviceRecordStatus(register==='review'&&row.disposition==='ongoing'?'Assignment needs review':row.source_status==='done'?'Done':row.source_status)}</td>
     <td data-label="Reference" class="service-record-reference" id="service-ref-${i}">${esc(row.source_number)}</td></tr>`).join('')}</tbody></table></div>
    ${data.total>pageSize?`<div class="actions service-pages"><button type="button" data-prev ${page===0?'disabled':''}>Previous</button>
    <button type="button" data-next ${(page+1)*pageSize>=data.total?'disabled':''}>Next</button></div>`:''}`;
   const prev=results.querySelector('[data-prev]'), next=results.querySelector('[data-next]');
   if(prev)prev.onclick=()=>showPage(page-1);
   if(next)next.onclick=()=>showPage(page+1);
   for (const button of results.querySelectorAll('[data-row]')) button.onclick = () => {if(!current() || sequence!==request)return;selectedButton=button;showDetail(pageRows[Number(button.dataset.index)]);};
  } catch(error) {
   if(current() && sequence===request){results.replaceChildren();status.textContent=error?.message || 'Could not load these records.';const retry=document.createElement('button');retry.type='button';retry.textContent='Retry';retry.onclick=()=>showPage(n);results.append(retry);}
  } finally {if(current() && sequence===request)results.removeAttribute('aria-busy');}
 }

 function backToList() {
  if(onReturn){onReturn();return;}
  ++detailRequest;detail.replaceChildren();results.hidden=false;form.hidden=false;status.hidden=false;heading.hidden=false;
  selectedButton?.focus();closePreview();
 }

 async function showDetail(row) {
  closePreview();
  const sequence=++detailRequest, fresh=()=>current() && sequence===detailRequest;
  results.hidden=true;form.hidden=true;status.hidden=true;heading.hidden=true;
  const backButton=`<button type="button" data-back>${onReturn?'Back to tasks':'Back to results'}</button>`;
  detail.innerHTML=backButton+'<p role="status">Loading record…</p>';
  detail.querySelector('[data-back]').onclick=backToList;
  try {
   const isErp=row.origin==='erp';
   const src=await serviceRegisterRead(row);
   if(!fresh())return;
   if(src.error || !src.data)throw src.error || Error('This record could not be opened.');
   const record=src.data, native=record.native_fields, task=record.source_module==='task';
   const ticketId=task?(native['Related To Module']==='Ticket'?native['Related To Id']:null):record.source_id;
   const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   const taskAnchor=!isErp && task && uuid.test(record.source_id)?`<a href="https://anudha.sangamcrm.com/tasks/${record.source_id}" target="_blank" rel="noopener noreferrer">Open Sangam task</a>`:'';
   const caseAnchor=!isErp && uuid.test(ticketId||'')?`<a href="https://anudha.sangamcrm.com/tickets/${ticketId}" target="_blank" rel="noopener noreferrer">Open Sangam ticket</a>`:'';
   const sourceLinks=isErp&&task&&Array.isArray(native['Sangam history'])?native['Sangam history'].filter(item=>uuid.test(item?.['Source ID'])).map(item=>`<a href="https://anudha.sangamcrm.com/tasks/${item['Source ID']}" target="_blank" rel="noopener noreferrer">Open Sangam task ${esc(item.Number||'')}</a>`).join(''):'';
   const refs=record.organization?`<button type="button" data-client>${esc(record.organization.name)}</button>`:'';
   detail.innerHTML=`${backButton}<div class="heading service-record-heading"><div>
    <h2 tabindex="-1">${esc(serviceRecordSubject(record))}</h2>
    <p>${esc(task?'Task':'Service ticket')} · ${serviceRecordStatus(record.source_status)}${record.account || record.source_account || row.account?' · '+esc(record.account || record.source_account || row.account):''}</p></div>
    <small class="service-record-reference">${esc(record.source_number)}</small></div>
    ${serviceRecordBody(record)}
    ${isErp?`<div class="actions"><button data-open-native type="button">Open workflow record</button>${sourceLinks}</div>`:
     `<details class="panel original-fields"><summary>Original record</summary><div class="actions">${refs}${taskAnchor}${caseAnchor}</div><dl class="history-fields">${Object.entries(native).filter(([key])=>task || key!=='Task Code').map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${serviceHistoryValue(v)}</dd></div>`).join('')}</dl></details>
     <div data-handoff></div>`}`;
   detail.querySelector('h2').focus();
   detail.querySelector('[data-back]').onclick=backToList;
   const clientLink=detail.querySelector('[data-client]');
   if(clientLink)clientLink.onclick=()=>goProfile(record.organization.parent_id?'branch':'client',record.verified_organization_id);
   const openWork=async(id,isCase)=>{
    if(isCase)return focusServiceCase(id);
    return showPersonalTeamTask(id,!ordinaryCompletedTask(row));
   };
   if(isErp){detail.querySelector('[data-open-native]').onclick=()=>run(()=>openWork(row.source_id,!task));return;}
   if(onContinue){
    if(task&&record.source_status?.replace(/^ +| +$/g,'').toLowerCase()==='inprocess'){
     const button=document.createElement('button');button.type='button';button.textContent='Continue task';button.className='primary-action';button.onclick=()=>{if(fresh())onContinue();};detail.querySelector('[data-handoff]').append(button);
    }
    return;
   }
   if(!serviceHistoryOpen(record))return;
   const links=await client.from('service_history_handoffs').select('live_case_id,team_task_id,confirmed_at').eq('source_module',row.source_module).eq('source_id',row.source_id).maybeSingle();
   if(!fresh())return;
   const box=detail.querySelector('[data-handoff]');
   if(links.error){box.textContent='Could not check the ERP handoff. Reopen this record to retry.';return;}
   if(links.data){
    const link=links.data;
    box.innerHTML=`<p>Handoff confirmed · ${esc(link.confirmed_at)}</p><button type="button">Open linked ${link.live_case_id?'service ticket':'team task'}</button>`;
    box.querySelector('button').onclick=()=>run(()=>openWork(link.live_case_id||link.team_task_id,Boolean(link.live_case_id)));
   }else serviceHistoryHandoff(box,record,fresh,()=>showDetail(row));
  }catch(error){
   if(fresh()){detail.innerHTML=backButton+'<p role="alert"></p>';detail.querySelector('p').textContent=error?.message || 'Could not open this record.';detail.querySelector('button').onclick=backToList;}
  }
 }

 form.onsubmit=event=>{event.preventDefault();filters=readFilters();showPage(0);};
 if(completed){
  const select=form.elements.department,buttons=form.querySelectorAll('[data-department]');
  select.onchange=()=>{
   for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.department===select.value));
   filters=readFilters();showPage(0);
  };
  for(const button of buttons)button.onclick=()=>{if(select.value!==button.dataset.department){select.value=button.dataset.department;select.onchange();}};
 }else form.querySelector('[data-clear]').onclick=()=>{form.reset();filters=readFilters();showPage(0);};
 for(const button of root.querySelectorAll('[data-new]'))button.onclick=()=>run(()=>openServiceEngineeringEntry(button.dataset.new,async row=>{
  if(!current())return;await showPage(0);if(current())await showDetail(row);
 },current),{origin:button});
 return record?showDetail(record):showPage(0);
}

function serviceHistoryHandoff(box, record, current, reload) {
 const caseRecord=record.source_module==='case', targetName=caseRecord?'service ticket':'team task';
 box.innerHTML=`<p>Confirm with the engineer that this work is still outstanding. Select the open ERP ${targetName}${caseRecord?' with the correct customer and machine':''}. If it has not been entered, first use the usual ${caseRecord?'Service intake':'team task'} form.</p>
  <form class="history-search"><label>Find an open ${targetName}<input name="find" minlength="2" maxlength="160" required placeholder="${caseRecord?'Ticket number, customer or serial':'Task number, title or employee'}"></label><button>Find</button></form>
  <div data-options></div><p role="status" data-result></p>`;
 const form=box.querySelector('form'), options=box.querySelector('[data-options]'), result=box.querySelector('[data-result]');
 let request=0, saving=false;
 form.onsubmit=async event=>{
  event.preventDefault();if(saving)return;
  const sequence=++request;
  options.replaceChildren();result.textContent='Looking up open work…';
  try{
   const found=await client.rpc('service_history_targets',{p_module:record.source_module,p_source_id:record.source_id,p_search:form.elements.find.value.trim()});
   if(!current()||request!==sequence)return;
   if(found.error)throw found.error;
   const rows=found.data;
   if(!Array.isArray(rows)||rows.length>25)throw Error('Invalid open-work response.');
   result.textContent=rows.length?`${rows.length} matches shown. Select the matching work.`:'No matching open work found.';
   if(!rows.length)return;
   options.innerHTML=`<form><label>Matching ${targetName}<select name="target" required><option value="">Choose a record</option>${rows.map((x,i)=>`<option value="${i}">${esc(x.summary)} · ${esc(x.number)}</option>`).join('')}</select></label>
   <label class="history-confirm"><input type="checkbox" name="confirmed" required> I confirmed this work is outstanding and the selected ERP record is correct.</label><button>Confirm handoff</button></form>`;
   const chosen=options.querySelector('form');
   chosen.onsubmit=async submit=>{
    submit.preventDefault();if(saving||!current()||!chosen.reportValidity())return;
    const target=rows[Number(chosen.elements.target.value)];
    if(!target)return;
    saving=true;chosen.querySelector('button').disabled=true;form.querySelector('button').disabled=true;result.textContent='Saving confirmed handoff…';
    try{
     const response=await client.rpc('service_history_handoff',{p_module:record.source_module,p_source_id:record.source_id,p_target_id:target.target_id,
       p_customer_id:target.customer_id,p_asset_id:target.asset_id,p_confirmed:chosen.elements.confirmed.checked});
     if(!current())return;
     if(response.error)throw response.error;
     if(response.data!==target.target_id) throw Error('Could not confirm the saved handoff. Reopen the record.');
     await reload();
    }catch(error){if(current())result.textContent=error.message||'Could not save the handoff.';}
    finally{saving=false;if(current()){chosen.querySelector('button').disabled=false;form.querySelector('button').disabled=false;}}
   };
  }catch(error){if(current()&&request===sequence)result.textContent=error.message||'Could not look up open work.';}
 };
}
