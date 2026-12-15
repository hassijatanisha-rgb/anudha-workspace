'use strict';

const taskPreviewBindings=new WeakMap();

// One delegated binding per register also supports records replaced by paging.
function bindTaskPreview(root,options){
 const previous=taskPreviewBindings.get(root);
 if(previous){previous.close();previous.options=options;return previous.close;}
 const binding={options,close};
 function current(){return binding.options.current();}
 function rowFor(control){return binding.options.rowFor(control);}
 const {subjectSelector,previewSelector}=options;
 let anchor=null,activeRow=null,panel=null,openTimer,closeTimer,events,watch,pinned=false;
 const controlFor=target=>target?.closest?.(subjectSelector+','+previewSelector);
 const id='task-preview-'+crypto.randomUUID();
 function close(){
  clearTimeout(openTimer);openTimer=null;clearTimeout(closeTimer);
  events?.abort();watch?.disconnect();
  if(anchor){
   const ids=(anchor.getAttribute('aria-describedby')||'').split(/\s+/).filter(value=>value&&value!==id);
   if(ids.length)anchor.setAttribute('aria-describedby',ids.join(' '));else anchor.removeAttribute('aria-describedby');
  }
  panel?.remove();panel=null;anchor=null;activeRow=null;pinned=false;
 }
 function position(){
  if(!panel)return;
  const rect=anchor.getBoundingClientRect(),box=panel.getBoundingClientRect(),gap=6,edge=8;
  const top=rect.bottom+gap+box.height<=innerHeight-edge?rect.bottom+gap:rect.top-gap-box.height;
  panel.style.top=Math.max(edge,Math.min(top,innerHeight-box.height-edge))+'px';
  panel.style.left=Math.max(edge,Math.min(rect.left,innerWidth-box.width-edge))+'px';
 }
 function show(control,row){
  openTimer=null;
  if(!root.isConnected||!control.isConnected||!current()||activeRow!==row)return close();
  panel=document.createElement('div');panel.id=id;panel.dataset.taskPreviewPanel='';panel.setAttribute('role','tooltip');
  panel.textContent='Loading preview…';root.append(panel);
  control.setAttribute('aria-describedby',[control.getAttribute('aria-describedby'),id].filter(Boolean).join(' '));
  const shown=panel;
  events=new AbortController();const options={signal:events.signal};
  document.addEventListener('pointerdown',event=>{if(!panel.contains(event.target)&&!controlFor(event.target))close();},options);
  document.addEventListener('keydown',event=>{if(event.key==='Escape')close();},options);
  window.addEventListener('resize',close,options);
  window.addEventListener('scroll',event=>{if(!shown.contains(event.target))close();},{...options,capture:true});
  watch=new MutationObserver(()=>{if(!control.isConnected||!root.contains(control)||!current())close();});
  watch.observe(document.body,{childList:true,subtree:true});
  position();
  Promise.resolve().then(()=>panel===shown&&current()?binding.options.load(row):[]).then(entries=>{
   if(panel!==shown||!current()||!control.isConnected)return;
   const list=document.createElement('dl');
   for(const [label,value] of entries){
    if(!value)continue;
    const term=document.createElement('dt'),description=document.createElement('dd');
    term.textContent=label;description.textContent=String(value).slice(0,600);list.append(term,description);
   }
   if(list.children.length)shown.replaceChildren(list);else shown.textContent='No comments or details yet.';
   position();
  }).catch(()=>{if(panel===shown&&current()){shown.textContent='Preview unavailable. Open the record for details.';position();}});
 }
 function open(control,delay,hold=false){
  if(!control||!root.contains(control)||!current())return;
  const row=rowFor(control);if(!row)return;
  clearTimeout(closeTimer);
  if(row===activeRow&&(panel||openTimer)){
   pinned=pinned||hold;
   if(!panel&&!delay){clearTimeout(openTimer);show(anchor,row);}
   return;
  }
  close();anchor=control;activeRow=row;pinned=hold;
  if(delay)openTimer=setTimeout(()=>show(control,row),delay);else show(control,row);
 }
 function leave(next){
  if(pinned||panel?.contains(next)||rowForControl(next)===activeRow)return;
  clearTimeout(openTimer);openTimer=null;clearTimeout(closeTimer);closeTimer=setTimeout(close,140);
 }
 function rowForControl(target){
  const control=controlFor(target);return control&&root.contains(control)?rowFor(control):null;
 }
 root.addEventListener('pointerover',event=>{
  if(event.pointerType==='touch')return;
  if(panel?.contains(event.target)){clearTimeout(closeTimer);return;}
  open(controlFor(event.target),260);
 });
 root.addEventListener('pointerout',event=>{if(event.pointerType!=='touch'&&anchor)leave(event.relatedTarget);});
 root.addEventListener('focusin',event=>open(controlFor(event.target),0));
 root.addEventListener('focusout',event=>{if(anchor)leave(event.relatedTarget);});
 root.addEventListener('click',event=>{
  const control=event.target.closest?.(previewSelector);
  if(control){if(pinned&&rowFor(control)===activeRow)close();else open(control,0,true);}
  else if(controlFor(event.target))close();
 });
 taskPreviewBindings.set(root,binding);return close;
}

async function teamTaskPreviewEntries(id){
 const [task,updates]=await Promise.all([
  client.from('team_tasks').select('details,close_note').eq('id',id).single(),
  client.from('team_task_events').select('note').eq('task_id',id).eq('action','progress').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1)
 ]);
 if(task.error||updates.error||!task.data)throw Error('Preview unavailable');
 return [['Latest progress',updates.data?.[0]?.note],['Details',task.data.details],['Result',task.data.close_note]];
}

function installTeamTaskPreviews(root,current){
 return bindTaskPreview(root,{
  subjectSelector:'[data-team-task-open]',previewSelector:'[data-team-task-preview]',current,
  rowFor:control=>control.closest('[data-team-task]'),
  async load(card){
   if(card.dataset.teamTaskOrigin==='sangam'){
    const sourceId=card.querySelector('[data-team-task-open]').dataset.teamTaskOpen;
    return serviceRegisterPreview({origin:'crm',source_module:'task',source_id:sourceId});
   }
   return teamTaskPreviewEntries(card.dataset.teamTask);
  }
 });
}
