'use strict';

const accountOversightActions={staff_created:'Staff account created',signed_in:'Sign-in recorded',password_changed:'Password changed',password_reset:'Password reset',access_changed:'Access changed',role_changed:'Role changed',login_enabled:'Login enabled',login_disabled:'Login disabled',department_changed:'Department changed'};
const accountOversightStaffPageSize=8,accountOversightEventPageSize=50;
function accountOversightContext(node){
 const actor=me,userId=me?.user_id,role=me?.role,session=typeof sessionLoadEpoch==='undefined'?null:sessionLoadEpoch,navigation=typeof workspaceLeaveSequence==='undefined'?null:workspaceLeaveSequence;
 return ()=>!!actor&&me===actor&&me.user_id===userId&&me.role===role&&view==='staff'&&node.isConnected&&(typeof sessionLoadEpoch==='undefined'||sessionLoadEpoch===session)&&(typeof workspaceLeaveSequence==='undefined'||workspaceLeaveSequence===navigation);
}
async function bindAccountOversightEntry(){
 const entry=document.querySelector('[data-account-oversight-entry]');if(!entry||!me||view!=='staff')return;
 const actor=me,connected=()=>me===actor&&view==='staff'&&entry.isConnected,current=accountOversightContext(entry),request=entry.oversightRequest=(entry.oversightRequest||0)+1,active=()=>current()&&entry.oversightRequest===request;
 entry.replaceChildren();
 try{
  const result=await client.rpc('is_account_oversight_owner');if(!active())return;if(result.error)throw result.error;if(result.data!==true)return;
  entry.innerHTML='<button type="button" data-account-oversight-open>Account oversight</button>';
  entry.querySelector('button').onclick=()=>{if(connected())return openAccountOversight(entry);};
 }catch{
  if(!active())return;
  entry.innerHTML='<p role="status">Account oversight availability could not be checked.</p><button type="button" data-account-oversight-retry>Retry access check</button>';
  entry.querySelector('button').onclick=()=>{if(connected())return bindAccountOversightEntry();};
 }
}
function accountOversightDate(value,empty='Not recorded'){
 if(!value)return empty;const date=new Date(value);return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
}
function accountOversightName(person){return person?.display_name||person?.employee_id||'Employee name not set';}
function accountOversightArea(value){return accessAreas.find(([key])=>key===value)?.[1]||value;}
function accountOversightStaffHtml(rows,state){
 const terms=state.search.trim().toLowerCase().split(/\s+/).filter(Boolean),filtered=rows.filter(row=>terms.every(term=>`${accountOversightName(row)} ${row.employee_id||''}`.toLowerCase().includes(term)));
 const pages=Math.max(1,Math.ceil(filtered.length/accountOversightStaffPageSize));state.staffPage=Math.min(Math.max(0,state.staffPage),pages-1);
 const visible=filtered.slice(state.staffPage*accountOversightStaffPageSize,(state.staffPage+1)*accountOversightStaffPageSize);
 return `<p data-oversight-staff-count role="status" tabindex="-1">${filtered.length} ${filtered.length===1?'account':'accounts'} · Page ${state.staffPage+1} of ${pages}</p><div class="oversight-staff-grid">${visible.map(row=>`<article class="oversight-person"><h4>${esc(accountOversightName(row))}</h4><p class="oversight-employee-id">${row.employee_id?`Employee ID: ${esc(row.employee_id)}`:'Employee ID not assigned'}</p><div class="oversight-statuses"><span class="chip chip--${statusTone(row.active?'success':'inactive')}">Login ${row.active?'enabled':'disabled'}</span><span class="chip chip--${statusTone(row.must_change_password?'warning':'neutral')}">${row.must_change_password?'Password replacement needed':'No password replacement required'}</span></div><dl><div><dt>Last sign-in</dt><dd>${esc(accountOversightDate(row.last_sign_in_at))}</dd></div><div><dt>Role · Department</dt><dd>${esc(roleLabels[row.role]||row.role)} · ${esc(departmentLabel(row.department)||'No department')}</dd></div><div><dt>Workflow access</dt><dd>${row.role==='owner'?'Full owner access':row.access.length?row.access.map(area=>esc(accountOversightArea(area))).join(', '):'No workflow areas'}</dd></div></dl><button type="button" data-oversight-person="${esc(row.user_id)}" aria-label="View activity for ${esc(accountOversightName(row))}">View activity</button></article>`).join('')||'<p>No accounts match this name or employee ID.</p>'}</div><div class="actions oversight-pager" role="group" aria-label="Account pages"><button type="button" data-oversight-staff-page="previous" ${state.staffPage===0?'disabled':''}>Previous accounts</button><button type="button" data-oversight-staff-page="next" ${state.staffPage+1>=pages?'disabled':''}>Next accounts</button></div>`;
}
function accountOversightEventDetail(event){
 const details=event.details||{},changed=render=>`${render(details.before)} → ${render(details.after)}`;
 if(event.action==='role_changed')return changed(value=>roleLabels[value]||String(value??'Not set'));
 if(event.action==='department_changed')return changed(value=>departmentLabel(value)||'No department');
 if(event.action==='access_changed'&&details.field==='areas')return changed(value=>Array.isArray(value)&&value.length?value.map(accountOversightArea).join(', '):'No workflow areas');
 if(event.action==='access_changed'&&details.field==='accounting')return changed(value=>value===true?'Accounting enabled':'Accounting disabled');
 return '';
}
function accountOversightEventsHtml(events,staff){
 const people=new Map(staff.map(person=>[person.user_id,person]));
 return events.length?`<ol class="oversight-event-list">${events.map(event=>{
  const person=people.get(event.user_id),actor=people.get(event.actor_user_id),detail=accountOversightEventDetail(event);
  return `<li><div class="oversight-event-title"><strong>${esc(accountOversightActions[event.action]||'Account activity')}</strong><span>${esc(accountOversightDate(event.recorded_at))}</span></div><p>${esc(person?accountOversightName(person):`Unlisted account · ${event.user_id}`)}${person?.employee_id?` · ${esc(person.employee_id)}`:''}</p>${detail?`<p>${esc(detail)}</p>`:''}<p class="muted">${event.actor_user_id?`By ${esc(actor?accountOversightName(actor):`Unlisted account · ${event.actor_user_id}`)}`:'Actor not recorded'}</p></li>`;
 }).join('')}</ol>`:'<p>No recorded activity for this selection.</p>';
}
async function openAccountOversight(entry){
 const sourceCurrent=accountOversightContext(entry);if(!sourceCurrent())return;
 const existing=document.querySelector('[data-account-oversight-dialog]');if(existing?.open)return;
 const trigger=document.activeElement,dialog=document.createElement('dialog');dialog.className='account-oversight';dialog.setAttribute('data-account-oversight-dialog','');dialog.setAttribute('aria-label','Account oversight');
 dialog.innerHTML='<div class="oversight-heading"><div><p class="oversight-eyebrow">Private account review</p><h2>Account oversight</h2></div><button type="button" data-oversight-close>Close</button></div><p class="muted">Review staff account status and recorded activity. Passwords remain private.</p><p data-oversight-notice role="status">Checking access…</p><div data-oversight-content></div>';
 document.body.append(dialog);
 const state={request:0,eventRequest:0,staff:[],search:'',staffPage:0,userId:null,before:null,next:null,eventLoading:false},current=()=>sourceCurrent()&&dialog.isConnected&&dialog.open&&!dialog.inert;
 const close=bindWorkspaceDialogDismiss(dialog,{isBusy:()=>false,isDirty:()=>false});
 dialog.querySelector('[data-oversight-close]').onclick=close;dialog.addEventListener('close',()=>{state.request++;state.eventRequest++;dialog.remove();});showWorkspaceDialog(dialog,{size:'large',trigger});
 const notice=dialog.querySelector('[data-oversight-notice]'),content=dialog.querySelector('[data-oversight-content]');
 const renderStaff=focus=>{
  if(!current())return;const target=content.querySelector('[data-oversight-staff]');target.innerHTML=accountOversightStaffHtml(state.staff,state);
  target.querySelectorAll('[data-oversight-staff-page]').forEach(button=>button.onclick=()=>{if(!current())return;state.staffPage+=button.dataset.oversightStaffPage==='next'?1:-1;renderStaff(true);});
  target.querySelectorAll('[data-oversight-person]').forEach(button=>button.onclick=()=>{if(!current())return;state.userId=button.dataset.oversightPerson;content.querySelector('[data-oversight-filter]').value=state.userId;content.querySelector('[data-oversight-activity-title]').focus();return loadEvents(null);});
  if(focus)target.querySelector('[data-oversight-staff-count]').focus();
 };
 const loadEvents=async before=>{
  if(!current())return;
  const request=++state.eventRequest,load=state.request,userId=state.userId,active=()=>current()&&state.request===load&&state.eventRequest===request&&state.userId===userId;
  const results=content.querySelector('[data-oversight-events]'),status=content.querySelector('[data-oversight-events-status]'),older=content.querySelector('[data-oversight-older]'),latest=content.querySelector('[data-oversight-latest]');
  state.eventLoading=true;older.disabled=true;latest.disabled=true;status.setAttribute('role','status');status.textContent='Loading recorded activity…';results.replaceChildren();results.setAttribute('aria-busy','true');content.querySelector('[data-oversight-event-retry]')?.remove();
  try{
   const result=await client.rpc('account_oversight_events',{p_user_id:userId,p_before_id:before,p_limit:accountOversightEventPageSize});if(!active())return;if(result.error)throw result.error;
   const data=result.data;
   if(!data||!Array.isArray(data.events)||data.events.length>accountOversightEventPageSize||typeof data.has_more!=='boolean'||(data.has_more&&(!data.events.length||!/^\d+$/.test(String(data.next_before_id))||String(data.next_before_id)===String(before))))throw Error('Invalid activity response');
   state.before=before;state.next=data.has_more?data.next_before_id:null;results.innerHTML=accountOversightEventsHtml(data.events,state.staff);status.textContent=`${data.events.length} ${data.events.length===1?'event':'events'} shown${before?' · Older activity':' · Latest activity'}${data.has_more?'':' · End of recorded activity'}.`;
   older.disabled=!data.has_more;latest.disabled=before===null;
  }catch{
   if(!active())return;status.setAttribute('role','alert');status.textContent='Recorded activity could not be loaded. Retry this page.';
   results.innerHTML='<button type="button" data-oversight-event-retry>Retry activity</button>';results.querySelector('button').onclick=()=>{if(active())return loadEvents(before);};latest.disabled=before===null;
  }finally{if(active()){state.eventLoading=false;results.setAttribute('aria-busy','false');}}
 };
 const load=async()=>{
  if(!current())return;const request=++state.request;state.eventRequest++;const active=()=>current()&&state.request===request;
  content.replaceChildren();notice.setAttribute('role','status');notice.textContent='Checking access…';
  try{
   const access=await client.rpc('is_account_oversight_owner');if(!active())return;if(access.error)throw access.error;
   if(access.data!==true){entry.replaceChildren();notice.textContent='Account oversight is not available for this account.';return;}
   notice.textContent='Loading account status…';const result=await client.rpc('account_oversight_staff');if(!active())return;if(result.error)throw result.error;
   const data=result.data;if(!data||!Array.isArray(data.staff)||data.staff.length>1000||!data.tracking_started_at||data.staff.some(row=>!row||typeof row.user_id!=='string'||typeof row.active!=='boolean'||typeof row.must_change_password!=='boolean'||!Array.isArray(row.access)))throw Error('Invalid account response');
   state.staff=data.staff;if(!state.staff.some(person=>person.user_id===state.userId))state.userId=null;
   notice.textContent='';content.innerHTML=`<p class="oversight-coverage">Activity recording started ${esc(accountOversightDate(data.tracking_started_at))}. Earlier activity is not included. Last sign-in is the latest account timestamp available. A sign-in record does not confirm access to ERP pages or any work performed.</p><div class="oversight-section-heading"><h3>Staff accounts</h3><button type="button" data-oversight-refresh>Refresh account status</button></div><label class="oversight-search"><span>Find an account</span><input type="search" data-oversight-search placeholder="Name or employee ID" autocomplete="off" value="${esc(state.search)}"></label><div data-oversight-staff></div><section class="oversight-activity" aria-labelledby="oversight-activity-title"><h3 id="oversight-activity-title" data-oversight-activity-title tabindex="-1">Recorded activity</h3><label class="oversight-filter"><span>Employee</span><select data-oversight-filter><option value="">All staff</option>${state.staff.map(person=>`<option value="${esc(person.user_id)}"${person.user_id===state.userId?' selected':''}>${esc(accountOversightName(person))}${person.employee_id?` · ${esc(person.employee_id)}`:''}</option>`).join('')}</select></label><p class="muted">Read-only history · newest events first · up to ${accountOversightEventPageSize} per page</p><p data-oversight-events-status role="status"></p><div data-oversight-events></div><div class="actions oversight-pager" role="group" aria-label="Activity pages"><button type="button" data-oversight-latest disabled>Latest activity</button><button type="button" data-oversight-older disabled>Load older activity</button></div></section>`;
   content.querySelector('[data-oversight-refresh]').onclick=load;content.querySelector('[data-oversight-search]').oninput=event=>{if(!current())return;state.search=event.target.value;state.staffPage=0;renderStaff();};
   content.querySelector('[data-oversight-filter]').onchange=event=>{if(!current())return;state.userId=event.target.value||null;return loadEvents(null);};
   content.querySelector('[data-oversight-older]').onclick=()=>{if(current()&&!state.eventLoading&&state.next!==null)return loadEvents(state.next);};content.querySelector('[data-oversight-latest]').onclick=()=>{if(current()&&!state.eventLoading)return loadEvents(null);};
   renderStaff();await loadEvents(null);
  }catch{
   if(!active())return;notice.setAttribute('role','alert');notice.textContent='Account status could not be loaded. Retry to check access and load it again.';
   content.innerHTML='<button type="button" data-oversight-retry>Retry account status</button>';content.querySelector('button').onclick=load;
  }
 };
 await load();return dialog;
}
