'use strict';

const engineeringProjects=['Abott Fund','CUAMM Project','DONATION','EN Project','Goal 3','IMF','MSD','NEST 360','Placement','RAS'];

function engineeringEntryFields(module,roster){
 const input=(name,type='text',attributes='',label=name)=>`<label><span>${esc(label)}</span><input name="${esc(name)}" type="${type}" ${attributes}></label>`;
 const area=(name,required=false)=>`<label><span>${esc(name)}</span><textarea name="${esc(name)}" maxlength="4000" ${required?'required':''}></textarea></label>`;
 const select=(label,name,options,attributes='')=>`<label><span>${esc(label)}</span><select name="${esc(name)}" ${attributes}>${options}</select></label>`;
 const empty=label=>`<option value="">${esc(label)}</option>`;
 const choices=items=>empty('Choose an option')+items.map(key=>inventoryOption(key,key)).join('');
 const account=(name,required)=>select(name,'organization',empty('Choose account'),`data-lookup-rows="organizations" ${required?'required':''}`);
 const product=(name,required)=>select(name,'product',empty('Choose product'),`data-lookup-rows="engineeringProducts" ${required?'required':''}`);
 const rosterOptions=roster.map(person=>inventoryOption(person.id,person.label,person.id===me.user_id)).join('');
 const owner=select('Owner','owner',empty('Choose Service engineer')+rosterOptions,'required');
 if(module==='case')return `<h3>Overview</h3><div class="grid">
  ${input('Fault','text','required minlength="2" maxlength="4000"')}${select('Project','Project',choices(engineeringProjects))}
  ${account('Account Name',true)}${select('Subject','Subject',choices(serviceClassifications))}
  ${select('Contact (optional)','contact',empty('Choose an account first'),'disabled')}${input('Phone Number','tel','maxlength="80"')}
  ${product('Product',true)}${input('Model','text','maxlength="200"')}
  ${area('Accessories',true)}${input('Serial Number','text','maxlength="200"')}
  <label><span>Task code (optional)</span><input name="Task Code" list="engineeringTaskCodes" maxlength="80"></label>
  <datalist id="engineeringTaskCodes">${serviceTaskCodes.map(code=>`<option value="${esc(code)}"></option>`).join('')}</datalist></div>
  <h3>Work Details</h3><div class="grid">
  ${input('Service Schedule','date',`min="${companyDate()}"`)}${input('Service Charges','text','maxlength="200"')}
  ${area('Problem Solution')}${area('Service Description')}
  ${input('Amount/Charges(Amount)','number','aria-label="Amount/Charges" min="0" max="9999999999999.99" step=".01"','Amount/Charges')}${area('Comment')}
  ${owner}${input('Status','text','readonly value="Active"')}</div>`;
 const multi=(label,type)=>`<div data-engineering-multi="${label}"><label><span>${label} (optional)</span><input name="${label}" type="${type}" maxlength="254"></label><button type="button" data-add-value>Add ${label.toLowerCase()}</button></div>`;
 return `<h3>Overview</h3><div class="grid">
  ${input('Subject','text','required minlength="2" maxlength="200"')}
  ${select('Related To','relationType',empty('Choose record type')+inventoryOption('Account','Account')+inventoryOption('Contact','Contact')+inventoryOption('Ticket','Service case'))}
  ${input('Due Date','datetime-local','required aria-description="Tanzania time"')}${input('Task No','text','readonly placeholder="Assigned when saved"')}
  <div data-relation="Account" hidden>${select('Related account','relatedAccount',empty('Choose account'),'data-lookup-rows="organizations" disabled')}</div>
  <div data-relation="Contact" hidden>${select('Related contact','relatedContact',empty('Choose contact'),'data-lookup-rows="engineeringContacts" disabled')}</div>
  <div data-relation="Ticket" hidden><label><span>Search case number</span><input type="search" name="caseQuery" maxlength="100" disabled></label>
   ${select('Related service case','relatedCase',empty('Enter a case number'),'disabled')}<small role="status" data-case-results></small></div></div>
  <h3>Detailed Summary</h3><div class="grid">${area('Description',true)}${input('Activity Status','text','readonly value="Inprocess"')}${area('Comments / History')}</div>
  <h3>User Info</h3><div class="grid">${owner}${select('Team','team',rosterOptions,'multiple size="4"')}</div>
  <h3>Technical Support Details</h3><div class="grid">${account('Company Name',false)}${product('Product Name',false)}
  ${input('Name','text','maxlength="200"')}${input('Model','text','maxlength="200"')}${multi('Phone','tel')}${multi('Email','email')}
  ${area('Issue Description')}${input('Serial Number','text','maxlength="200"')}</div>`;
}

function engineeringTaskRelations(form,current){
 const type=form.elements.relationType,caseQuery=form.elements.caseQuery,cases=form.elements.relatedCase,status=form.querySelector('[data-case-results]');
 let request=0,timer;
 type.onchange=()=>{
  ++request;clearTimeout(timer);
  for(const part of form.querySelectorAll('[data-relation]')){
   part.hidden=part.dataset.relation!==type.value;
   for(const control of part.querySelectorAll('select,input')){
    control.disabled=part.hidden;if(control.tagName==='SELECT')control.required=!part.hidden;
    if(part.hidden)control.value='';
   }
  }
  cases.innerHTML='<option value="">Enter a case number</option>';status.textContent='';
 };
 caseQuery.oninput=()=>{
  const n=++request,q=caseQuery.value.trim();
  clearTimeout(timer);cases.innerHTML='<option value="">Choose matching case</option>';status.textContent=q.length<2?'Enter at least two characters.':'Searching…';
  if(q.length<2)return;
  timer=setTimeout(async()=>{
   const fresh=()=>current()&&caseQuery.isConnected&&n===request&&type.value==='Ticket';
   try{
    const result=await client.rpc('service_engineering_case_choices',{p_query:q});
    if(!fresh())return;
    if(result.error||!Array.isArray(result.data))throw Error('Case search unavailable.');
    cases.innerHTML='<option value="">Choose matching case</option>'+result.data.map(row=>inventoryOption(row.id,row.label)).join('');
    status.textContent=result.data.length?(result.data.length===25?'First 25 matches. Refine the case number if needed.':''):'No matching cases.';
   }catch{if(fresh())status.textContent='Case search unavailable. Edit the number to retry.';}
  },180);
 };
}

function engineeringEntryPayload(form,module,id){
 const values=new FormData(form),field=name=>String(values.get(name)||'').trim();
 const names=module==='case'?['Fault','Accessories','Project','Subject','Task Code','Phone Number','Model','Serial Number','Service Schedule','Service Charges','Problem Solution','Service Description','Amount/Charges(Amount)','Comment']:
  ['Subject','Due Date','Description','Comments / History','Name','Model','Serial Number','Issue Description'];
 const fields=Object.fromEntries(names.map(name=>[name,field(name)]).filter(([,value])=>value!==''));
 if(module==='task')for(const name of ['Phone','Email']){const list=values.getAll(name).map(value=>String(value).trim()).filter(Boolean);if(list.length)fields[name]=list;}
 const relation=field('relationType'),relationField={Account:'relatedAccount',Contact:'relatedContact',Ticket:'relatedCase'}[relation];
 return {p_id:id,p_module:module,p_owner:field('owner'),p_team:values.getAll('team'),p_organization:field('organization')||null,
  p_product:field('product')||null,p_contact:field('contact')||null,p_relation_type:relation||null,p_relation_id:relationField?field(relationField)||null:null,p_fields:fields};
}

async function openServiceEngineeringEntry(module,onSaved){
 if(!['case','task'].includes(module))throw Error('Choose a case or an engineering task.');
 const actor=me,hash=location.hash,root=$('#content').firstElementChild,current=()=>me===actor&&view==='service'&&location.hash===hash&&root?.isConnected;
 const [result]=await Promise.all([client.rpc('service_engineering_roster'),listsLoaded?Promise.resolve():listsLoading||loadLists()]);
 if(!current())return;
 if(result.error)throw result.error;
 if(!listsLoaded||!Array.isArray(result.data))throw Error('Could not load the directory. Reopen the form to retry.');
 if(!result.data.length)throw Error('No active Service engineer is available to own this work.');
 // Share the ERP searchable picker and keep large directories out of the initial DOM.
 lookupRowSources.engineeringProducts=()=>products.filter(row=>!row.deleted_at).map(row=>({value:row.id,label:[row.name,row.sku].filter(Boolean).join(' · ')}));
 lookupRowSources.engineeringContacts=()=>contacts.filter(row=>row.status!=='incorrect'&&!row.deleted_at).map(row=>({value:row.id,label:[salesContactName(row.id),orgIndex.get(row.organization_id)?.name].filter(Boolean).join(' · ')}));
 const id=crypto.randomUUID(),title=module==='case'?'New service case':'New engineering task';
 const form=actionForm(title,engineeringEntryFields(module,result.data),async()=>{
  if(!current())throw Error('Reopen the form in the current Service workspace.');
  const saved=await client.rpc('save_service_engineering_entry',engineeringEntryPayload(form,module,id));
  if(!current())return;if(saved.error)throw saved.error;
  if(saved.data?.origin!=='erp'||saved.data.source_id!==id||saved.data.source_module!==module||!saved.data.source_number)throw Error('Could not confirm the saved record. Retry with these details.');
  try{await onSaved(saved.data);}catch{if(me===actor&&view==='service')message(`Saved ${saved.data.source_number}. Reopen the Service register to load its details.`,true);}
 },{submitLabel:module==='case'?'Save case':'Save task'});
 form.closest('dialog').dataset.dialogSize='large';
 if(module==='case'){
  const account=form.elements.organization,contact=form.elements.contact;
  account.onchange=()=>{contact.disabled=!account.value;contact.innerHTML='<option value="">Choose contact</option>'+serviceContactOptions(account.value);};
 }else{
  engineeringTaskRelations(form,current);
  for(const group of form.querySelectorAll('[data-engineering-multi]')){
   const first=group.querySelector('input'),add=group.querySelector('button');
   add.onclick=()=>{
    const count=group.querySelectorAll('input').length;if(count>=10)return;
    const label=document.createElement('label'),caption=document.createElement('span'),input=first.cloneNode(false);
    caption.textContent='Additional '+first.name.toLowerCase()+' (optional)';input.value='';label.append(caption,input);
    add.before(label);add.disabled=count+1>=10;input.focus();
   };
  }
 }
 return form;
}
