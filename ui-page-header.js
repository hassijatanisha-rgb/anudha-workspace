'use strict';

// Markup slots belong to the caller; database text must pass through esc first.
function workspacePageHeader({title,subtitle='',titleAttrs='',back='',breadcrumbs='',actions=''}={}){
 const [,destination,section]=typeof location==='undefined'?[]:location.hash.replace(/^#\//,'').split('/');
 const area=typeof view==='string'?view:destination;
 const icons=typeof navIcons==='undefined'?null:navIcons;
 const path=icons&&(icons[area+':'+section]||icons[area]);
 const icon=typeof path==='string'?`<svg class="workspace-title-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${esc(path)}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`:'';
 return `<div class="workspace-page-header">${breadcrumbs?`<nav class="workspace-page-breadcrumbs" aria-label="Breadcrumb">${breadcrumbs}</nav>`:''}<div class="workspace-page-toolbar">${back?`<div class="workspace-page-back">${back}</div>`:''}<div class="workspace-page-heading">${icon}<h1${titleAttrs?' '+titleAttrs:''}>${esc(title||'')}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>${actions?`<div class="actions workspace-page-actions">${actions}</div>`:''}</div></div>`;
}

let workspaceHeaderScrollInstalled=false;
function syncWorkspaceHeaderScroll(){document.body.classList.toggle('workspace-page-scrolled',window.scrollY>0);}
function installWorkspaceHeaderScroll(){
 if(!workspaceHeaderScrollInstalled){workspaceHeaderScrollInstalled=true;window.addEventListener('scroll',syncWorkspaceHeaderScroll,{passive:true});}
 syncWorkspaceHeaderScroll();
 installWorkspacePrimaryAction();
}

let workspacePrimaryButton=null,workspacePrimaryResize=null,workspacePrimaryWatch=null;
function workspacePrimaryCandidate(){
 const content=document.getElementById('content'),nav=document.getElementById('nav');
 if(!content||!nav||nav.hidden)return null;
 const header=content.querySelector('.workspace-page-header'),actions=header?.querySelector('.workspace-page-actions');
 const button=actions?.querySelector('button#newProforma,button#newProduct,button#newLead,button#newPurchase,button#newSupplier,button#travelNew,button[data-contract-new]');
 if(!button?.isConnected||button.parentElement!==actions||button.closest('form')||button.closest('dialog'))return null;
 for(let node=button;node;node=node.parentElement)if(node.hidden||node.inert)return null;
 if(button.id==='newLead'&&content.querySelector('#leadBack'))return null;
 if(button.id==='travelNew'&&content.querySelector('#travelClose'))return null;
 if(button.hasAttribute('data-contract-new')&&content.querySelector('[data-contract-back]'))return null;
 return button;
}
function syncWorkspacePrimaryAction(){
 const button=workspacePrimaryCandidate();if(button===workspacePrimaryButton)return;
 workspacePrimaryResize?.disconnect();workspacePrimaryResize=null;
 workspacePrimaryButton?.removeAttribute('data-workspace-primary');workspacePrimaryButton=button;
 const root=document.documentElement;root.removeAttribute('data-workspace-primary');root.style.removeProperty('--workspace-primary-height');
 if(!button)return;
 button.setAttribute('data-workspace-primary','');root.setAttribute('data-workspace-primary','');
 const measure=()=>{
  if(workspacePrimaryButton!==button||workspacePrimaryCandidate()!==button)return;
  const height=button.getBoundingClientRect().height;
  if(Number.isFinite(height)&&height>0)root.style.setProperty('--workspace-primary-height',`${Math.ceil(height)}px`);
 };
 // The original control can wrap at larger text sizes; reserve its rendered height.
 workspacePrimaryResize=new ResizeObserver(measure);workspacePrimaryResize.observe(button);measure();
}
function clearWorkspaceRecordTitle(){
 const previous=document.getElementById('content')?.querySelector('h1');if(previous)previous.suppressRecordTitle=true;
 syncWorkspaceDocumentTitle();
}
function syncWorkspaceDocumentTitle(){
 const content=document.getElementById('content'),nav=document.getElementById('nav');
 if(!content||!nav)return;
 const heading=content.querySelector('h1'),name=heading?.textContent?.trim()||'';
 let label='';
 if(nav.hidden){
  label=content.querySelector('#login')?'Sign in':['Choose your own password','Enter your code','Set up two-step sign-in','Connect your workspace'].includes(name)?name:'';
 }else{
  const route=nav.querySelector('[data-view][aria-current="page"]:not([hidden])');
  const module=content.querySelector('[data-accounting-section][aria-current="page"]');
  label=(module||route)?.textContent.trim()||'';
  if(name==='Workspace could not load'||content.querySelector('#recordRetry,#booksInvoiceRecordRetry'))label='Workspace unavailable';
  // Only system document numbers can be appended. Page headings can otherwise contain a private client name.
  else if(route&&heading&&!heading.suppressRecordTitle&&!document.getElementById('notice')?.classList.contains('error')){
   const reference=/^(?:(?:Invoice|Opening balance|Pro forma) )?(?:INV|PF|DN|CT|REQ|INQ|CMP|SC|PO|TK)-\d{4,8}(?:-\d{1,8})?$/i;
   if(heading.id==='profileOrganizationName'){
    const record=typeof workspaceRecordRoute==='function'&&workspaceRecordRoute(location.hash);
    if(record&&['client','branch'].includes(record.kind)&&typeof selected!=='undefined'&&selected===record.id)label=(record.kind==='client'?'Client':'Branch')+' · '+record.id.slice(0,8);
   }else if(reference.test(name))label=(label?label+' · ':'')+name;
  }
 }
 const title=label?label+' · Anudha ERP':'Anudha · ERP Workspace';
 if(document.title!==title)document.title=title;
}
function installWorkspacePrimaryAction(){
 if(!workspacePrimaryWatch){workspacePrimaryWatch=new MutationObserver(()=>{syncWorkspacePrimaryAction();syncWorkspaceDocumentTitle();});workspacePrimaryWatch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert','aria-current']});}
 syncWorkspacePrimaryAction();syncWorkspaceDocumentTitle();
}
