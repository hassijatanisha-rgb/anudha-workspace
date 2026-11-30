'use strict';

function booksClosePreview(data,from,to){
 const integer=value=>typeof value==='string'&&/^(?:0|-?[1-9]\d*)$/.test(value);
 if(data?.period_start!==from||data.period_end!==to||!Number.isSafeInteger(data.settings_version)
  ||typeof data.retained_id!=='string'||!data.retained_id||typeof data.retained_code!=='string'||typeof data.retained_name!=='string'
  ||!integer(data.profit_minor)||typeof data.journal_count!=='string'||!/^\d+$/.test(data.journal_count)||!Array.isArray(data.lines)||data.lines.length>200)
  throw Error('The closing preview is incomplete. Preview the period again.');
 const seen=new Set();
 let net=0n;
 for(const line of data.lines){
  if(!line||typeof line.account_id!=='string'||seen.has(line.account_id)||!['income','expense'].includes(line.account_type)
   ||typeof line.code!=='string'||typeof line.name!=='string'||!integer(line.debit_minor)||!integer(line.credit_minor))
   throw Error('The closing journal details are incomplete.');
  seen.add(line.account_id);
  const debit=BigInt(line.debit_minor),credit=BigInt(line.credit_minor);
  if(debit<0n||credit<0n||(debit>0n)===(credit>0n))throw Error('The closing journal amounts are invalid.');
  net+=debit-credit;
 }
 if(net!==BigInt(data.profit_minor))throw Error('The preview does not balance to retained earnings.');
 return data;
}

function booksCloseLines(data){
 const rows=data.lines.map(line=>[line.code+' · '+line.name,line.debit_minor,line.credit_minor]);
 const profit=BigInt(data.profit_minor);
 if(profit)rows.push([data.retained_code+' · '+data.retained_name,profit<0n?-profit:0n,profit>0n?profit:0n]);
 if(!rows.length)return '<p>There are no income or expense balances to transfer. Closing will record the approval and lock the period.</p>';
 return '<div class="table-wrap" tabindex="0" role="region" aria-label="Closing journal"><table><thead><tr><th scope="col">Account</th><th scope="col" class="numeric-cell">Debit · TZS</th><th scope="col" class="numeric-cell">Credit · TZS</th></tr></thead><tbody>'+
  rows.map(([name,debit,credit])=>`<tr><th scope="row">${esc(name)}</th><td class="numeric-cell">${esc(booksMoney(debit))}</td><td class="numeric-cell">${esc(booksMoney(credit))}</td></tr>`).join('')+'</tbody></table></div>';
}

async function periodClosingWorkspace(actor,current){
 const body=$('#booksBody'),session=me,active=()=>current()&&me===session&&me.user_id===actor&&body.isConnected;
 const history=await booksSelectAll('acc_period_closes','id,period_start,period_end,journal_entry_id,preview,reason,created_by,created_at',q=>q.order('period_end',{ascending:false}));
 if(!active())return;
 const historyHtml=history.map(row=>{
  const preview=booksClosePreview(row.preview,row.period_start,row.period_end);
  const approver=typeof employeeName==='function'?employeeName(row.created_by):row.created_by;
  return `<details><summary>${esc(row.period_start)} to ${esc(row.period_end)} · ${esc(booksMoney(preview.profit_minor))}</summary><p>Approved by ${esc(approver)} · ${esc(row.created_at)}<br>${esc(row.reason)}</p><p>Voucher ${esc(row.id)}${row.journal_entry_id?' · Journal '+esc(row.journal_entry_id):''}</p>${booksCloseLines(preview)}</details>`;
 }).join('');
 const start=history.length?booksAddDays(history[0].period_end,1):'';
 body.innerHTML=`<section class="card"><h2>Preview a fiscal period</h2><p>Enter the dates approved for your financial year. A close transfers the period’s profit or loss to retained earnings.</p>
 <form id="booksCloseDates" class="grid">${booksDateField('from','Start date',start)}${booksDateField('to','End date','')}<div class="actions wide"><button type="submit">Preview closing journal</button></div></form>
 <p data-close-status role="status"></p></section><section class="card" data-close-preview hidden></section>
 <section class="card"><h2>Closed periods</h2>${historyHtml||'<p>No fiscal periods have been closed.</p>'}</section>`;
 const dates=body.querySelector('#booksCloseDates'),status=body.querySelector('[data-close-status]'),preview=body.querySelector('[data-close-preview]');
 let epoch=0,posting=null;
 const invalidate=()=>{epoch++;preview.replaceChildren();preview.hidden=true;status.textContent='';};
 dates.oninput=()=>{if(active()&&!posting?.locked())invalidate();};
 dates.onsubmit=async event=>{
  event.preventDefault();if(!active()||!dates.reportValidity()||posting?.locked())return;
  invalidate();
  const attempt=epoch,from=dates.elements.from.value,to=dates.elements.to.value,valid=()=>active()&&dates.isConnected&&attempt===epoch;
  status.textContent='Loading closing journal…';
  try{
   const data=booksClosePreview(await booksRpc('preview_period_close',{p_from:from,p_to:to}),from,to);
   if(!valid())return;
   preview.hidden=false;status.textContent='Preview ready.';
   preview.innerHTML=`<h2>Closing journal</h2><p>${esc(from)} to ${esc(to)} · Profit / (loss) ${esc(booksMoney(data.profit_minor))} · ${esc(data.journal_count)} journal entries reviewed</p>${booksCloseLines(data)}
   ${me.role==='owner'?`<form data-close-form><p class="error" role="alert"></p><label><span>Approval reason · required</span><textarea name="reason" minlength="5" maxlength="300" required></textarea></label>
   <label><input type="checkbox" name="confirm" required> I approve the closing entries and the permanent lock through ${esc(to)}.</label>
   <p>Use a later open period for corrections. The ordinary book lock cannot reopen this period.</p><button type="submit" class="button-primary">Post year-end close</button></form>`:'<p>The owner with accounting access can post this close.</p>'}`;
   const form=preview.querySelector('[data-close-form]');if(!form)return;
   const id=crypto.randomUUID();
   posting=booksAutomationBind(form,{current:valid,rpc:'post_period_close',label:'year-end close',
    read:()=>{if(!valid()||!form.elements.confirm.checked||from!==dates.elements.from.value||to!==dates.elements.to.value)throw Error('Preview and approve these dates before closing.');
     dates.inert=true;return {p_id:id,p_from:from,p_to:to,p_expected:data,p_reason:form.elements.reason.value.trim()};},
    verify:(result,args)=>{
     const saved=booksExactRecord(result,{id:args.p_id,period_start:from,period_end:to,reason:args.p_reason,created_by:actor},['created_at']);
     const receipt=booksClosePreview(saved.preview,from,to);
     const changed=['profit_minor','retained_id','retained_code','retained_name','journal_count','settings_version','locked_through'].some(key=>receipt[key]!==data[key])
      ||receipt.lines.length!==data.lines.length||receipt.lines.some((line,index)=>['account_id','code','name','account_type','debit_minor','credit_minor'].some(key=>line[key]!==data.lines[index][key]));
     if(changed||(data.lines.length?saved.journal_entry_id!==id:saved.journal_entry_id!==null))throw Error('The closing voucher details could not be verified.');
     return saved;
    },confirmation:()=>`Fiscal period closed through ${to}.`,open:()=>periodClosingWorkspace(actor,current)});
   // A rejected attempt stays editable. An uncertain attempt keeps the same preview and request ID.
   const submit=form.onsubmit;
   form.onsubmit=async event=>{try{await submit(event);}finally{if(valid()&&!posting.locked())dates.inert=false;}};
  }catch(error){if(valid())status.textContent=error.message;}
 };
}
