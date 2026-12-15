'use strict';

function serviceHistoryOpen(record) {
 return record.source_module === 'case' && record.source_status === 'Active' ||
        record.source_module === 'task' && record.source_status === 'Inprocess';
}

function serviceHistoryValue(value) {
 if (value === undefined || value === null || value === '') return '<span class="muted">—</span>';
 return esc(typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
}

function serviceHistoryRegister() {
 const actor = me, container = $('#content');
 container.innerHTML = `<section class="service-history-register"><div class="heading"><div><h1>Service history</h1>
  <p class="muted">Find original Sangam cases and tasks by number, engineer, account, subject, equipment or status.</p></div></div>
  <form class="history-search panel"><label>Search records<input name="search" maxlength="200" type="search" placeholder="Number, engineer or account"></label>
  <label>Record type<select name="module"><option value="all">Cases and tasks</option><option value="case">Cases</option><option value="task">Tasks</option></select></label>
  <button type="submit">Search</button></form><div class="history-results" aria-live="polite"></div>
  <section class="history-detail" aria-label="Record details"></section></section>`;
 const root = container.firstElementChild, form = root.querySelector('form'), results = root.querySelector('.history-results'), detail = root.querySelector('.history-detail');
 const current = () => root.isConnected && me === actor && view === 'service' && serviceSection === 'history';
 let page = 0, query = '', module = 'all', request = 0, detailRequest = 0, selectedButton;
 const errorText = error => error?.message || 'Could not load the requested record. Try again.';

 async function showPage(n) {
  const sequence = ++request;
  ++detailRequest;
  detail.replaceChildren();
  results.textContent = 'Loading history…';
  try {
   const response = await client.rpc('service_history_page', {p_search:query,p_module:module,p_page:n});
   if (!current() || sequence !== request) return;
   if (response.error) throw response.error;
   const data = response.data;
   if (!data || !Array.isArray(data.rows) || data.rows.length>50 || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.page)) throw Error('Unexpected history response. Refresh the search.');
   page = data.page;
   if (!data.rows.length) { results.textContent = 'No matching history records.'; return; }
   results.innerHTML = `<p class="count">${page*50+1}–${page*50+data.rows.length} of ${data.total.toLocaleString()} records</p>
    <div class="history-table"><table><thead><tr><th>Original number</th><th>Engineer</th><th>Account or subject</th><th>CRM status</th></tr></thead>
    <tbody>${data.rows.map((row,i)=>`<tr><td><button type="button" data-row="${i}">${esc(row.source_number)}</button><small>${row.source_module==='case'?'Case':'Task'}</small></td>
     <td>${serviceHistoryValue(row.source_owner)}</td><td>${row.account?`<strong>${esc(row.account)}</strong><br>`:''}${serviceHistoryValue(row.title)}</td>
     <td>${serviceHistoryValue(row.source_status)}</td></tr>`).join('')}</tbody></table></div>
    <div class="actions"><button type="button" data-prev ${page===0?'disabled':''}>Previous</button>
    <button type="button" data-next ${(page+1)*50>=data.total?'disabled':''}>Next</button></div>`;
   results.querySelector('[data-prev]').onclick = () => showPage(page-1);
   results.querySelector('[data-next]').onclick = () => showPage(page+1);
   for (const button of results.querySelectorAll('[data-row]')) button.onclick = () => { selectedButton=button; showDetail(data.rows[Number(button.dataset.row)]); };
  } catch (error) { if(current() && sequence===request) results.textContent=errorText(error); }
 }

 async function showDetail(row) {
  const sequence = ++detailRequest;
  const fresh = () => current() && sequence === detailRequest;
  detail.innerHTML = '<p role="status">Loading original record…</p>';
  try {
   const [src, links] = await Promise.all([
    client.from('service_history_records').select('*,organization:organizations(id,name,parent_id),staff_member:staff(user_id,display_name)').eq('source_module',row.source_module).eq('source_id',row.source_id).single(),
    client.from('service_history_handoffs').select('live_case_id,team_task_id,confirmed_at').eq('source_module',row.source_module).eq('source_id',row.source_id).maybeSingle()
   ]);
   if (!fresh()) return;
   if (src.error || links.error) throw src.error || links.error;
   const record = src.data, link = links.data, native = record.native_fields;
   const ticketId = record.source_module === 'case' ? record.source_id : native['Related To Module'] === 'Ticket' ? native['Related To Id'] : null;
   const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   const taskAnchor = record.source_module==='task' && uuid.test(record.source_id) ? `<a href="https://anudha.sangamcrm.com/tasks/${record.source_id}" target="_blank" rel="noopener noreferrer">Open Sangam task</a>` : '';
   const caseAnchor = uuid.test(ticketId||'') ? `<a href="https://anudha.sangamcrm.com/tickets/${ticketId}" target="_blank" rel="noopener noreferrer">Open Sangam case</a>` : '';
   results.hidden = true;
   form.hidden = true;
   detail.innerHTML = `<button type="button" data-back>Back to results</button><div class="heading"><div><small>${record.source_module==='case'?'Sangam case':'Sangam task'}</small>
    <h2 tabindex="-1">${esc(record.source_number)}</h2><p>${serviceHistoryValue(record.title)}</p></div><div class="actions">${taskAnchor}${caseAnchor}</div></div>
    <div class="panel"><h3>ERP handoff</h3><div data-handoff></div></div>
    <div class="panel"><h3>Original CRM fields</h3><dl class="history-fields">${Object.entries(native).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${typeof v==='string' && v.length>700 ? `<details><summary>Read full field (${v.length.toLocaleString()} characters)</summary>${serviceHistoryValue(v)}</details>` : serviceHistoryValue(v)}</dd></div>`).join('')}</dl></div>
    <div class="panel"><h3>Verified ERP references</h3><dl class="history-fields"><div><dt>Staff</dt><dd>${record.verified_staff_id?`${serviceHistoryValue(record.staff_member?.display_name||record.source_owner)}<br><small>${esc(record.verified_staff_id)}</small>`:'—'}</dd></div>
     <div><dt>Client</dt><dd>${record.organization?`<button type="button" data-client>${esc(record.organization.name)}</button><br>`:''}${serviceHistoryValue(record.verified_organization_id)}</dd></div></dl></div>`;
   detail.querySelector('h2').focus();
   const clientLink = detail.querySelector('[data-client]');
   if(clientLink) clientLink.onclick=()=>goProfile(record.organization.parent_id?'branch':'client',record.verified_organization_id);
   detail.querySelector('[data-back]').onclick = () => { ++detailRequest;detail.replaceChildren();results.hidden=false;form.hidden=false;selectedButton?.focus(); };
   const box = detail.querySelector('[data-handoff]');
   if (link) {
    box.innerHTML = `<p>Confirmed handoff · ${esc(link.confirmed_at)}</p><button type="button">Open linked ${link.live_case_id?'service case':'team task'}</button>`;
    box.querySelector('button').onclick = () => run(async()=>{
      if(link.live_case_id) return focusServiceCase(link.live_case_id);
      view='personal';personalSection='task';await render();if(me===actor && view==='personal') await openTeamTask(link.team_task_id);
    });
   } else if (serviceHistoryOpen(record)) {
    serviceHistoryHandoff(box, record, fresh, () => showDetail(row));
   } else box.textContent='Historical record. The original CRM status is retained.';
  } catch(error) {if(fresh()) detail.textContent=errorText(error);}
 }

 form.onsubmit = event => {event.preventDefault();query=form.elements.search.value.trim();module=form.elements.module.value;showPage(0);};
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
