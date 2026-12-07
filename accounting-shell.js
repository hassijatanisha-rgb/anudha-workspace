'use strict';
const accountingMenu=[
 ['Workspace',[['overview','Overview']]],
 ['Transactions',[['invoices','Customer invoices'],['receipts','Customer receipts'],['suppliers','Supplier accounts'],['credits','Customer credits'],['journal','Journal entries']]],
 ['Accounts & reports',[['accounts','Chart of accounts'],['reports','Financial reports'],['valuation','Stock accounting'],['bank','Bank reconciliation']]],
 ['Tools',[['import','Import Excel'],['opening','Opening receivables'],['forms','Company forms'],['closing','Year-end close']]]
];
function accountingShell(content,section){
 return `<div class="acct-shell"><aside class="acct-sidebar"><p class="acct-sidebar-title">Accounting</p><nav class="acct-module-nav" aria-label="Accounting sections">${accountingMenu.map(([group,items])=>`<div class="acct-nav-group"><p>${esc(group)}</p>${items.map(([key,label])=>`<button type="button" data-accounting-section="${key}"${key===section?' aria-current="page"':''}>${esc(label)}</button>`).join('')}</div>`).join('')}</nav></aside><div class="acct-main"><label class="acct-section-picker"><span>Accounting section</span><select data-accounting-picker>${accountingMenu.map(([group,items])=>`<optgroup label="${esc(group)}">${items.map(([key,label])=>`<option value="${key}"${key===section?' selected':''}>${esc(label)}</option>`).join('')}</optgroup>`).join('')}</select></label>${content}</div></div>`;
}
function bindAccountingShell(current){
 const [picker]=document.querySelectorAll('.acct-section-picker'),[header]=document.querySelectorAll('.acct-main .workspace-page-header');
 if(picker&&header&&header.nextElementSibling!==picker)header.after(picker);
 document.querySelectorAll('[data-accounting-section]').forEach(button=>button.onclick=()=>{
  if(!current()||!button.isConnected||button.disabled)return;
  const context=workspaceNavigationContext();
  return openAccountingSection(button.dataset.accountingSection,{context:{current:()=>current()&&button.isConnected&&context.current()}});
 });
 document.querySelectorAll('[data-accounting-picker]').forEach(select=>{
  const selected=select.value;
  select.onchange=()=>{
   const section=select.value;select.value=selected;
   if(!current()||!select.isConnected||select.disabled||section===selected)return;
   const context=workspaceNavigationContext();
   return openAccountingSection(section,{context:{current:()=>current()&&select.isConnected&&context.current()}});
  };
 });
}

const accountingDraftStates=new WeakMap();
function trackAccountingDraft(form,snapshot,current,baseline=snapshot()){
 const state={snapshot,current,baseline,pending:false};
 accountingDraftStates.set(form,state);
 return state;
}
async function confirmAccountingDraftLeave(current){
 const form=$('#booksJournalForm')||$('#accountingForm form');
 const state=form&&accountingDraftStates.get(form);
 if(!state||!state.current())return current();
 const before=state.snapshot();
 if(before===state.baseline)return current();
 if(state.pending||!current())return false;
 state.pending=true;
 try{
  const discard=await askConfirm({title:'Discard unsaved changes?',body:'Your edits to this draft will be lost.',confirmLabel:'Discard changes',tone:'danger'});
  return discard&&current()&&state.current()&&form.isConnected&&state.snapshot()===before;
 }finally{state.pending=false;}
}
function accountingListChoices(choices,selected){
 return `<div class="actions acct-list-choices" role="group" aria-label="Choose a list or task">${choices.map(([key,label,count])=>`<button type="button" data-accounting-choice="${key}" aria-controls="${key}" aria-pressed="${selected===key}">${esc(label)} <span data-choice-count>${Number.isInteger(count)?'('+count+')':''}</span></button>`).join('')}</div>`;
}
function bindAccountingListChoices(selected,remember){
 const buttons=document.querySelectorAll('[data-accounting-choice]');
 const show=key=>{
  for(const button of buttons){
   const active=button.dataset.accountingChoice===key;
   button.setAttribute('aria-pressed',String(active));
   $('#'+button.dataset.accountingChoice).hidden=!active;
  }
 };
 for(const button of buttons)button.onclick=()=>{remember(button.dataset.accountingChoice);show(button.dataset.accountingChoice);};
 show(selected);
}
