'use strict';

const staffCallOutcomes={answered:'Answered',missed:'Missed',no_answer:'No answer',attempted:'Attempted',wrong_number:'Wrong number'};
const staffCallDirections={inbound:'Incoming',outbound:'Outgoing'};
const staffCallColumns='id,version,direction,outcome,occurred_at,work_line,remote_number,caller_name,note,organization_id,contact_id,handled_by,recorded_by,lead_id,converted_by,converted_at,callback_to_id,organizations(name,location),contacts(title,first_name,last_name)';
const staffCallsPageSize=25;
const staffCallsTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Dar_es_Salaam',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
let staffCallScreen=null;

function clearStaffCalls(){
 staffCallScreen?.root.replaceChildren();staffCallScreen=null;
 // The shared action dialog stays mounted between logins, including its dirty-form snapshot.
 if(!document.querySelector('#actionFields [data-staff-call-form]'))return;
 actionDialog.close();actionFields.replaceChildren();actionError.textContent='';
 actionSubmit=null;actionInitialValues='';actionFormActor=null;
}

function staffCallDialHref(value){
 const raw=String(value||'').trim();
 if(raw.length>60||!/^\+?[\d ().-]+$/.test(raw))return '';
 const digits=raw.replace(/\D/g,'');
 if(digits.length<6||digits.length>15)return '';
 return 'tel:'+(raw.startsWith('+')?'+':'')+digits;
}
function staffCallNumberKey(value){
 const dial=staffCallDialHref(value);
 if(!dial)return '';
 const number=libphonenumber.parsePhoneNumberFromString(dial.slice(4).replace(/^00/,'+'),'TZ');
 return number?.isPossible()?number.number:'';
}
function staffCallContactMatches(phone,rows){
 const number=staffCallNumberKey(phone);
 if(!number)return [];
 const tail=number.slice(-6);
 return rows.filter(row=>String(row.phone||'').replace(/\D/g,'').endsWith(tail)&&!row.deleted_at&&!['incorrect','deleted'].includes(row.status)&&
  staffCallNumberKey((row.country_code||'')+row.phone)===number);
}
function staffCallTimeInput(date){
 const parts=Object.fromEntries(staffCallsTime.formatToParts(date).map(({type,value})=>[type,value]));
 return companyDate(0,date)+'T'+parts.hour+':'+parts.minute;
}
function staffCallEditable(row){
 return !row.lead_id&&(row.recorded_by===me.user_id||me.role==='owner');
}
function staffCallCanConvert(row){
 return staffCallEditable(row)&&row.outcome==='answered'&&
  (!!row.organization_id||!!row.remote_number&&String(row.caller_name||'').trim().length>=2);
}
function staffCallCard(row){
 const org=row.organizations,contact=row.contacts;
 const person=contact?[contact.title==='N/A'?'':contact.title,contact.first_name,contact.last_name].filter(Boolean).join(' '):row.caller_name;
 const clientName=org?[org.name,org.location].filter(Boolean).join(' · '):'';
 const title=person||clientName||row.remote_number||'Unknown caller';
 const canReturn=row.direction==='inbound'&&['missed','wrong_number'].includes(row.outcome);
 const buttons=[];
 if(staffCallEditable(row))buttons.push('<button type="button" data-call-action="edit">Edit call</button>');
 if(canReturn&&(row.remote_number||row.organization_id))buttons.push('<button type="button" data-call-action="callback">Log callback</button>');
 if(canReturn)buttons.push('<button type="button" data-call-action="returns">View callbacks</button>');
 if(row.lead_id)buttons.push('<button type="button" data-call-action="lead">Open lead</button>');
 else if(staffCallCanConvert(row))buttons.push('<button type="button" data-call-action="convert">Create lead</button>');
 return `<article class="card" data-call-id="${esc(row.id)}">
 <div class="heading"><div><small>${esc(staffCallDirections[row.direction])}${row.callback_to_id?' · Callback':''}</small><h2>${esc(title)}</h2>
 <p>${esc(staffCallsTime.format(new Date(row.occurred_at)))} EAT · ${esc(row.work_line)}</p></div>
 <span class="tag">${esc(staffCallOutcomes[row.outcome])}</span></div>
 <div class="details"><div><small>Customer number</small>${esc(row.remote_number||'Unavailable')}</div>
 <div><small>Client / branch</small>${esc(clientName||'Unidentified')}</div>
 <div><small>${row.handled_by===row.recorded_by?'Handled and logged by':'Handled by'}</small>${esc(row.handled_by?employeeName(row.handled_by):'Unanswered')}</div>
 ${row.handled_by!==row.recorded_by?`<div><small>Logged by</small>${esc(employeeName(row.recorded_by))}</div>`:''}
 <div><small>Lead</small>${row.lead_id?'Converted by '+esc(employeeName(row.converted_by))+' · '+esc(staffCallsTime.format(new Date(row.converted_at)))+' EAT':'Not converted'}</div></div>
 ${row.note?`<p>${esc(row.note)}</p>`:''}<div class="actions">${buttons.join('')}</div></article>`;
}
function staffCallCurrent(screen){
 return !!screen&&staffCallScreen===screen&&screen.root.isConnected&&me===screen.actor&&
  sessionLoadEpoch===screen.session&&view==='leads'&&leadSection==='calls'&&hasArea('leads');
}

async function renderStaffCalls(){
 if(!me||view!=='leads'||leadSection!=='calls'||!hasArea('leads'))return;
 const header=workspacePageHeader({title:'Call register',subtitle:'Staff log work calls here. Dial only opens the phone app without saving a call.',actions:'<button type="button" data-call-new="outbound">Outgoing work call</button><button type="button" class="primary-action" data-call-new="inbound">Log incoming</button>'});
 const staff=[...employeeDirectory.values()].sort((a,b)=>employeeName(a.user_id).localeCompare(employeeName(b.user_id)));
 $('#content').innerHTML=`<section class="leads-workspace" id="staffCalls">${header}
 <form data-call-filters class="card"><div class="grid">
 <label><span>Customer number</span><input type="tel" name="phone" maxlength="60" placeholder="Full phone number"></label>
 <label><span>Work line</span><input name="workLine" maxlength="80" placeholder="Office line name or number"></label>
 <label><span>Logged by</span><select name="employee"><option value="">All employees</option>${staff.map(row=>inventoryOption(row.user_id,employeeName(row.user_id))).join('')}</select></label>
 <label><span>Lead conversion</span><select name="conversion"><option value="">All calls</option><option value="yes">Converted</option><option value="no">Not converted</option></select></label></div>
 <div class="actions"><button type="submit">Apply filters</button><button type="button" data-call-reset>Clear filters</button></div></form>
 <div data-call-notice role="status"></div><div data-call-results></div></section>`;
 const root=$('#staffCalls'),filters=root.querySelector('[data-call-filters]');
 const screen={root,actor:me,session:sessionLoadEpoch,page:0,phone:'',workLine:'',employee:'',conversion:'',callbackId:'',request:0,rows:[]};
 staffCallScreen=screen;
 filters.onsubmit=event=>{
  event.preventDefault();if(!staffCallCurrent(screen))return;
  const raw=filters.elements.phone.value.trim(),digits=raw.replace(/\D/g,'');
  if(raw&&!staffCallDialHref(raw)){
   filters.elements.phone.setCustomValidity('Enter a full phone number with 6 to 15 digits.');filters.elements.phone.reportValidity();return;
  }
  screen.phone=digits;screen.workLine=filters.elements.workLine.value.trim();screen.employee=filters.elements.employee.value;screen.conversion=filters.elements.conversion.value;
  screen.callbackId='';screen.page=0;return loadStaffCallPage(screen);
 };
 filters.elements.phone.oninput=()=>filters.elements.phone.setCustomValidity('');
 filters.querySelector('[data-call-reset]').onclick=()=>{
  if(!staffCallCurrent(screen))return;
  filters.reset();filters.elements.phone.setCustomValidity('');screen.phone='';screen.workLine='';screen.employee='';screen.conversion='';screen.callbackId='';screen.page=0;
  return loadStaffCallPage(screen);
 };
 root.querySelectorAll('[data-call-new]').forEach(button=>button.onclick=()=>run(()=>openStaffCallEditor(screen,{direction:button.dataset.callNew}),{origin:button,busyLabel:'Opening…'}));
 return loadStaffCallPage(screen);
}
async function loadStaffCallPage(screen){
 if(!staffCallCurrent(screen))return;
 const request=++screen.request,results=screen.root.querySelector('[data-call-results]');
 const current=()=>staffCallCurrent(screen)&&screen.request===request;
 results.setAttribute('aria-busy','true');results.innerHTML='<p role="status">Loading calls…</p>';
 try{
  let query=client.from('staff_calls').select(staffCallColumns,{count:'exact'});
  if(screen.phone){
   const digits=screen.phone,variants=[digits];
   if(/^0[1-9]\d{8}$/.test(digits))variants.push('255'+digits.slice(1),'00255'+digits.slice(1));
   else if(/^(?:00)?255[1-9]\d{8}$/.test(digits))variants.push('0'+digits.slice(-9),'255'+digits.slice(-9),'00255'+digits.slice(-9));
   query=query.in('remote_digits',variants);
  }
  if(screen.workLine)query=query.ilike('work_line','%'+screen.workLine.replace(/[\\%_*]/g,'\\$&')+'%');
  if(screen.employee)query=query.eq('recorded_by',screen.employee);
  if(screen.conversion==='yes')query=query.not('lead_id','is',null);
  if(screen.conversion==='no')query=query.is('lead_id',null);
  if(screen.callbackId)query=query.eq('callback_to_id',screen.callbackId);
  const first=screen.page*staffCallsPageSize;
  const {data,count,error}=await query.order('occurred_at',{ascending:false}).order('id',{ascending:false}).range(first,first+staffCallsPageSize-1);
  if(!current())return;
  if(error)throw error;
  if(!Array.isArray(data)||!Number.isSafeInteger(count)||count<0)throw Error('The call list could not be verified.');
  const pages=Math.max(1,Math.ceil(count/staffCallsPageSize));
  if(screen.page>=pages){screen.page=pages-1;return loadStaffCallPage(screen);}
  screen.rows=data;
  const label=screen.callbackId?'callback attempts':'calls';
  results.innerHTML=`<p role="status">${count} ${label}</p>${data.map(staffCallCard).join('')||`<p class="empty">No ${label} match.</p>`}
   ${pages>1?`<div class="actions"><button type="button" data-call-page="-1" ${screen.page===0?'disabled':''}>Previous</button>
   <span>Page ${screen.page+1} of ${pages}</span><button type="button" data-call-page="1" ${screen.page+1>=pages?'disabled':''}>Next</button></div>`:''}`;
  results.querySelectorAll('[data-call-page]').forEach(button=>button.onclick=()=>{
   if(!current())return;screen.page+=Number(button.dataset.callPage);return loadStaffCallPage(screen);
  });
  results.querySelectorAll('[data-call-action]').forEach(button=>button.onclick=()=>{
   if(!current())return;
   const row=screen.rows.find(call=>call.id===button.closest('[data-call-id]').dataset.callId);
   return run(()=>staffCallAction(screen,row,button.dataset.callAction),{origin:button});
  });
 }catch(error){
  if(!current())return;
  screen.rows=[];results.innerHTML=`<p class="notice error" role="alert">Calls could not load. ${esc(error.message||'Check your connection.')}</p><button type="button">Retry</button>`;
  results.querySelector('button').onclick=()=>loadStaffCallPage(screen);
 }finally{if(current())results.setAttribute('aria-busy','false');}
}
function staffCallAction(screen,row,action){
 if(!row||!staffCallCurrent(screen))return;
 if(action==='lead'&&row.lead_id){focusLead(row.lead_id);return render();}
 if(action==='edit'&&staffCallEditable(row))return openStaffCallEditor(screen,row,true);
 if(action==='callback')return openStaffCallEditor(screen,{direction:'outbound',callback_to_id:row.id,organization_id:row.organization_id,
  contact_id:row.contact_id,remote_number:row.remote_number,work_line:row.work_line,caller_name:row.caller_name});
 if(action==='returns'){
  screen.root.querySelector('[data-call-filters]').reset();screen.phone='';screen.workLine='';screen.employee='';screen.conversion='';screen.callbackId=row.id;screen.page=0;
  return loadStaffCallPage(screen);
 }
 if(action==='convert'&&staffCallCanConvert(row)){
  return actionForm('Create lead from call','<label data-staff-call-form><span>What does the customer need?</span><input name="subject" required minlength="2" maxlength="300"></label>',async values=>{
   if(!staffCallCurrent(screen))throw Error('Reopen this call before creating a lead.');
   const {data,error}=await client.rpc('convert_staff_call_to_lead',{p_call_id:row.id,p_subject:values.subject});
   if(!staffCallCurrent(screen))return;if(error)throw error;
   if(typeof data!=='string'||!data)throw Error('Lead creation could not be confirmed. Retry this call.');
   screen.root.querySelector('[data-call-notice]').textContent='Lead created.';
   await loadStaffCallPage(screen);
  });
 }
}

function openStaffCallForContact(contact){
 const screen=staffCallScreen;
 if(!staffCallCurrent(screen)||!contact||contact.deleted_at||contact.status==='incorrect')return;
 return openStaffCallEditor(screen,{direction:'outbound',outcome:'attempted',organization_id:contact.organization_id,contact_id:contact.id,
  remote_number:contact.phone?(contact.country_code||'')+contact.phone:''});
}
function staffCallOutcomeOptions(direction,selected){
 const allowed=direction==='inbound'?['answered','missed','wrong_number']:['attempted','answered','no_answer','wrong_number'];
 return '<option value="">Choose outcome</option>'+allowed.map(key=>inventoryOption(key,staffCallOutcomes[key],selected===key)).join('');
}
async function openStaffCallEditor(screen,row,editing=false){
 if(!staffCallCurrent(screen))return;
 if(!listsLoaded){await (listsLoading||loadLists());if(!staffCallCurrent(screen))return;if(!listsLoaded)throw Error('Client records could not load. Reopen the form.');}
 const id=editing?row.id:crypto.randomUUID(),version=editing?row.version:0;
 const initialDate=row.occurred_at?new Date(row.occurred_at):new Date(),initialTime=staffCallTimeInput(initialDate);
 const direction=row.direction,phoneRequired=direction==='outbound';
 const title=editing?'Edit '+staffCallDirections[direction].toLowerCase()+' call':row.callback_to_id?'Log callback':direction==='inbound'?'Log incoming call':'Log outgoing call';
 const form=actionForm(title,`${direction==='outbound'&&!editing?'<p><a data-call-dial-only hidden>Dial only</a> <small data-call-dial-help hidden>Opens the phone app without saving.</small></p>':''}<div class="grid" data-staff-call-form>
 <label><span>Outcome</span><select name="outcome" required>${staffCallOutcomeOptions(direction,row.outcome)}</select></label>
 <label><span>Work line</span><input name="workLine" required maxlength="80" placeholder="Office line name or number" value="${esc(row.work_line||'')}"></label>
 <label><span>Call time (East Africa Time)</span><input name="occurred" type="datetime-local" required value="${esc(initialTime)}"></label>
 <label><span>Customer number${phoneRequired?'':' (optional)'}</span><input type="tel" name="remote" ${phoneRequired?'required':''} maxlength="60" value="${esc(row.remote_number||'')}"></label>
 <label><span>Caller name (optional)</span><input name="caller" maxlength="200" value="${esc(row.caller_name||'')}"></label></div>
 <div data-call-match aria-live="polite"></div><div class="grid">
 <label><span>Client / branch (optional)</span><select name="organization" data-lookup-rows="organizations"><option value="">Unidentified client</option>${salesOrganizationOptions(row.organization_id||'')}</select></label>
 <label><span>Contact (optional)</span><select name="contact"><option value="">No named contact</option>${salesContactOptions(row.organization_id||'',row.contact_id||'')}</select></label></div>
 <label><span>Notes (optional)</span><textarea name="note" maxlength="2000" rows="2">${esc(row.note||'')}</textarea></label>`,async values=>{
  if(!staffCallCurrent(screen))throw Error('Reopen the register before saving this call.');
  const remote=values.remote||'';
  if(remote&&!staffCallDialHref(remote))throw Error('Enter a phone number with 6 to 15 digits, spaces or standard phone punctuation.');
  const time=values.occurred===initialTime?(row.occurred_at||initialDate.toISOString()):new Date(values.occurred+'+03:00').toISOString();
  const fields={direction,outcome:values.outcome,occurred_at:time,work_line:values.workLine,remote_number:remote,
   caller_name:values.caller,organization_id:values.organization||null,contact_id:values.contact||null,note:values.note,callback_to_id:row.callback_to_id||null};
  let result;
  try{result=await client.rpc('save_staff_call',{p_id:id,p_expected_version:version,p_fields:fields});}
  catch{if(!staffCallCurrent(screen))return;throw Error('The save could not be confirmed. Retry with the same entries.');}
  const {data,error}=result;
  if(!staffCallCurrent(screen))return;if(error)throw error;
  if(data!==id)throw Error('The save could not be confirmed. Retry with the same entries.');
  const notice=screen.root.querySelector('[data-call-notice]');notice.textContent='Call saved. ';
  if(direction==='outbound'&&values.outcome==='attempted'&&remote){
   const dial=document.createElement('a');dial.href=staffCallDialHref(remote);dial.textContent='Open dialer for '+remote;notice.append(dial);
  }
  await loadStaffCallPage(screen);
 });
 const {organization,contact,remote}=form.elements,matchBox=form.querySelector('[data-call-match]');
 const setSaveLabel=()=>{form.querySelector('[type="submit"]').textContent=form.elements.outcome.value==='attempted'?'Save work call attempt':'Save work call';};
 const setDialLink=()=>{
  const link=form.querySelector('[data-call-dial-only]');if(!link)return;
  const href=staffCallDialHref(remote.value);if(href)link.href=href;else link.removeAttribute('href');
  link.hidden=!href;form.querySelector('[data-call-dial-help]').hidden=!href;
 };
 const updateContacts=(id='')=>{contact.innerHTML='<option value="">No named contact</option>'+salesContactOptions(organization.value,id);contact.value=id;};
 const showMatch=()=>{
  matchBox.replaceChildren();
  const matches=staffCallContactMatches(remote.value,contacts);
  if(matches.length>1){matchBox.textContent='Several contacts share this number. Choose the client and contact below.';return;}
  const match=matches[0];if(!match||match.id===contact.value)return;
  const org=orgIndex.get(match.organization_id);if(!org)return;
  const choose=document.createElement('button');choose.type='button';
  choose.textContent='Use matching contact: '+salesContactName(match.id)+' · '+[org.name,org.location].filter(Boolean).join(' · ');
  choose.onclick=()=>{if(!staffCallCurrent(screen)||!choose.isConnected)return;
   organization.innerHTML='<option value="">Unidentified client</option>'+salesOrganizationOptions(org.id);
   organization.value=org.id;updateContacts(match.id);showMatch();
  };matchBox.append(choose);
 };
 organization.onchange=()=>{updateContacts();showMatch();};
 form.elements.outcome.onchange=setSaveLabel;setSaveLabel();
 contact.onchange=showMatch;remote.oninput=()=>{setDialLink();matchBox.replaceChildren();};remote.onchange=showMatch;setDialLink();showMatch();
 return form;
}
