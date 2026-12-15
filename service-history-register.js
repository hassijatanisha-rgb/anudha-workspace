'use strict';

const serviceRegisterTitles = {ongoing:'Ongoing cases', history:'Service history', reports:'Service reports', review:'Status review'};
const serviceRegisterDescriptions = {
 ongoing:'Open cases and engineering tasks, including work started more than three months ago.',
 history:'Resolved and cancelled cases and completed tickets.',
 reports:'Read the work engineers recorded for each machine.',
 review:'Records with an unclassified service status.'
};

function serviceHistoryOpen(record) {
 return record.source_module === 'case' && record.source_status === 'Active' ||
        record.source_module === 'task' && record.source_status === 'Inprocess';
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
  ['Task', [['Subject'],['Related To'],['Related To Module','Related record type'],['Task No'],['Due Date'],['Activity Status'],['Owner'],['Team']]],
  ['Technical support', [['Company Name'],['Product Name'],['Name','Contact name'],['Model'],['Phone'],['Email'],['Serial Number'],['Issue Description']]],
  ['Follow-up', [['Comments / History'],['Recent task updates'],['Closing note'],['Created At'],['Updated At']]]
 ] : [
  ['Equipment and client', [['Account Name'],['Contact'],['Phone Number'],['Product'],['Model'],['Serial Number'],['Accessories'],['Project'],['City']]],
  ['Work details', [['Fault'],['Subject'],['Task Code'],['Service Description'],['Service Schedule'],['Service Charges'],['Amount/Charges(Amount)','Amount / charges'],['Comment'],['Report accessories'],['Training attendees'],['Owner'],['Team'],['Status'],['Created At'],['Updated At']]]
 ];
 if (fields['Sangam history'] || fields['Intake findings']) groups.push(['Related service work',[['Sangam history'],['Intake findings']]]);
 const overview = groups.map(([title,labels])=>{
  const rows = serviceRegisterFields(fields,labels);
  return rows ? `<section class="panel"><h3>${esc(title)}</h3><dl class="history-fields">${rows}</dl></section>` : '';
 }).join('');
 return `<section class="panel service-written"><h3>${task?'Task description':'Engineer’s written report'}</h3>
  ${work && String(work).trim()? `<div class="service-written-text">${serviceHistoryValue(work)}</div>` : `<p class="muted">${task?'No description recorded.':'No written report recorded.'}</p>`}</section>${overview}`;
}

function serviceHistoryRegister() {
 const actor = me, scope = serviceSection, container = $('#content');
 const reports = scope === 'reports';
 container.innerHTML = `<section class="service-history-register"><div class="heading"><div><h1>${esc(serviceRegisterTitles[scope])}</h1>
  <p class="muted">${esc(serviceRegisterDescriptions[scope])}</p></div>
  ${scope==='ongoing'?'<div class="actions"><button type="button" data-new="case" class="primary-action">New case</button><button type="button" data-new="task">New engineering task</button></div>':''}</div>
  <form class="panel service-portal-search" aria-label="Search service records">
   <label>Client name<input name="client" maxlength="160" type="search"></label>
   <label>Engineer name<input name="engineer" maxlength="160" type="search"></label>
   <label>Created or updated on<input name="date" type="date"></label>
   <label>Machine name or model<input name="machine" maxlength="160" type="search"></label>
   <details><summary>More filters</summary><div class="service-extra-filters">
    <label>Number or keyword<input name="search" maxlength="200" type="search"></label>
    ${reports?'':'<label>Record type<select name="module"><option value="all">Cases and tasks</option><option value="case">Cases</option><option value="task">Tasks</option></select></label>'}
   </div></details>
   <label class="service-recent"><input name="recent" type="checkbox"> Last three months</label>
   <div class="actions"><button class="primary-action" type="submit">Search</button><button type="button" data-clear>Clear filters</button></div>
  </form>
  <p class="service-search-status" role="status" aria-live="polite"></p>
  <div class="history-results"></div><section class="history-detail" aria-label="Record details"></section></section>`;
 const root = container.firstElementChild, form = root.querySelector('form'), results = root.querySelector('.history-results'), detail = root.querySelector('.history-detail');
 const status = root.querySelector('[role=status]'), heading = root.querySelector('.heading');
 const current = () => root.isConnected && me === actor && view === 'service' && serviceSection === scope;
 let page=0, request=0, detailRequest=0, selectedButton, filters=readFilters();

 function readFilters() {
  const f=form.elements;
  return {p_search:f.search.value.trim(),p_module:reports?'case':f.module.value,p_client:f.client.value.trim(),
   p_engineer:f.engineer.value.trim(),p_machine:f.machine.value.trim(),p_date:f.date.value || null,p_recent:f.recent.checked};
 }

 async function showPage(n) {
  const sequence = ++request;
  ++detailRequest;
  detail.replaceChildren();
  results.setAttribute('aria-busy','true');
  status.textContent = 'Searching…';
  try {
   const response = await client.rpc('service_portal_page', {p_scope:scope,...filters,p_page:n});
   if (!current() || sequence !== request) return;
   if (response.error) throw response.error;
   const data = response.data;
   if (!data || !Array.isArray(data.rows) || data.rows.length>50 || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.page)) throw Error('Could not read the results. Try searching again.');
   page=data.page;
   if (!data.rows.length) { results.replaceChildren(); status.textContent='No matching records.'; return; }
   status.textContent=`${page*50+1}–${page*50+data.rows.length} of ${data.total.toLocaleString()} ${reports?'reports':'records'}`;
   results.innerHTML = `<div class="history-table"><table><thead><tr><th>Case or task</th><th>Client and machine</th><th>Engineer</th><th>Last activity</th><th>Status</th></tr></thead>
    <tbody>${data.rows.map((row,i)=>`<tr><td><button type="button" data-row="${i}">${esc(row.source_number)}</button><small>${serviceHistoryValue(row.title)}</small></td>
     <td data-label="Client and machine">${serviceHistoryValue(row.account)}<small>${esc([row.product,row.model].filter(Boolean).join(' · '))}</small></td>
     <td data-label="Engineer">${serviceHistoryValue(row.source_owner)}</td><td data-label="Last activity">${serviceHistoryValue(row.activity_date)}</td>
     <td data-label="Status">${row.source_status?esc(row.source_status):'Status missing'}</td></tr>`).join('')}</tbody></table></div>
    ${data.total>50?`<div class="actions service-pages"><button type="button" data-prev ${page===0?'disabled':''}>Previous</button>
    <button type="button" data-next ${(page+1)*50>=data.total?'disabled':''}>Next</button></div>`:''}`;
   const prev=results.querySelector('[data-prev]'), next=results.querySelector('[data-next]');
   if(prev)prev.onclick=()=>showPage(page-1);
   if(next)next.onclick=()=>showPage(page+1);
   for (const button of results.querySelectorAll('[data-row]')) button.onclick = () => {selectedButton=button; showDetail(data.rows[Number(button.dataset.row)]);};
  } catch(error) {
   if(current() && sequence===request){results.replaceChildren();status.textContent=error?.message || 'Could not load these records. Select Search to retry.';}
  } finally {if(current() && sequence===request)results.removeAttribute('aria-busy');}
 }

 function backToList() {
  ++detailRequest;detail.replaceChildren();results.hidden=false;form.hidden=false;status.hidden=false;heading.hidden=false;
  selectedButton?.focus();
 }

 async function showDetail(row) {
  const sequence=++detailRequest, fresh=()=>current() && sequence===detailRequest;
  results.hidden=true;form.hidden=true;status.hidden=true;heading.hidden=true;
  detail.innerHTML='<button type="button" data-back>Back to results</button><p role="status">Loading record…</p>';
  detail.querySelector('[data-back]').onclick=backToList;
  try {
   const isErp=row.origin==='erp';
   const src=isErp ? await client.rpc('service_portal_detail',{p_module:row.source_module,p_id:row.source_id}) :
    await client.from('service_history_records').select('*,organization:organizations(id,name,parent_id),staff_member:staff(user_id,display_name)').eq('source_module',row.source_module).eq('source_id',row.source_id).single();
   if(!fresh())return;
   if(src.error || !src.data)throw src.error || Error('This record could not be opened.');
   const record=src.data, native=record.native_fields, task=record.source_module==='task';
   const ticketId=task?(native['Related To Module']==='Ticket'?native['Related To Id']:null):record.source_id;
   const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   const taskAnchor=!isErp && task && uuid.test(record.source_id)?`<a href="https://anudha.sangamcrm.com/tasks/${record.source_id}" target="_blank" rel="noopener noreferrer">Open Sangam task</a>`:'';
   const caseAnchor=!isErp && uuid.test(ticketId||'')?`<a href="https://anudha.sangamcrm.com/tickets/${ticketId}" target="_blank" rel="noopener noreferrer">Open Sangam case</a>`:'';
   const refs=record.organization?`<button type="button" data-client>${esc(record.organization.name)}</button>`:'';
   detail.innerHTML=`<button type="button" data-back>Back to results</button><div class="heading"><div>
    <small>${task?'Engineering task':'Service case'} · ${serviceHistoryValue(record.source_status)}</small><h2 tabindex="-1">${esc(record.source_number)}</h2>
    <p>${esc(record.account || record.source_account || row.account || '')}</p></div></div>
    ${serviceRecordBody(record)}
    ${isErp?'<div class="actions"><button data-open-native type="button">Open workflow record</button></div>':
     `<details class="panel original-fields"><summary>Original record</summary><div class="actions">${refs}${taskAnchor}${caseAnchor}</div><dl class="history-fields">${Object.entries(native).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${serviceHistoryValue(v)}</dd></div>`).join('')}</dl></details>
     <div data-handoff></div>`}`;
   detail.querySelector('h2').focus();
   detail.querySelector('[data-back]').onclick=backToList;
   const clientLink=detail.querySelector('[data-client]');
   if(clientLink)clientLink.onclick=()=>goProfile(record.organization.parent_id?'branch':'client',record.verified_organization_id);
   const openWork=async(id,isCase)=>{
    if(isCase)return focusServiceCase(id);
    view='personal';personalSection='task';await render();
    if(me===actor && view==='personal')await openTeamTask(id);
   };
   if(isErp){detail.querySelector('[data-open-native]').onclick=()=>run(()=>openWork(row.source_id,!task));return;}
   if(!serviceHistoryOpen(record))return;
   const links=await client.from('service_history_handoffs').select('live_case_id,team_task_id,confirmed_at').eq('source_module',row.source_module).eq('source_id',row.source_id).maybeSingle();
   if(!fresh())return;
   const box=detail.querySelector('[data-handoff]');
   if(links.error){box.textContent='Could not check the ERP handoff. Reopen this record to retry.';return;}
   if(links.data){
    const link=links.data;
    box.innerHTML=`<p>Handoff confirmed · ${esc(link.confirmed_at)}</p><button type="button">Open linked ${link.live_case_id?'service case':'team task'}</button>`;
    box.querySelector('button').onclick=()=>run(()=>openWork(link.live_case_id||link.team_task_id,Boolean(link.live_case_id)));
   }else serviceHistoryHandoff(box,record,fresh,()=>showDetail(row));
  }catch(error){
   if(fresh()){detail.innerHTML='<button type="button" data-back>Back to results</button><p role="alert"></p>';detail.querySelector('p').textContent=error?.message || 'Could not open this record.';detail.querySelector('button').onclick=backToList;}
  }
 }

 form.onsubmit=event=>{event.preventDefault();filters=readFilters();showPage(0);};
 form.querySelector('[data-clear]').onclick=()=>{form.reset();filters=readFilters();showPage(0);};
 for(const button of root.querySelectorAll('[data-new]'))button.onclick=()=>run(()=>openServiceEngineeringEntry(button.dataset.new,async row=>{
  if(!current())return;await showPage(0);if(current())await showDetail(row);
 }),{origin:button});
 return showPage(0);
}

function serviceHistoryHandoff(box, record, current, reload) {
 const caseRecord=record.source_module==='case', targetName=caseRecord?'service case':'team task';
 box.innerHTML=`<p>Confirm with the engineer that this work is still outstanding. Select the open ERP ${targetName}${caseRecord?' with the correct customer and machine':''}. If it has not been entered, first use the usual ${caseRecord?'Service intake':'team task'} form.</p>
  <form class="history-search"><label>Find an open ${targetName}<input name="find" minlength="2" maxlength="160" required placeholder="${caseRecord?'Case number, customer or serial':'Task number, title or employee'}"></label><button>Find</button></form>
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
   options.innerHTML=`<form><label>Matching ${targetName}<select name="target" required><option value="">Choose a record</option>${rows.map((x,i)=>`<option value="${i}">${esc(x.number)} · ${esc(x.summary)}</option>`).join('')}</select></label>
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
