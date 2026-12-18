'use strict';
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// The first screen after sign-in is the Dashboard; a client link (#/clients, #/client/…, #/branch/…) opens that page.
let client,me,organizations=[],contacts=[],products=[],duplicates=new Map(),selected='',view=/^#\/(clients|client|branch)\b/.test(location.hash)?'contacts':'dashboard',filter='all',search='',page=0,editing=null,busy=false;
let orgIndex=new Map(),childrenByParent=new Map();
let contactIssues=new Map(),accountIssues=new Map(),accountReviewCounts=new Map();
const normalize=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function message(s,error=false){if(typeof actionFeedbackMessage==='function'&&actionFeedbackMessage(s,error))return;$('#notice').textContent=s;$('#notice').className=s?(error?'notice error':'notice'):''}
// #editor and #actionEditor are built once when the page loads; every other dialog belongs to one sign-in.
function clear(){if(typeof clearWorkspaceQuestions==='function')clearWorkspaceQuestions();if(typeof clearActionFeedback==='function')clearActionFeedback(true);clearEmployeeNames();if(typeof clearLeads==='function')clearLeads();if(typeof clearCoreSession==='function')clearCoreSession();if(typeof clearPendingStock==='function')clearPendingStock();if(typeof clearWorkAssignments==='function')clearWorkAssignments();if(typeof clearReports==='function')clearReports();if(typeof clearTravel==='function')clearTravel();if(typeof clearCustomerRequests==='function')clearCustomerRequests();if(typeof clearPurchasing==='function')clearPurchasing();if(typeof clearStockCount==='function')clearStockCount();if(typeof clearTallyInvoices==='function')clearTallyInvoices();if(typeof clearDashboard==='function')clearDashboard();if(typeof clearNotificationBell==='function')clearNotificationBell();if(typeof clearPackingQueue==='function')clearPackingQueue();organizations=[];contacts=[];products=[];duplicates.clear();me=null;$('#nav').hidden=true;$('#identity').innerHTML='';document.querySelectorAll('dialog').forEach(dialog=>{dialog.close();if(dialog.id!=='editor'&&dialog.id!=='actionEditor')dialog.remove()});$('#fields').innerHTML=''}
function clearCoreSession(){$('#billingExercise')?.remove();clearWorkspaceStockTransition();if(typeof clearWorkspaceSearch==='function')clearWorkspaceSearch();clearWorkspaceNavigation();if(typeof clearClientDirectory==='function')clearClientDirectory();if(typeof clearRecycleBin==='function')clearRecycleBin();if(typeof clearProjectApprovals==='function')clearProjectApprovals();if(typeof clearWorkspaceRefresh==='function')clearWorkspaceRefresh();if(typeof clearCustomerContracts==='function')clearCustomerContracts();if(typeof clearProductPricing==='function')clearProductPricing();sessionLoadEpoch++;listsEpoch++;listsLoaded=false;listsLoading=null;selected='';search='';page=0;editing=null;orgIndex.clear();childrenByParent.clear();contactIssues.clear();accountIssues.clear();accountReviewCounts.clear();if(typeof clearInventoryOperations==='function')clearInventoryOperations();if(typeof clearTallyStockReview==='function')clearTallyStockReview();if(typeof clearServiceWorkflow==='function')clearServiceWorkflow();if(typeof clearSalesDelivery==='function')clearSalesDelivery();if(typeof clearBooks==='function')clearBooks();if(typeof clearBranchHistory==='function')clearBranchHistory();if(typeof clearPersonalWorkspace==='function')clearPersonalWorkspace();if(typeof clearTeamTasks==='function')clearTeamTasks();if(typeof clearDeadlineRequests==='function')clearDeadlineRequests();if(typeof clearFinancialImport==='function')clearFinancialImport();if(typeof clearOpeningReceivables==='function')clearOpeningReceivables();if(typeof clearReturnCreditPosting==='function')clearReturnCreditPosting();}
function field(name,label,value='',type='text',required=false){return `<label><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} maxlength="200"></label>`}
function setup(){clear();$('#content').innerHTML='<div class="login card"><small>ANUDHA · FIRST RELEASE</small><h1>Connect your workspace</h1><p>Contacts and inventory, with individual staff logins.</p><p class="warning">The secure backend is not connected yet. Real records and staff access are not live.</p><p>Your administrator must complete the free Supabase setup and add the public project URL and publishable key to config.js.</p><a href="https://supabase.com/dashboard" target="_blank" rel="noopener">Open Supabase setup ↗</a></div>'}
function login(){if(typeof listCacheClear==='function')listCacheClear();clear();message('');$('#content').innerHTML=`<form id="login" class="login card"><small>ANUDHA WORKSPACE</small><h1>Welcome back</h1><p class="muted">Sign in with your employee ID or your work email.</p><label><span>Employee ID or work email</span><input name="email" type="text" required maxlength="200" autocomplete="username" autocapitalize="none" spellcheck="false"></label><label><span>Password</span><input name="password" type="password" required maxlength="200" autocomplete="current-password"></label><button type="submit">Sign in</button><p class="muted">Forgot your password or employee ID? Ask your administrator to help you sign in.</p></form>`;$('#login').onsubmit=async e=>{e.preventDefault();await run(async()=>{let f=new FormData(e.target),r=await client.auth.signInWithPassword({email:employeeLoginEmail(f.get('email')),password:f.get('password')});if(r.error){if(r.error.code==='invalid_credentials'||/invalid login credentials/i.test(r.error.message))throw Error('Check your employee ID or work email and password. Ask your administrator for a password reset if you still cannot sign in.');throw r.error;}await load()})}}
// filter (optional) narrows the rows on the server, e.g. q=>q.eq('status','open'); paging stays by id.
// The first page brings the row count. Small lists and cache deltas use one request; remaining full pages
// arrive in parallel. Reading stops only at a short page, so a stale count cannot cut the list short.
async function all(table,columns,filter){const out=[];for(let offset=0,size=1,round=0,total=null;;round++){const batches=await Promise.all(Array.from({length:size},(_,n)=>{let query=client.from(table).select(columns,round===0&&n===0?{count:'exact'}:undefined);if(filter)query=filter(query);return query.order('id').range(offset+n*1000,offset+n*1000+999);}));for(const r of batches){if(r.error)throw r.error;}if(round===0)total=batches[0].count;for(const r of batches){out.push(...r.data);if(r.data.length<1000)return out;}offset+=size*1000;size=total!=null?Math.min(4,Math.max(1,Math.floor((total-offset)/1000)+1)):4;}}
// Legacy editors share the client, contact and product lists. Self-contained paged routes do not load them.
// The October browser cache stays intact; later visits fetch only changed rows.
let listsLoaded=false,listsLoading=null,listsEpoch=0,sessionLoadEpoch=0;
const listColumns={organizations:'id,name,location,type,parent_id,approval_status',contacts:'id,organization_id,title,first_name,last_name,position,phone_country,country_code,phone,email,status,reason,revision',products:'id,name,sku,source,match_id,match_status,revision,deleted_at'};
async function fetchLists(userId){
 const C=listColumns,startedAt=Date.now(),cached=typeof listCacheRead==='function'?await listCacheRead(userId):null;
 try{
  if(cached){
   // Changed rows only, archived ones included so they can leave the list.
   const changed=(table,cols)=>all(table,cols,q=>listCacheChanged(q,cached.since[table],cached.checkpoints?.[table]));
   const [od,cd,pd]=await Promise.all([changed('organizations',C.organizations+',deleted_at,updated_at'),changed('contacts',C.contacts+',deleted_at,updated_at'),changed('products',C.products+',updated_at')]);
   const o=listCacheMerge(cached.organizations,od,false),c=listCacheMerge(cached.contacts,cd,false),p=listCacheMerge(cached.products,pd,true);
   const since={organizations:listCacheLatest(od,cached.since.organizations),contacts:listCacheLatest(cd,cached.since.contacts),products:listCacheLatest(pd,cached.since.products)};
   return {o,c,p,record:{userId,savedAt:cached.savedAt,since,checkpoints:listCacheCheckpoints(since,cached.checkpoints,startedAt),organizations:o,contacts:c,products:p}};
  }
  // Deleted clients and contacts are left on the server (they were dropped here anyway), so deleted_at is not sent.
  const [o,c,p]=await Promise.all([all('organizations',C.organizations+',updated_at',q=>q.is('deleted_at',null)),all('contacts',C.contacts+',updated_at',q=>q.is('deleted_at',null)),all('products',C.products+',updated_at')]);
  const since=typeof listCacheLatest==='function'?{organizations:listCacheLatest(o),contacts:listCacheLatest(c),products:listCacheLatest(p)}:null;
  return {o,c,p,record:since?{userId,savedAt:startedAt,since,checkpoints:listCacheCheckpoints(since,null,startedAt),organizations:o,contacts:c,products:p}:null};
 }catch(e){
  if(!/updated_at/i.test(e?.message||''))throw e;
  // The server does not have change times yet (before migration 089): the original full download, nothing kept.
  const [o,c,p]=await Promise.all([all('organizations',C.organizations,q=>q.is('deleted_at',null)),all('contacts',C.contacts,q=>q.is('deleted_at',null)),all('products',C.products)]);
  return {o,c,p,record:null};
 }
}
function loadLists(){
 const epoch=++listsEpoch,actor=me;listsLoaded=false;
 listsLoading=fetchLists(actor?.user_id).then(({o,c,p,record})=>{
  if(epoch!==listsEpoch||me!==actor)return false;
  organizations=o.filter(x=>!x.deleted_at);contacts=c.filter(x=>!x.deleted_at);products=p;organizations.sort((a,b)=>a.name.localeCompare(b.name));scan();listsLoaded=true;
  if(record&&typeof listCacheWrite==='function')listCacheWrite(record);
  return true;
 },e=>{if(epoch===listsEpoch)listsLoading=null;throw e;});
 return listsLoading;
}
function firstAccount(){return sortedAccounts(organizations.filter(o=>!o.parent_id))[0]?.id||'';}
function workspaceUsesSharedLists(){return !((typeof clientDirectoryLanding==='function'&&clientDirectoryLanding())||['dashboard','staff','personal','packing','service','pending','settings','requests','accounting','stockcount','prices','contracts','approvals','guide','checklist','recycle','reports','travel'].includes(view)||(view==='inventory'&&['catalog','stock','locations','transfers','review'].includes(inventorySection))||(view==='books'&&(['overview','accounts','reports','import','opening','credits','suppliers','valuation','bank','closing'].includes(booksSection)||(booksSection==='invoices'&&!booksDraft?.proformaId)||(typeof booksTransactionLanding==='function'&&booksTransactionLanding())))||(view==='purchasing'&&typeof purchasingLanding==='function'&&purchasingLanding())||(view==='leads'&&((typeof leadSection!=='undefined'&&leadSection==='calls')||(typeof leadLanding==='function'&&leadLanding())))||(view==='sales'&&((typeof salesProformaLanding==='function'&&salesProformaLanding())||(typeof salesDeliveryLanding==='function'&&salesDeliveryLanding()))));}
function workspaceLoadFailure(target,placeholder,current,retry,error){if(!placeholder||!current()||target.firstElementChild!==placeholder)return;target.innerHTML=`${workspacePageHeader({title:'Workspace could not load',actions:'<button type="button" class="button-primary" data-workspace-retry>Retry loading workspace</button>'})}<section class="card"><p role="alert">${esc(friendlyError(error))}</p></section>`;const button=target.querySelector('[data-workspace-retry]');button.onclick=()=>{if(!current()||!button.isConnected||target.querySelector('[data-workspace-retry]')!==button)return;return run(()=>{target.replaceChildren();return retry();});};}
async function load(){const loadEpoch=++sessionLoadEpoch,target=$('#content'),placeholder=!target.firstElementChild?(target.innerHTML=workspaceSkeleton('cards','Loading your workspace…'),target.firstElementChild):target.firstElementChild.matches('.workspace-skeleton')?target.firstElementChild:null;let loadingActor=me,authTimer,accessStage='your session';const loadingView=view,current=()=>loadEpoch===sessionLoadEpoch&&me===loadingActor&&view===loadingView&&$('#content')===target;message(placeholder?'':'Loading your workspace…');try{const u=await Promise.race([client.auth.getUser(),new Promise((_,reject)=>{authTimer=setTimeout(()=>reject(Error('Authentication request timed out. Check your connection.')),20000);})]);clearTimeout(authTimer);if(!current())return;if(u.error?.name==='AuthSessionMissingError'||(!u.error&&!u.data?.user))return login();if(u.error)throw u.error;if(typeof twoStepNeeded==='function'&&await twoStepNeeded()){if(loadEpoch!==sessionLoadEpoch)return;message('');return showTwoStepPrompt(load);}if(loadEpoch!==sessionLoadEpoch)return;if(typeof requirePasswordChange==='function'&&requirePasswordChange(u.data.user))return;if(typeof twoStepSetupRequired==='function'&&await twoStepSetupRequired()){if(loadEpoch!==sessionLoadEpoch)return;message('');return showTwoStepSetupRequired(load);}if(loadEpoch!==sessionLoadEpoch)return;accessStage='staff access';const r=await loadMyStaffRow(u.data.user.id);if(!current())return;if(r.error)throw r.error;accessStage='';if(!r.data?.active){clear();const deniedEpoch=sessionLoadEpoch;target.innerHTML=workspaceSkeleton('cards','Signing out…');const deniedScreen=target.firstElementChild;try{await client.auth.signOut();}catch{}if(sessionLoadEpoch===deniedEpoch&&me===null&&view===loadingView&&$('#content')===target&&target.firstElementChild===deniedScreen)login();throw Error('Your login is not on the active staff list. Ask the administrator for access.')}if(me?.user_id&&me.user_id!==r.data.user_id)clearProformaDraftStorage();me=r.data;loadingActor=me;if(typeof location.search==='string'&&new URLSearchParams(location.search).get('practice')==='billing')return billingPractice(target,loadEpoch);const actor=me,first=!workspaceUsesSharedLists(),lists=first?null:loadLists();await loadEmployeeNames();if(loadEpoch!==sessionLoadEpoch||me!==actor)return;if(first){listsLoaded=false;listsLoading=null;}else{await lists;if(loadEpoch!==sessionLoadEpoch||me!==actor)return;if(!selected)selected=firstAccount();}$('#nav').hidden=false;const staffNav=$('#staffNav');if(staffNav)staffNav.hidden=me.role!=='owner'&&me.role!=='head';$('#identity').innerHTML=`<button id="howToUse" type="button" class="howto-button">How to use</button><details id="accountMenu" class="account-menu"><summary aria-label="Account options for ${esc(employeeName(me.user_id))}"><svg class="identity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5 21v-2a7 7 0 0 1 14 0v2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg><span class="identity-name">${esc(employeeName(me.user_id))}</span></summary><div class="account-menu-actions"><button type="button" data-view="settings">My settings</button><a class="staff-install-menu-link" href="staff-install.html">Install on your phone</a><button id="changePassword" type="button">Change password</button><button id="logout" type="button">Sign out</button></div></details>`;bindWorkspaceAccountMenu($('#accountMenu'));if(typeof installWorkspaceSearch==='function')installWorkspaceSearch();$('#changePassword').onclick=()=>run(async()=>openChangePassword());$('#howToUse').onclick=()=>{if(typeof openHowToUse==='function')openHowToUse()};document.querySelectorAll('#nav [data-owner-only]').forEach(item=>item.hidden=me.role!=='owner'&&!(item.dataset.view==='staff'&&me.role==='head')&&!(item.dataset.view==='recycle'&&canEditRecords()));if(typeof applyAccessNavigation==='function')applyAccessNavigation();if(typeof showAccountingNavigation==='function')showAccountingNavigation();await render();message('')}catch(error){clearTimeout(authTimer);if(accessStage){if(!current())return;error=Error(`Could not verify ${accessStage}. Please retry. ${error?.message||'Request failed'}`);clear();const failedEpoch=sessionLoadEpoch,failedActor=me;workspaceLoadFailure(target,target.firstElementChild,()=>sessionLoadEpoch===failedEpoch&&me===failedActor&&view===loadingView&&$('#content')===target,load,error);}else workspaceLoadFailure(target,placeholder,current,load,error);throw error;}}
// A missing staff record is a confirmed absence, distinct from a failed read. If the per-person access list is not on the server yet (screens updated
// before the database), fall back to the older record so nobody is signed out; the database still decides access.
async function loadMyStaffRow(userId){
 const r=await client.from('staff').select('user_id,role,active,department,access').eq('user_id',userId).maybeSingle();
 if(!r.error||!/access|department|column/i.test(r.error.message||''))return r;
 const old=await client.from('staff').select('user_id,role,active').eq('user_id',userId).maybeSingle();
 if(old.data)old.data.access=['leads','proformas','deliveries','service','purchasing','stock','stock_count','travel','reports'];
 return old;
}
function missingAccount(o){const issues=[['name','Account name'],['location','Location'],['type','Organisation type']].filter(([key])=>!o?.[key]?.trim()).map(([,label])=>label);if(o?.name&&o.name!==titleCase(o.name))issues.push('Account name: use Title Case');return issues}
function missingContact(c,o){return [...missingAccount(o).map(x=>'Account: '+x),...Object.values(contactFieldErrors(c))]}
function rootAccount(o){const seen=new Set();while(o?.parent_id&&!seen.has(o.id)){seen.add(o.id);o=orgIndex.get(o.parent_id)||o;if(seen.has(o.id))break;}return o;}
function familyIds(o,children=childrenByParent){const ids=new Set();function visit(id){if(ids.has(id))return;ids.add(id);for(const c of children.get(id)||[])visit(c.id)}if(o)visit(o.id);return ids;}
function indexCompleteness(organizationRows=organizations,contactRows=contacts,state={orgIndex,childrenByParent,contactIssues,accountIssues,accountReviewCounts}){
 const {orgIndex:byId,childrenByParent:children,contactIssues,accountIssues,accountReviewCounts}=state;
 contactIssues.clear();accountIssues.clear();accountReviewCounts.clear();byId.clear();for(const o of organizationRows)byId.set(o.id,o);children.clear();for(const o of organizationRows)if(o.parent_id){if(!children.has(o.parent_id))children.set(o.parent_id,[]);children.get(o.parent_id).push(o);}
 // An account's own issues are worked out once, not again for every contact under it (as missingContact does).
 const accountPrefix=new Map(),noAccount=missingAccount(undefined).map(x=>'Account: '+x);for(const o of organizationRows){const issues=missingAccount(o);accountIssues.set(o.id,issues);accountPrefix.set(o.id,issues.map(x=>'Account: '+x));}
 const withContacts=new Set();for(const c of contactRows){if(c.status!=='incorrect')withContacts.add(c.organization_id);const issues=[...(byId.has(c.organization_id)?accountPrefix.get(c.organization_id):noAccount),...Object.values(contactFieldErrors(c))];contactIssues.set(c.id,issues);if(contactNeedsRevision(c,issues,[]))accountReviewCounts.set(c.organization_id,(accountReviewCounts.get(c.organization_id)||0)+1);}
 for(const o of organizationRows)if(![...familyIds(o,children)].some(id=>withContacts.has(id)))accountIssues.get(o.id).push('Contact details');
 for(const o of organizationRows.filter(x=>!x.parent_id)){const ids=[...familyIds(o,children)].filter(id=>id!==o.id);if(ids.some(id=>accountIssues.get(id)?.length))accountIssues.get(o.id).push('Branch details');}
}
function rollupReviewCounts(organizationRows=organizations,state={childrenByParent,accountReviewCounts}){const {childrenByParent:children,accountReviewCounts}=state;for(const o of organizationRows.filter(x=>!x.parent_id)){const ids=[...familyIds(o,children)].filter(id=>id!==o.id);accountReviewCounts.set(o.id,(accountReviewCounts.get(o.id)||0)+ids.reduce((n,id)=>n+(accountReviewCounts.get(id)||0),0));}}
const needsRevision=(o,state={accountIssues,accountReviewCounts})=>(state.accountIssues.get(o.id)?.length||0)>0||(state.accountReviewCounts.get(o.id)||0)>0;
function sortedAccounts(rows,state){return [...rows].sort((a,b)=>Number(needsRevision(b,state))-Number(needsRevision(a,state))||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))}
function sortedContacts(rows){return [...rows].sort((a,b)=>Number(contactNeedsRevision(b,contactIssues.get(b.id)||[],duplicates.get(b.id)||[]))-Number(contactNeedsRevision(a,contactIssues.get(a.id)||[],duplicates.get(a.id)||[]))||(a.first_name+' '+a.last_name).localeCompare(b.first_name+' '+b.last_name)||a.id.localeCompare(b.id))}
function inContactView(c,v){if(c.status==='incorrect')return false;return v==='revision'?contactNeedsRevision(c,contactIssues.get(c.id)||[],duplicates.get(c.id)||[]):true}
// Possible duplicates: contacts at one organisation sharing a phone, an email or a name. A key starts with a letter
// for the reason and holds its first contact's id; a list is made only when a second contact shares it.
const duplicateReasons={P:'Phone',E:'Email',N:'Same name at organisation'};
function scan(organizationRows=organizations,contactRows=contacts,state={orgIndex,childrenByParent,contactIssues,accountIssues,accountReviewCounts,duplicates}){if(organizationRows===organizations&&contactRows===contacts&&typeof clearClientDirectory==='function')clearClientDirectory();indexCompleteness(organizationRows,contactRows,state);const {duplicates,contactIssues,accountReviewCounts}=state;duplicates.clear();const groups=new Map(),add=(key,id)=>{const seen=groups.get(key);if(seen===undefined)groups.set(key,id);else if(Array.isArray(seen))seen.push(id);else groups.set(key,[seen,id]);};for(const c of contactRows){if(c.status==='incorrect')continue;const phone=(c.country_code+c.phone).replace(/\D/g,'');if(phone.length>=7)add('P'+c.organization_id+':'+phone,c.id);if(c.email)add('E'+c.organization_id+':'+c.email.trim().toLowerCase(),c.id);const name=normalize(c.first_name+c.last_name);if(name.length>=3)add('N'+c.organization_id+':'+name,c.id);}for(const [key,ids] of groups)if(Array.isArray(ids))for(const id of ids){const list=duplicates.get(id)||[];list.push({reason:duplicateReasons[key[0]],ids:ids.filter(x=>x!==id)});duplicates.set(id,list)}for(const c of contactRows)if(duplicates.has(c.id)&&c.status==='kept'&&!(contactIssues.get(c.id)||[]).length)accountReviewCounts.set(c.organization_id,(accountReviewCounts.get(c.organization_id)||0)+1);rollupReviewCounts(organizationRows,state);return state}
function render(){if(typeof syncWorkspaceRefresh==='function')syncWorkspaceRefresh();if(!me)return;if(view==='dashboard'&&me.role==='staff'){view='personal';if(typeof personalSection!=='undefined')personalSection='task';}syncWorkspaceNavigation();if(typeof accessBlocked==='function'&&accessBlocked())return;if(workspaceUsesSharedLists()&&!listsLoaded){const target=$('#content'),actor=me,epoch=sessionLoadEpoch,scope=workspaceRefreshScope(),placeholder=!target.firstElementChild?(target.innerHTML=workspaceSkeleton(workspaceSkeletonKind(),'Loading your workspace…'),target.firstElementChild):target.firstElementChild.matches('.workspace-skeleton')?target.firstElementChild:null,first=target.firstElementChild,current=()=>me===actor&&sessionLoadEpoch===epoch&&workspaceRefreshScope()===scope&&$('#content')===target;message(placeholder?'':'Loading your workspace…');return (listsLoading||loadLists()).then(()=>{if(!current()||target.firstElementChild!==first)return;message('');return render()},error=>{if(!current())return;workspaceLoadFailure(target,placeholder,current,render,error);message(friendlyError(error),true)})}if(view==='accounting')return accountingWorkspace();if(view==='books')return booksWorkspace();else if(view==='dashboard')return dashboardWorkspace();else if(view==='personal')return personalWorkspace();else if(view==='review')return clientDirectoryWorkspace();else if(view==='inventory')return inventoryWorkspace();else if(view==='sales')return salesDeliveryWorkspace();else if(view==='contracts')return contractsWorkspace();else if(view==='prices')return pricesWorkspace();else if(view==='packing')return packingWorkspace();else if(view==='leads')return leadsWorkspace();else if(view==='pending')return pendingStockWorkspace();else if(view==='purchasing')return purchasingWorkspace();else if(view==='tallyinvoices')return tallyInvoicesWorkspace();else if(view==='stockcount')return stockCountWorkspace();else if(view==='reports')return reportsWorkspace();else if(view==='travel')return travelWorkspace();else if(view==='requests')return customerRequestsWorkspace();else if(view==='settings')return settingsWorkspace();else if(view==='service')return serviceWorkspace();else if(view==='recycle')return renderRecycleBin();else if(view==='staff')return staff();else if(view==='approvals')return projectApprovals();else if(view==='checklist')return checklist();else if(view==='guide')return guide();else return profileView()}
function contactReviewCard({contact,organization,reasons}){return `<article class="contact incomplete" data-contact-id="${esc(contact.id)}"><div class="heading"><div><h2>${esc([contact.title,contact.first_name,contact.last_name].filter(Boolean).join(' ')||'Unnamed contact')}</h2><p class="contact-account">${esc(organization.name||'Client missing')} · ${esc(organization.location||'Location missing')}</p></div><span class="tag warn chip chip--${statusTone('warning')}">Needs revision</span></div><ul class="review-reasons">${reasons.map(reason=>`<li>${esc(reason)}</li>`).join('')}</ul><div class="actions contact-actions">${contactCallActions(contact)}${canEditRecords()?`<button class="primary-action" data-edit="${esc(contact.id)}">Edit contact</button>`:''}<a class="button secondary-action" href="#/branch/${esc(contact.organization_id)}">View branch</a>${canEditRecords()?`<button class="danger" data-delete-contact="${esc(contact.id)}">Delete contact</button>`:''}</div></article>`}
function bindContactReviewSearch(data){const actor=me,session=sessionLoadEpoch;
 $('#reviewSearch').oninput=event=>{if(actor!==me||session!==sessionLoadEpoch||view!=='review')return;search=event.target.value;page=0;renderSearchPreservingPosition(event.target,()=>{if(actor===me&&session===sessionLoadEpoch&&view==='review')reviewQueue(data)},150)};
}
function reviewQueue(data={contacts,organizations,duplicates}){
 const rows=contactReviewQueue(data.contacts,data.organizations,data.duplicates),q=search.trim().toLowerCase(),matches=rows.filter(({contact,organization,reasons})=>`${contact.first_name||''} ${contact.last_name||''} ${organization.name||''} ${organization.location||''} ${reasons.join(' ')}`.toLowerCase().includes(q));
 const pages=Math.max(1,Math.ceil(matches.length/30));page=Math.min(Math.max(page,0),pages-1);
 $('#content').innerHTML=`<section class="client-pages">${workspacePageHeader({title:'Fix contacts',subtitle:'Review contacts with missing or unconfirmed details.',actions:'<button id="refresh">Refresh list</button>'})}<div class="help-strip"><strong>Yellow means action is needed.</strong><span>Incomplete, unchecked, and possible duplicate contacts all appear in this one list.</span></div>${recordsLockedNote()}<label class="directory-search"><span>Search this list</span><input id="reviewSearch" type="search" value="${esc(search)}" placeholder="Type a person, client, branch, or missing detail"></label><p class="count" id="contactCount">${matches.length} shown · ${rows.length} contacts need revision</p><div id="contactResults">${matches.slice(page*30,page*30+30).map(contactReviewCard).join('')||'<div class="empty"><strong>Nothing to fix here.</strong><br>No contacts match this search, or every active contact is complete.</div>'}</div><div id="contactPaging">${profilePagination(matches.length,pages,'contacts needing revision')}</div></section>`;
 rememberContactRows();
 bindContactReviewSearch(data);
}
function groupKey(name){const words=String(name||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/);return words.length>=2?words.slice(0,2).join(' '):''}
function groupSuggestions(o){const key=groupKey(o.name);return key.length>=5?organizations.filter(x=>x.id!==o.id&&!x.parent_id&&groupKey(x.name)===key&&!organizations.some(y=>y.parent_id===x.id)).slice(0,12):[]}
function accountGrouping(o){
 const root=rootAccount(o),branches=sortedAccounts(childrenByParent.get(root.id)||[]),suggestions=groupSuggestions(root);
 return `<section class="group-panel"><div class="heading"><h3>${branches.length} branches</h3>${canEditRecords()?`<button data-link-parent="${root.id}">+ Link existing branch</button>`:''}</div>${branches.length?`<div class="branch-list"><button data-org="${root.id}" class="${root.id===o.id?'active':''}">All branches & contacts</button>${branches.map(x=>`<button data-org="${x.id}" class="${x.id===o.id?'active':''} ${needsRevision(x)?'incomplete':''}"><strong>${esc(x.name)}</strong><small>${esc(x.location||'Location missing')} · ${esc(x.type)}</small>${needsRevision(x)?'<span class="revision-label">Needs revision</span>':''}</button>`).join('')}</div>`:'<p class="muted">No branches linked yet. Contacts are listed directly under this account.</p>'}${canEditRecords()&&suggestions.length?`<details><summary>${suggestions.length} suggested branches · review and approve</summary>${suggestions.map(x=>`<div class="suggested-branch"><span>${esc(x.name)}<small>${esc(x.location||'Location missing')} · ${esc(x.type)}</small></span><button data-group="${x.id}" data-parent="${root.id}">Review branch</button></div>`).join('')}</details>`:''}</section>`;
}
async function linkBranch(id,parentId=selected,context=organizationSaveContext()){return setOrganizationParent(id,parentId,context);}
async function editProduct(id){if(!canEditRecords())throw Error(recordsLockedText);const product=products.find(row=>row.id===id);if(product)return openProductForm(product);}
function contactView(){
 const q=search.toLowerCase(),orgs=sortedAccounts(organizations.filter(o=>!o.parent_id&&[...familyIds(o)].some(id=>{const x=orgIndex.get(id);return (x.name+' '+x.location+' '+x.type).toLowerCase().includes(q)}))),o=organizations.find(x=>x.id===selected),root=rootAccount(o),scope=familyIds(o),rootScope=familyIds(root);
 const accountContacts=contacts.filter(c=>scope.has(c.organization_id)),list=sortedContacts(accountContacts.filter(c=>inContactView(c,filter)));
 const issues=accountIssues.get(root?.id)||[],revisionCount=accountReviewCounts.get(selected)||0;
 $('#content').innerHTML=`<div class="heading"><div><small>CLIENT DIRECTORY</small><h1>Client profiles</h1><p class="muted">Account → contacts. Red profiles need revision and appear first.</p></div><div class="actions">${canEditRecords()?'<button id="newOrg">+ Account</button>':''}${me.role==='owner'?'<button data-view="staff">Staff</button>':''}<button id="refresh">Refresh</button></div></div><div class="workspace"><aside class="account-directory"><label><span>Find an account</span><input id="orgSearch" placeholder="Account, location or type" value="${esc(search)}"></label><p class="count">${orgs.length} accounts · ${orgs.filter(o=>needsRevision(o)).length} need revision</p><div class="orgs">${orgs.slice(0,100).map(x=>`<button class="org ${x.id===root?.id?'active':''} ${needsRevision(x)?'incomplete':''}" data-org="${x.id}" aria-pressed="${x.id===root?.id}"><strong>${esc(x.name||'Account name missing')}</strong><small>${esc(x.location||'Location missing')} · ${esc(x.type||'Type missing')}</small>${needsRevision(x)?`<span class="revision-label">Needs revision${accountReviewCounts.get(x.id)?' · '+accountReviewCounts.get(x.id)+' contacts':''}</span>`:''}</button>`).join('')||'<p>No accounts found.</p>'}</div><p class="count">Showing first 100 matches. Search to narrow the list.</p></aside><section>${o?`<div class="account-head ${issues.length?'incomplete':''}"><small>CLIENT PROFILE · ACCOUNT</small><h2>${esc(root.name||'Account name missing')}</h2><div class="profile-facts"><div><small>Location</small><strong>${esc(root.location||'Missing')}</strong></div><div><small>Organisation type</small><strong>${esc(root.type||'Missing')}</strong></div><div><small>Contacts under account</small><strong>${contacts.filter(c=>rootScope.has(c.organization_id)&&c.status!=='incorrect').length}</strong></div></div>${issues.length?`<p class="revision-label">Needs revision · ${issues.map(esc).join(', ')}</p>`:''}<div class="actions">${canEditRecords()?`<button data-edit-account="${root.id}">Edit account profile</button>`:''}</div></div>${accountGrouping(o)}<div class="profile-sections"><span class="current">Contacts</span>${['Active orders','Leads','Service','Customer history'].map(x=>`<span>${x}<small>Later feature</small></span>`).join('')}</div><div class="heading"><div><h2>${o.id===root.id?'Contacts across this account':esc(o.name)}</h2>${o.id!==root.id?`<p>${esc(o.location)} · ${esc(o.type)}</p><div class="actions">${canEditRecords()?`<button data-edit-account="${o.id}">Edit branch</button><button id="ungroupAccount">Remove branch from group</button>`:''}</div>`:''}<p class="muted">${revisionCount} need revision · email is optional</p>${recordsLockedNote()}</div>${canEditRecords()?'<button id="newContact">+ Contact</button>':''}</div>`:'<div class="empty">No accounts found.</div>'}<div class="tabs">${[['all','All contacts'],['revision','Needs fixing']].map(([v,t])=>`<button data-filter="${v}" class="${v===filter?'active':''}">${t} <small>${accountContacts.filter(c=>inContactView(c,v)).length}</small></button>`).join('')}</div>${list.slice(page*30,page*30+30).map(card).join('')||'<div class="empty">No contacts in this view.</div>'}<div class="actions"><button id="prev" ${page===0?'disabled':''}>Previous</button><span>${list.length} records · page ${page+1}</span><button id="next" ${(page+1)*30>=list.length?'disabled':''}>Next</button></div></section></div>`;
 $('#orgSearch').oninput=e=>{search=e.target.value;page=0;renderSearchPreservingPosition(e.target,contactView,150)};
}
function contactCallActions(contact){
 if(typeof staffCallDialHref!=='function'||!hasArea('leads')||!contact.phone||['incorrect','deleted'].includes(contact.status))return '';
 const href=staffCallDialHref((contact.country_code||'')+contact.phone);
 return href?`<a class="button secondary" href="${esc(href)}">Dial only</a><button type="button" data-work-call="${esc(contact.id)}">Log outgoing work call</button>`:'';
}
async function startContactWorkCall(button){
 const actor=me,session=sessionLoadEpoch;
 if(!actor||!hasArea('leads'))return;
 let contact;
 await run(()=>withClientDirectoryLists(()=>{
  contact=contacts.find(row=>row.id===button.dataset.workCall);
  if(!contact)throw Error('Contact unavailable. Refresh the list.');
 },button),{origin:button});
 if(!contact||me!==actor||sessionLoadEpoch!==session||view!=='contacts'||!button.isConnected)return;
 const route=document.querySelector('#nav [data-view="leads"][data-workspace-section="calls"]');
 if(!route||route.hidden)return;
 await navigateWorkspace(route);
 if(me===actor&&sessionLoadEpoch===session&&view==='leads'&&leadSection==='calls'&&hasArea('leads'))return run(()=>openStaffCallForContact(contact));
}
function card(c){const missing=contactIssues.get(c.id)||[],hits=duplicates.get(c.id)||[],revision=contactNeedsRevision(c,missing,hits),targets=[...new Set(hits.flatMap(h=>h.ids))],quality=typeof contactQuality==='function'?contactQuality(missing,hits):{level:'',issues:[]};return `<article data-contact-id="${esc(c.id)}" class="contact ${hits.length?'duplicate':''} ${revision?'incomplete':''} ${quality.level?'quality-'+quality.level:''}"><div class="heading"><h3>${c.title&&c.title!=='N/A'?esc(c.title)+' ':''}${esc(c.first_name)} ${esc(c.last_name)}</h3>${typeof qualityBadge==='function'?qualityBadge(quality.level,quality.issues):''}<span class="tag ${revision?'warn':''} chip chip--${statusTone(revision?'warning':'completed')}">${revision?'Needs revision':'Complete'}</span></div><p class="contact-account">${esc(orgIndex.get(c.organization_id)?.name||'Account missing')}</p>${missing.length?`<p class="revision-label">Needs revision · ${missing.map(esc).join(', ')}</p>`:''}${hits.length?`<span class="tag warn chip chip--${statusTone('warning')}">Possible duplicate · ${[...new Set(hits.map(h=>h.reason))].map(esc).join(', ')}</span><details><summary>Compare ${targets.length} matching record(s)</summary>${targets.slice(0,20).map(id=>{const t=contacts.find(x=>x.id===id),o=organizations.find(x=>x.id===t.organization_id);return `<p>${esc(t.first_name+' '+t.last_name)} · ${esc(o?.name)} · ${esc(t.country_code+t.phone)} <button data-goto="${t.organization_id}">Open organisation</button></p>`}).join('')}</details>`:''}<div class="details"><div><small>Position</small>${esc(c.position||'Missing')}</div><div><small>Phone</small>${esc(c.country_code)} ${esc(c.phone||'Missing')}</div><div><small>Email · optional</small>${esc(c.email||'—')}</div></div><div class="actions contact-actions">${contactCallActions(c)}${canEditRecords()?`<button class="primary-action" data-edit="${c.id}">Edit contact</button>${revision?`<button data-keep="${c.id}">Mark complete ✓</button>`:''}`:''}${canEditRecords()?`<button class="danger" data-delete-contact="${c.id}">Delete contact</button>`:''}</div></article>`}
async function edit(c){
 const actor=me;
 if(typeof actionFeedbackRememberDialog==='function')actionFeedbackRememberDialog($('#editor'));
 editing={...c};const record=editing;const contactRoot=rootAccount(orgIndex.get(c.organization_id)||orgIndex.get(selected));
 const branchOptions=[...familyIds(contactRoot)].map(id=>orgIndex.get(id)).filter(o=>!(childrenByParent.get(o.id)?.length)||o.id===c.organization_id);
 $('#editForm').noValidate=true;
 $('#fields').innerHTML=`<p class="muted">All fields except email are required. Names must start with a capital letter.</p><label><span>Account / branch</span><select name="organization_id" required><option value="">Choose branch</option>${branchOptions.map(o=>`<option value="${o.id}" ${o.id===c.organization_id?'selected':''}>${esc(o.name)} · ${esc(o.location)}</option>`).join('')}</select></label><div class="grid"><label><span>Title</span><select name="title" required><option value="">Choose title</option>${['Doctor','Mr.','Mrs.','N/A'].map(t=>`<option ${t===c.title?'selected':''}>${t}</option>`).join('')}</select></label>${field('first_name','First name',c.first_name,'text',true)}${field('last_name','Last name',c.last_name,'text',true)}${field('position','Position / role',c.position,'text',true)}<label><span>Country</span><select name="phone_country" required><option value="">Choose country</option>${countryOptions(c.phone_country)}</select></label>${field('country_code','Calling code',c.country_code,'text',true)}${field('phone','National phone number',c.phone,'tel',true)}<p id="phoneHint" class="muted"></p>${field('email','Email · optional',c.email,'email')}</div>`;
 const form=$('#editForm'),country=form.elements.namedItem('phone_country'),code=form.elements.namedItem('country_code'),phone=form.elements.namedItem('phone'),touched=new Set();code.readOnly=true;
 form.insertBefore($('#formError'),$('#fields'));delete form.dataset.validationSubmitted;phone.setAttribute('aria-describedby','phoneHint');
 const current=()=>me===actor&&editing===record&&$('#editor').open&&form.isConnected;
 const check=control=>{control=fieldValidationSource(control);if(!current()||editSaving||!control.name||!form.contains(control))return;touched.add(control);const errors=contactValidationErrors({...record,...Object.fromEntries(new FormData(form))});showFieldError(control,errors[control.name]||'');if(form.dataset.validationSubmitted)showContactValidationSummary(form,form.querySelectorAll('.field-error').length);};
 if(form.contactFocusout)form.removeEventListener('focusout',form.contactFocusout);
 form.contactFocusout=event=>{if(!fieldBlurToAction(event))check(event.target);};form.addEventListener('focusout',form.contactFocusout);
 const hint=()=>{$('#phoneHint').textContent=phoneLengthMessage(country.value);};country.onchange=()=>{if(!current()||editSaving)return;code.value=window.PHONE_RULES[country.value]?'+'+window.PHONE_RULES[country.value].code:'';hint();for(const control of [phone,code])if(touched.has(control)||control.getAttribute('aria-invalid')==='true')check(control);};hint();
 const initial=workspaceFormSnapshot(form);$('#formError').textContent='';
 $('#closeEditor').onclick=bindWorkspaceDialogDismiss($('#editor'),{isBusy:()=>editSaving,isDirty:()=>workspaceFormSnapshot(form)!==initial});
 showWorkspaceDialog($('#editor'));
}
function showContactValidationSummary(form,count){const text=fieldErrorSummary(count);actionFeedbackShow(actionFeedbackReference(form.querySelector('[type="submit"]')),text,'error',$('#formError'));return text;}
function contactValidationErrors(c){
 const errors=(c.revision===0||c.status!=='incorrect')?contactFieldErrors(c):{};
 if(c.revision===0||c.status!=='incorrect'){const issues=missingAccount(orgIndex.get(c.organization_id));if(issues.length)errors.organization_id='Complete the branch profile first: '+issues.join(', ');}
 if(c.status==='incorrect'&&!c.reason?.trim())errors.reason='Give a reason for flagging this record.';
 return errors;
}
function validate(c){
 const errors=contactValidationErrors(c);
 if(Object.keys(errors).length){const e=Error('Field invalid. Correct the highlighted fields.');e.fields=errors;throw e}return c;
}
async function save(c){
 validate(c);const context=contactSaveContext(),previous=contacts.find(row=>row.id===c.id),previousOrganization=previous?.organization_id;
 const r=await client.rpc('save_contact',{p_id:c.id,p_revision:c.revision||0,p_values:Object.fromEntries(['organization_id','title','first_name','last_name','position','phone_country','country_code','phone','email','status','reason'].map(k=>[k,c[k]??'']))});
 if(!context.sessionCurrent())return;if(r.error)throw r.error;clearClientDirectory();
 const value=Array.isArray(r.data)?r.data[0]:r.data;
 const apply=async()=>{
  if(!context.sessionCurrent())return;
  let row=value;
  if(!contactReceiptCurrent(row,c)){
   listsEpoch++;listsLoaded=false;listsLoading=null;
   const result=await client.from('contacts').select(listColumns.contacts).eq('id',c.id).is('deleted_at',null).single();
   if(!context.sessionCurrent())return;if(result.error)throw result.error;row=result.data;
   if(!contactReceiptCurrent(row,c))throw Error('The saved contact is not available yet.');
  }
  if(!context.sessionCurrent())return;
  const i=contacts.findIndex(x=>x.id===c.id);if(i>=0&&contacts[i].revision>row.revision)row=contacts[i];if(i<0)contacts.push(row);else contacts[i]=row;
  if(previousOrganization)invalidateLocalApproval(previousOrganization);invalidateLocalApproval(row.organization_id);scan();
  if(context.current())refreshSavedContactResults();return row;
 };
 return finishContactSave(context,apply);
}
function inventory(){const q=search.toLowerCase(),rows=products.filter(p=>!p.deleted_at).filter(p=>(p.name+' '+p.sku).toLowerCase().includes(q));$('#content').innerHTML=`<div class="heading"><div><h1>Inventory</h1><p class="muted">Review products with matching names.</p>${recordsLockedNote()}</div><div class="actions">${canEditRecords()?'<button id="newProduct">+ Add product</button>':''}<button id="refresh">Refresh</button></div></div><div class="toolbar"><input id="productSearch" aria-label="Search products" placeholder="Find a product or stock code" value="${esc(search)}"><span>${rows.length} products</span></div><div class="card table-wrap"><table><thead><tr><th>Product</th><th>Stock code</th><th>Matching</th><th>Review</th></tr></thead><tbody>${rows.slice(page*50,page*50+50).map(p=>{const candidates=products.filter(x=>x.id!==p.id&&normalize(x.name)===normalize(p.name));const target=products.find(x=>x.id===p.match_id);return `<tr class="${candidates.length&&p.match_status!=='confirmed'?'duplicate':''}"><td>${esc(p.name)}</td><td>${esc(p.sku||'Not supplied')}</td><td>${esc(p.match_status)}${target?`<small>Linked to ${esc(target.name)} · ${esc(target.sku||target.id.slice(0,8))}</small>`:''}${candidates.length?`<small>${candidates.length} exact-name candidate(s)—check before matching</small>`:''}</td><td>${canEditRecords()?`<button data-product-edit="${p.id}">Edit product</button><button data-match="${p.id}">Review match</button>`:'<small class="muted">View only</small>'}</td></tr>`}).join('')}</tbody></table>${rows.length?'':'<div class="empty">No products found.</div>'}<div class="actions"><button id="prev" ${page===0?'disabled':''}>Previous</button><span>Page ${page+1}</span><button id="next" ${(page+1)*50>=rows.length?'disabled':''}>Next</button></div></div>`;$('#productSearch').oninput=e=>{search=e.target.value;page=0;renderSearchPreservingPosition(e.target,inventory)}}
async function addProduct(){if(!canEditRecords())throw Error(recordsLockedText);return openProductForm();}

function bindChecklistImport(target,current){
 const input=target.querySelector('#checklistImport'),status=target.querySelector('#checklistPreview'),actions=target.querySelector('#checklistActions'),apply=target.querySelector('#checklistApply'),cancel=target.querySelector('#checklistCancel');
 let preview=null;
 const active=()=>current()&&me?.role==='owner'&&input.isConnected;
 const reset=()=>{preview=null;actions.hidden=true;};
 input.onchange=async()=>{
  const file=input.files[0];reset();status.textContent='';
  if(!file||!active())return;
  const selected=()=>active()&&input.files[0]===file;
  try{
   const rows=JSON.parse(await file.text());if(!selected())return;
   if(!Array.isArray(rows))throw Error('Choose a checklist file containing a list of records.');
   preview={file,rows};status.textContent=`${file.name} · ${rows.length} checklist record${rows.length===1?'':'s'}.`;actions.hidden=false;
  }catch(error){if(selected())status.textContent=error instanceof SyntaxError?'This file is not valid JSON. Choose the prepared setup checklist.':error.message;}
 };
 cancel.onclick=()=>{if(!active()||input.disabled)return;reset();input.value='';status.textContent='Checklist import cancelled.';input.focus();};
 apply.onclick=()=>run(async()=>{
  if(!preview||!active()||input.files[0]!==preview.file)return;
  const {file,rows}=preview;input.disabled=true;cancel.disabled=true;status.textContent='Importing setup checklist…';
  try{
   const result=await client.rpc('import_checklist',{p_rows:rows});if(!active())return;if(result.error)throw result.error;
   reset();input.value='';status.textContent=`Imported ${rows.length} checklist record${rows.length===1?'':'s'} from ${file.name}.`;
  }catch(error){if(active())status.textContent=`Checklist import could not be confirmed. ${error.message||'Check your connection.'}`;}
  finally{if(active()){input.disabled=false;cancel.disabled=false;if(actions.hidden)input.focus();}}
 },{origin:apply,busyLabel:'Importing…'});
}
async function staff(){if(me.role==='head'&&typeof headStaffPage==='function')return headStaffPage();if(me.role!=='owner'){view='contacts';return render()}const actor=me,target=$('#content'),request=target.staffLoadRequest=(target.staffLoadRequest||0)+1,current=()=>me===actor&&view==='staff'&&$('#content')===target&&target.staffLoadRequest===request;$('#content').innerHTML=`${workspacePageHeader({title:'Staff',actions:'<button type="button" id="addEmployeeList">Add employees from a list</button><button type="button" id="employeeNameEditor">Set employee name</button><button type="button" id="addEmployee" class="primary-action">Add employee</button>'})}<section class="card"><h2>Staff logins</h2><p class="muted">Add employee gives the person a login made from their name and a temporary password. They choose their own password the first time they sign in.</p><details><summary>Turn a login on or off by email</summary><form id="staffForm"><p data-staff-form-error role="alert"></p>${field('email','Staff email address','','email',true)}<label><span>Role</span><select name="role"><option value="staff">Staff</option><option value="head">Department head</option><option value="owner">Owner</option></select></label><label><span>Access</span><select name="active"><option value="true">Active</option><option value="false">Disabled</option></select></label><button type="submit">Save staff access</button></form></details><div id="staffList">${workspaceSkeleton('directory','Loading staff…')}</div></section><details class="card"><summary>One-time data import</summary><p class="muted">Use this file for initial setup. Before importing, add any missing products in Products with their approved selling prices.</p><label><span>Clients, contacts and products file</span><input id="import" type="file" accept="application/json"></label><p id="importStatus"></p><label><span>Setup checklist file</span><input id="checklistImport" type="file" accept="application/json"></label><p id="checklistPreview" role="status"></p><div class="actions" id="checklistActions" hidden><button type="button" id="checklistApply">Import setup checklist</button><button type="button" id="checklistCancel">Cancel import</button></div></details>`;$('#employeeNameEditor').onclick=openEmployeeNameEditor;$('#addEmployee').onclick=()=>run(async()=>openStaffOnboarding());$('#addEmployeeList').onclick=()=>run(async()=>openStaffListImport());let r;try{r=await client.from('staff').select('user_id,role,active,phone,department,access');}catch(error){if(current())throw error;return;}if(!current())return;if(r.error)throw r.error;await refreshEmployeeNamesFor(r.data.map(x=>x.user_id));if(!current())return;$('#staffList').innerHTML=staffListHtml(r.data);bindStaffList(r.data);if(typeof decorateStaffTwoStep==='function')decorateStaffTwoStep().catch(()=>{});if(typeof decorateStaffAccounting==='function')decorateStaffAccounting().catch(()=>{});if(typeof renderWorkStepOwners==='function')renderWorkStepOwners($('#staffList').closest('section')).catch(()=>{});bindChecklistImport(target,current);const membershipForm=$('#staffForm'),membershipButton=membershipForm.querySelector('[type="submit"]'),membershipError=membershipForm.querySelector('[data-staff-form-error]'),membershipCurrent=()=>current()&&me?.role==='owner'&&membershipForm.isConnected&&target.querySelector('#staffForm')===membershipForm&&!membershipForm.staffSavePending&&!membershipButton.disabled,validateMembership=employeeFormValidation(membershipForm,membershipError,()=>membershipCurrent()&&!busy,()=>nativeFormErrors(membershipForm));membershipForm.onsubmit=e=>{e.preventDefault();if(!membershipCurrent())return;if(busy){actionFeedbackRefuse(membershipButton,membershipError);return;}if(!validateMembership())return;return run(()=>saveStaffMembership(e.target),{origin:membershipButton,errorTarget:membershipError});};$('#import').onchange=e=>run(async()=>{const input=e.target,file=input.files[0];if(!current()||!input.isConnected||!file)return;const context=workspaceNavigationContext(),active=()=>current()&&context.current()&&input.isConnected&&input.files[0]===file;const d=JSON.parse(await file.text());if(!active())return;if(!Array.isArray(d.organizations)||!Array.isArray(d.contacts)||!Array.isArray(d.products))throw Error('Choose the prepared import file.');if(!await askConfirm({title:'Import prepared records?',body:`Import ${d.organizations.length} organisations, ${d.contacts.length} contacts and ${d.products.length} products into this private workspace?`,confirmLabel:'Import records'}))return;if(!active())return;for(const kind of ['organizations','contacts','products'])for(let i=0;i<d[kind].length;i+=250){if(!active())return;$('#importStatus').textContent=`Importing ${kind}: ${i} / ${d[kind].length}`;const r=await client.rpc('import_records',{['p_'+kind]:d[kind].slice(i,i+250)});if(!active())return;if(r.error)throw Error(`Import stopped at ${kind} row ${i}. Completed batches are safe to retry. ${r.error.message}`)}await load();message('Import complete.');})}
// Every server request gets a time limit, so a lost connection shows a message instead of leaving the app stuck
// "working" with every button ignored. Uploads and downloads of files get longer.
function requestTimeLimit(url){return /\/storage\/v1\//.test(String(url))?180000:45000}
function timedFetch(url,options={}){
 const limit=AbortSignal.timeout(requestTimeLimit(url));
 const signal=options.signal&&AbortSignal.any?AbortSignal.any([options.signal,limit]):options.signal||limit;
 // A stopped request reads as "Connection problem: …" wherever a page shows the error.
 return fetch(url,{...options,signal}).catch(error=>{
  if(options.signal?.aborted&&!limit.aborted)throw error;
  const plain=new Error('the server did not answer. Check your connection and press Refresh.');plain.name='Connection problem';throw plain;
 });
}
function friendlyError(e){
 const text=String(e?.message||'');
 if(e?.name==='TimeoutError'||e?.name==='AbortError'||/Connection problem|signal timed out|aborted|Failed to fetch|NetworkError|Load failed/i.test(text))return 'The connection is slow or offline. We could not confirm the result. Reconnect and check the record before submitting again.';
 return text||'Something went wrong. Please retry.';
}
async function run(fn){const options=arguments[1]||{};if(busy){if(typeof actionFeedbackRefuse==='function')actionFeedbackRefuse(options.origin,options.errorTarget);return;}busy=true;const feedback=typeof actionFeedbackBegin==='function'?actionFeedbackBegin(options):null;try{await fn()}catch(e){if(!feedback||actionFeedbackCurrent(feedback)){if(options.onError)options.onError(e);message(friendlyError(e),true)}}finally{if(feedback)actionFeedbackFinish(feedback);busy=false;replayQueuedNavigation()}}
// The menu item pressed while the last action was still running (workspace-navigation.js), pressed again now.
function replayQueuedNavigation(){const queued=typeof navWhileBusy!=='undefined'?navWhileBusy:null;if(queued){navWhileBusy=null;if(queued.context.current()&&queued.button.isConnected&&!queued.button.hidden)return navigateWorkspace(queued.button,queued);}if(typeof navResumePending==='function')navResumePending();}
let editSaving=false;
$('#editForm').onsubmit=async e=>{e.preventDefault();if(editSaving)return;const form=e.target,actor=me,epoch=actionFeedbackEpoch,record=editing,fields=$('#fields').firstElementChild,current=()=>me===actor&&actionFeedbackEpoch===epoch&&editing===record&&$('#fields').firstElementChild===fields&&form.isConnected,values=Object.fromEntries(new FormData(form));await run(async()=>{editSaving=true;const close=$('#closeEditor'),disabled=close.disabled;close.disabled=true;try{delete form.dataset.validationSubmitted;showFieldErrors(form,{});await save({...record,...values});if(current())await closeWorkspaceDialog($('#editor'))}catch(error){if(current())throw error;}finally{editSaving=false;close.disabled=disabled}},{origin:e.submitter||form.querySelector('[type="submit"]'),errorTarget:$('#formError'),onError:err=>{if(!current())return;if(err.fields){form.dataset.validationSubmitted='true';err.message=showContactValidationSummary(form,Object.values(err.fields).filter(Boolean).length);}showFieldErrors(form,err.fields||{})}})};
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b||b.form&&b.type==='submit')return;if(busy){if(typeof actionFeedbackRefuse==='function'&&actionFeedbackActive?.origin?.node!==b)actionFeedbackRefuse(b);return;}
 if(b.dataset.view)return navigateWorkspace(b);
 if(b.dataset.org||b.dataset.goto)return goProfile(b.dataset.goto?'branch':'client',b.dataset.org||b.dataset.goto);
 if(b.dataset.filter){filter=b.dataset.filter;page=0;return render()}
 if(b.id==='prev'||b.id==='next'){page+=b.id==='prev'?-1:1;return render()}
 if(b.dataset.workCall)return startContactWorkCall(b);
 if(b.dataset.deleteOrg)return run(()=>withClientDirectoryLists(()=>openDeleteRecord('organization',b.dataset.deleteOrg),b));
 if(b.dataset.deleteContact)return run(()=>withClientDirectoryLists(()=>openDeleteRecord('contact',b.dataset.deleteContact),b));
 // Clients & items data (migration 071): the database refuses these saves too; this explains it before a form opens.
 if((b.dataset.edit||b.id==='newContact'||b.dataset.keep||b.dataset.restore||b.dataset.incorrect||b.dataset.productEdit||b.dataset.match)&&!canEditRecords())return message(recordsLockedText,true);
 if(b.dataset.edit)return run(()=>withClientDirectoryLists(()=>{const contact=contacts.find(x=>x.id===b.dataset.edit);if(!contact)throw Error('Contact unavailable. Refresh the list.');return edit(contact)},b));
 if(b.id==='newContact')return edit({id:crypto.randomUUID(),organization_id:selected,status:'review',revision:0});
 if(b.id==='newOrg')return run(()=>withClientDirectoryLists(()=>openOrganizationForm(),b));
 if(b.dataset.editAccount)return openOrganizationForm(orgIndex.get(b.dataset.editAccount));
 if(b.id==='newProduct')return openProductForm();
 if(b.dataset.productEdit)return run(async()=>{const context=typeof catalogIsActive==='function'&&catalogIsActive()?catalogSaveContext():null;try{const product=context?await loadCatalogProduct(b.dataset.productEdit):products.find(x=>x.id===b.dataset.productEdit);if(context&&!context.current())return;if(!product)throw Error('Product unavailable. Refresh the list.');return openProductForm(product)}catch(error){if(!context||context.current())throw error}});
 if(b.dataset.incorrect)return openIncorrectForm(contacts.find(x=>x.id===b.dataset.incorrect));
 if(b.dataset.match)return openMatchForm(products.find(x=>x.id===b.dataset.match));
 if(b.dataset.group)return openBranchForm(orgIndex.get(b.dataset.parent),orgIndex.get(b.dataset.group));
 if(b.dataset.linkParent)return openBranchForm(orgIndex.get(b.dataset.linkParent));
 if(!['logout','refresh','ungroupAccount'].includes(b.id)&&!b.dataset.approveOrg&&!b.dataset.keep&&!b.dataset.restore)return;
 if(b.id==='logout'||b.id==='refresh'){
  const context=workspaceNavigationContext();
  if(!await confirmWorkspaceLeave(context.current)||!b.isConnected)return;
  if(busy){actionFeedbackRefuse(b);return;}
 }
 return run(async()=>{
 if(b.id==='logout'){if(typeof forgetThisDevice==='function')forgetThisDevice();await client.auth.signOut();login()}
 else if(b.id==='refresh'){if(clientDirectoryLanding())return clientDirectoryWorkspace(true);inventoryLoaded=false;if(view==='inventory'&&inventorySection==='stock')await inventoryWorkspace(true);else await load();}
 else if(b.dataset.approveOrg)await approveOrganization(b.dataset.approveOrg);
 else if(b.dataset.keep)await save({...contacts.find(x=>x.id===b.dataset.keep),status:'kept'});
 else if(b.dataset.restore){const c=contacts.find(x=>x.id===b.dataset.restore),r=await client.rpc('restore_contact',{p_id:c.id,p_revision:c.revision});if(r.error)throw r.error;const value=Array.isArray(r.data)?r.data[0]:r.data;contacts[contacts.findIndex(x=>x.id===c.id)]=value;invalidateLocalApproval(c.organization_id);scan();render();message('Contact restored to review.');}
 else if(b.id==='ungroupAccount')await setOrganizationParent(selected,null);
 },{origin:b});
});
if(typeof installWorkspaceHeaderScroll==='function')installWorkspaceHeaderScroll();
(async()=>{const cfg=window.ERP_CONFIG;if(!cfg?.url||!cfg?.key)return setup();if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(cfg.url))return setup();client=supabase.createClient(cfg.url,cfg.key,{auth:{storage:typeof deviceSessionStorage!=='undefined'?deviceSessionStorage:sessionStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},global:{fetch:timedFetch}});client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clearProformaDraftStorage();clear();login()}});await run(load)})();

async function checklist(){
 const r=await client.from('feature_checklist').select('*').order('id');if(r.error)throw r.error;
 $('#content').innerHTML=workspacePageHeader({title:'Setup progress'})+'<p class="muted">Finish and accept Feature 1 before starting the next workflow. Implemented, verified and accepted are different stages.</p>'+['feature-1','later'].map(phase=>'<section class="card"><h2>'+ (phase==='feature-1'?'Feature 1 · Sorting workspace':'Later · One workflow at a time')+'</h2>'+r.data.filter(x=>x.phase===phase).map(x=>`<article class="contact"><small>${esc(x.id)}</small><h3>${esc(x.title)}</h3><p>${esc(x.notes)}</p>${me.role==='owner'?`<label><span>Progress</span><select data-checklist="${esc(x.id)}" data-revision="${esc(x.revision)}">${['pending','implemented','verified','accepted'].map(v=>`<option ${x.status===v?'selected':''}>${v}</option>`).join('')}</select></label>`:`<span class="tag chip chip--${statusTone(x.status==='accepted'?'completed':['implemented','verified'].includes(x.status)?'in_progress':'not_started')}">${esc(x.status)}</span>`}</article>`).join('')+'</section>').join('');
 document.querySelectorAll('[data-checklist]').forEach(el=>el.onchange=()=>run(async()=>{const row=r.data.find(x=>x.id===el.dataset.checklist);const out=await client.rpc('save_checklist',{p_id:row.id,p_revision:row.revision,p_status:el.value,p_notes:row.notes});if(out.error){el.value=row.status;throw out.error}await checklist();message('Checklist progress saved.')}));
}

// Isolated training session. Only the existing authenticated catalogue read reaches the server.
function billingPractice(target,epoch,sourceTask=null){
 const actor=me,stock=new Map(),cart=new Map();
 let step=-1,issue="Inspect equipment and check calibration",request=0,number=crypto.randomUUID().slice(0,8),query='',customer='Training customer';
 const current=()=>me===actor&&sessionLoadEpoch===epoch&&target.isConnected;
 const available=id=>stock.get(id)??10;
 const stages=['Pro forma','Accounting review','TEST tax invoice','Packing','Delivered'];
 const next=['Send to accounting','Make TEST tax invoice','Send to packing','Confirm practice delivery','Start another order'];
 const embedded=target.id==='billingExercise';
 if(!embedded)$('#nav').hidden=true;
 if(sourceTask){
  const data=JSON.parse(sourceTask.details.slice('Billing exercise v1\n'.length));
  if(typeof data.issue!=="string"||!data.issue.trim()||![0,1,2,3].includes(data.step)||typeof data.customer!=='string'||!/^([a-f0-9]{8})$/.test(data.number)||!Array.isArray(data.lines)||!data.lines.length)throw Error('Invalid practice order');
  issue=data.issue;step=data.step;customer=data.customer;number=data.number;
  for(const {id,name,quantity,price,rate} of data.lines){
   if(typeof id!=='string'||typeof name!=='string'||!Number.isInteger(quantity)||quantity<1||quantity>10||!Number.isSafeInteger(price)||price<=0||price>100000000000||!Number.isFinite(rate)||rate<0||rate>100||cart.has(id))throw Error('Invalid practice item');
   cart.set(id,{id,name,quantity,price,rate,...proformaLineTotal({quantity,unitPriceMinor:price,taxBasisPoints:Math.round(rate*100),discountBasisPoints:0})});
   if(step>=2)stock.set(id,10-quantity);
  }
 }
 message('');
 function draw(){
  if(!current())return;
  request++;
  const lines=[...cart.values()],sum=key=>lines.reduce((a,b)=>a+b[key],0);
  target.innerHTML=`<section class="card"><div class="heading"><div><span class="chip chip--warning">Training only · No live transactions</span><h1>Practice billing</h1></div>${embedded?'<button type="button" id="practiceExit">Close</button>':'<a href="./#/go/personal/task">My tasks · shared practice</a>'}</div>
   <p>Each product starts with 10 practice units. Use sample prices and customer names. ${embedded?'Assign a step to create a real training task in a colleague’s queue. Complete your own task separately after handing over.':'For team handoffs, open My tasks → Practice billing.'}</p>
   <p class="muted">${['Service intake',...stages].map((s,i)=>i-1===step?'<strong>'+s+'</strong>':s).join(' → ')}</p>
   <h2>${stages[step]||'Service intake'} · TEST-${number}</h2>
   ${step>=2?'<p class="notice">TEST ONLY · Not valid for tax, payment or delivery</p>':''}
   ${step===-1?`<label>Service request<input id="practiceIssue" maxlength="180" value="${esc(issue)}"></label><label>Practice customer<input id="practiceCustomer" maxlength="100" value="${esc(customer)}"></label>
   <form id="practiceSearch" class="actions"><label>Product name or code<input name="q" type="search" maxlength="160" value="${esc(query)}"></label><button>Search</button></form>
   <p id="practiceResult" role="status"></p><div id="practiceOptions"></div>`:`<p>Service ticket TEST-SRV-${number} · Pro forma TEST-PF-${number}${step>=2?' · TEST-INV-'+number:''}</p><p>${esc(customer)} · ${esc(issue)}</p>`}
   <h3>Order lines</h3>${lines.map((l,i)=>`<div class="actions"><strong>${esc(l.name)}</strong><span>${l.quantity} × ${moneyExactDisplay(l.price)} · VAT ${l.rate}% · ${moneyExactDisplay(l.total)}</span>${step===-1?`<button data-remove-line="${i}">Remove</button>`:''}</div>`).join('')||'<p>Choose a product to begin.</p>'}
   <p>VAT ${moneyExactDisplay(sum('tax'))}</p><h2>Total ${moneyExactDisplay(sum('total'))}</h2>
   <div class="actions">${(step===0||step===1)?'<button id="practiceBack">Edit pro forma</button>':''}${embedded&&step>=0&&step<4?'<button id="practiceAssign">Assign this step</button>':''}<button class="primary-action" id="practiceNext"  ${lines.length?'':'disabled'}>${next[step]||'Create ticket &amp; fill pro forma'}</button></div><p id="practiceError" role="alert"></p></section>`;
  const error=text=>$('#practiceError').textContent=text;
  if(embedded){
   $('#practiceExit').onclick=()=>target.close();
   const assign=target.querySelector('#practiceAssign');
   if(assign)assign.onclick=()=>{
    if(!current()||view!=='personal'||personalSection!=='task'||!$('#manualTasks'))return error('Reopen My tasks to assign this step.');
    const details='Billing exercise v1\n'+JSON.stringify({number,customer,issue,step,lines:lines.map(({id,name,quantity,price,rate})=>({id,name,quantity,price,rate}))});
    if(details.length>4000)return error('Too many items for one task. Split the order into smaller exercises.');
    target.close();target.remove();
    openTeamTaskEditor(null,{title:'[TRAINING] '+stages[step]+' · TEST-'+number,details});
   };
  }
  target.querySelectorAll('[data-remove-line]').forEach(b=>b.onclick=()=>{cart.delete(lines[Number(b.dataset.removeLine)].id);draw();});
  if(step===0||step===1)$('#practiceBack').onclick=()=>{step=-1;draw();};
  $('#practiceNext').onclick=()=>{
   if(!current()||!cart.size)return;
   if(!issue.trim())return error('Enter a service request.');
   if(!customer.trim())return error('Enter a practice customer.');
   if(step===1)for(const l of lines)stock.set(l.id,available(l.id)-l.quantity);
   if(step===4){cart.clear();number=crypto.randomUUID().slice(0,8);step=-1;}else step++;
   draw();
  };
  if(step!==-1)return;
  $('#practiceIssue').oninput=e=>{issue=e.target.value;};
  $('#practiceCustomer').oninput=e=>{customer=e.target.value;};
  const lookup=async page=>{
   const token=++request,result=$('#practiceResult'),options=$('#practiceOptions');
   result.textContent='Loading products…';options.replaceChildren();
   try{
    const data=await requestCatalogPage({p_query:query,p_page:page});
    if(!current()||request!==token)return;
    result.textContent=data.total?data.total+' products · Page '+(data.page+1)+' of '+data.pages:'No matching products.';
    if(!data.rows.length)return;
    options.innerHTML=`<form id="practiceLine"><label>Product and practice stock<select name="practiceProduct">${data.rows.map((p,i)=>`<option value="${i}">${esc(p.name)} · ${esc(p.sku||p.source?.model||'')} · ${available(p.id)} available</option>`).join('')}</select></label>
     <div class="actions"><button type="button" id="practicePrev" ${page?'':'disabled'}>Previous</button><button type="button" id="practiceMore" ${page+1<data.pages?'':'disabled'}>Next</button></div>
     <div class="grid"><label>Quantity<input name="qty" required type="number" min="1" max="10" value="1"></label><label>Practice unit price in TZS before VAT<input name="price" required type="number" min="1" max="1000000000" value="1000"></label><label>Practice VAT %<input name="rate" type="number" required min="0" max="100" step="0.01" value="0"></label></div><button>Add item</button></form>`;
    $('#practicePrev').onclick=()=>lookup(page-1);
    $('#practiceMore').onclick=()=>lookup(page+1);
    $('#practiceLine').onsubmit=e=>{
     e.preventDefault();if(!current()||token!==request)return;
     const f=e.target.elements,p=data.rows[Number(f.practiceProduct.value)],quantity=Number(f.qty.value);
     if(cart.has(p.id))return error('This item is already in the order. Remove it to change the quantity.');
     if(quantity>available(p.id))return error('Only '+available(p.id)+' practice units remain.');
     const price=moneyMinor(f.price.value),rate=Number(f.rate.value);
     const amounts=proformaLineTotal({quantity,unitPriceMinor:price,taxBasisPoints:Math.round(rate*100),discountBasisPoints:0});
     if(!Number.isSafeInteger(sum('total')+amounts.total))return error('Order total is too large.');
     cart.set(p.id,{id:p.id,name:p.name,quantity,price,rate,...amounts});draw();
    };
   }catch{if(current()&&token===request)result.textContent='Catalogue unavailable. Check your product access and try Search again.';}
  };
  $('#practiceSearch').onsubmit=e=>{e.preventDefault();query=e.target.elements.q.value.trim();lookup(0);};
  lookup(0);
 }
 draw();
}
