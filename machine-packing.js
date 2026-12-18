// A unit belongs to a delivery line until the installation asset takes over.
async function openMachinePacking(delivery,job){
 const engineering=!!job,actor=me;
 async function request(change=null){
  const {data,error}=await client.rpc('machine_packing_list',{p_delivery:delivery,p_job:job,p_change:change});
  if(error)throw Error(error.message);
  if(actor!==me)throw Error('Session changed. Reopen the checklist.');
  return data;
 }
 const units=await request();
 const dialog=document.createElement('dialog');
 dialog.innerHTML=`<div class="machine-lists"><div class="heading"><h2>Machine packing checklist</h2><button type="button">Close</button></div>
 <p class="muted">${!units.length?'No linked machine units for this record.':engineering?'Verify each packed item before leaving. Collect anything outstanding and mark it collected.':'Add reagents, consumables and accessories for each machine. Leave items unticked for Engineering to collect. Save each machine separately.'}</p></div>`;
 const body=dialog.firstElementChild;
 let busy=false;
 function dismiss(){
  if(!busy&&(!body.querySelector('[data-unsaved]')||confirm('Discard unsaved checklist changes?')))closeWorkspaceDialog(dialog);
 }
 body.querySelector('button').onclick=dismiss;
 dialog.oncancel=e=>{e.preventDefault();dismiss();};
 dialog.onclose=()=>dialog.remove();
 for(const unit of units){
  const form=document.createElement('form');
  form.className='card machine-list';
  form.innerHTML=`<h3>${esc(unit.name)} · Unit ${esc(unit.unit)}</h3>
  ${unit.batch?`<small>Batch ${esc(unit.batch)}</small>`:''}
  <p class="machine-count"></p><div class="machine-items"></div>
  <div class="actions">${!engineering?'<button type="button">Add item</button>':''}
  ${unit.editable?'<button type="submit" class="primary-action">Save checklist</button>':'<small>Only the assigned engineer or owner can verify an open job.</small>'}</div>
  <div role="status"></div>`;
  body.append(form);
  const items=form.querySelector('.machine-items'),status=form.querySelector('[role=status]');
  function summary(){
   const count=items.children.length,done=items.querySelectorAll('input:checked').length;
   form.querySelector('.machine-count').textContent=count?`${done} of ${count} ${engineering?'verified or collected':'packed'} · ${count-done} remaining`:'No items added';
  }
  function dirty(){form.dataset.unsaved='';status.textContent='Unsaved changes';summary();}
  function add(item){
   const row=document.createElement('div');
   row.className='machine-item';
   row.innerHTML=engineering?
    `<strong>${esc(item.name)} · ${esc(item.qty)}</strong><span>${item.packed?'Packed by Stores':'Left for Engineering'}</span>
    <label class="packing-check"><input type="checkbox" ${item.verified?'checked':''} ${unit.editable?'':'disabled'}>${item.packed?'Verified':'Collected'}</label>`:
    `<div class="machine-fields"><label>Item<input required maxlength="150" name="item" value="${esc(item.name)}"></label>
    <label>Quantity and unit<input required maxlength="40" name="qty" value="${esc(item.qty)}"></label></div>
    <div class="actions"><label class="packing-check"><input type="checkbox" ${item.packed?'checked':''}>Packed</label><button type="button">Remove</button></div>`;
   items.append(row);
   if(!engineering)row.querySelector('button').onclick=()=>{row.remove();dirty();form.querySelector('button[type=button]').focus();};
   return row;
  }
  unit.items.forEach(add);summary();
  if(!engineering)form.querySelector('.actions > button[type=button]:first-child').onclick=()=>{
   if(items.children.length>=100){status.textContent='Maximum 100 items per machine.';return;}
   add({name:'',qty:''}).querySelector('input').focus();dirty();
  };
  form.oninput=dirty;
  form.onsubmit=async e=>{
   e.preventDefault();
   if(busy||!unit.editable||!form.hasAttribute('data-unsaved'))return;
   const rows=Array.from(items.children,(row,i)=>{
    const checked=row.querySelector('[type=checkbox]').checked;
    return engineering?{...unit.items[i],verified:checked}:{name:row.querySelector('[name=item]').value.trim(),qty:row.querySelector('[name=qty]').value.trim(),packed:checked,verified:false};
   });
   if(rows.some(row=>!row.name||!row.qty)){status.textContent='Enter an item and quantity for each row.';return;}
   busy=true;form.inert=true;status.textContent='Saving…';
   try{
    const updated=await request({line:unit.line,unit:unit.unit,revision:unit.revision,items:rows});
    Object.assign(unit,updated.find(u=>u.line===unit.line&&u.unit===unit.unit));
    delete form.dataset.unsaved;status.textContent='Checklist saved';
   }catch(error){status.textContent=error.message;}
   finally{busy=false;form.inert=false;}
  };
 }
 document.body.append(dialog);showWorkspaceDialog(dialog);
}
