'use strict';

function bankReconciliationMinor(value){
 const text=String(value??'').trim();
 const parts=/^([+-]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text);
 if(!parts||text.length>32)throw Error('Use a TZS amount with up to two decimal places.');
 const amount=BigInt(parts[2].replaceAll(',','')+(parts[3]||'').padEnd(2,'0'))*(parts[1]==='-'?-1n:1n);
 if(amount<-(1n<<63n)||amount>(1n<<63n)-1n)throw Error('The amount exceeds the accounting limit.');
 return String(amount);
}
function bankStatementFile(workbook){
 const sheet=workbook.Sheets[workbook.SheetNames[0]];
 if(!sheet?.['!ref'])throw Error('The CSV needs a header row.');
 const range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
 if(range.e.r>1000||range.e.c>49)throw Error('Use at most 1,000 transaction rows and 50 columns.');
 const cells=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:true,range:0});
 const headers=cells.shift()?.map(value=>String(value).replace(/^\uFEFF/,'').trim());
 if(!headers?.some(Boolean))throw Error('The first CSV row must contain column names.');
 return {headers,rows:cells};
}
const bankStatementFields=[
 ['id','Transaction ID',['transaction id','bank id','transaction number']],
 ['date','Date',['date','value date','transaction date']],
 ['amount','Signed amount',['amount','signed amount']],
 ['in','Money in',['money in','credit','deposit']],['out','Money out',['money out','debit','withdrawal']],
 ['description','Description',['description','details','narration','memo']],
 ['currency','Currency',['currency','currency code']]
];
function bankStatementReview(file,mapping,from,to,opening,closing){
 if(financialImportDate(from)!==from||financialImportDate(to)!==to||to<from||(Date.parse(to)-Date.parse(from))/86400000>365)throw Error('Choose a statement period of 1–366 days.');
 const indices=Object.values(mapping).filter(index=>index!==null);
 if(indices.some(i=>!Number.isInteger(i)||i<0||i>=file.headers.length)||new Set(indices).size!==indices.length)throw Error('Map each selected column once.');
 const split=mapping.amount==null;
 if(mapping.id==null||mapping.date==null||(split&&(mapping.in==null||mapping.out==null))||(!split&&(mapping.in!=null||mapping.out!=null)))throw Error('Map Transaction ID and Date, then either Signed amount or both Money in and Money out.');
 const rows=[],ids=new Set();let total=BigInt(bankReconciliationMinor(opening));
 file.rows.forEach((row,index)=>{
  if(row.every(cell=>String(cell).trim()===''))return;
  const field=key=>String(row[mapping[key]]??'').trim();
  try{
   const transaction_id=field('id'),description=field('description'),value_date=financialImportDate(field('date'));
   if(!transaction_id||transaction_id.length>120||ids.has(transaction_id))throw Error('Use a unique bank transaction ID of at most 120 characters.');
   if(description.length>300)throw Error('Shorten the description to 300 characters.');
   if(value_date<from||value_date>to)throw Error('The date falls outside the statement period.');
   if(mapping.currency!=null&&field('currency').toUpperCase()!=='TZS')throw Error('Only TZS transactions can be reconciled.');
   let amount;
   if(split){
    const incoming=BigInt(bankReconciliationMinor(field('in')||'0')),outgoing=BigInt(bankReconciliationMinor(field('out')||'0'));
    if(incoming<0n||outgoing<0n||(incoming>0n)===(outgoing>0n))throw Error('Enter a positive amount on only one side.');
    amount=incoming-outgoing;
   }else amount=BigInt(bankReconciliationMinor(field('amount')));
   if(amount===0n)throw Error('Enter a nonzero transaction amount.');
   rows.push({transaction_id,value_date,description,amount_minor:String(amount)});ids.add(transaction_id);total+=amount;
  }catch(error){throw Error('CSV row '+(index+2)+': '+error.message);}
 });
 if(total!==BigInt(bankReconciliationMinor(closing)))throw Error('Opening balance plus the CSV transactions differs from the entered closing balance.');
 return rows;
}

async function bankReconciliationWorkspace(actor,current){
 const root=$('#booksBody'),active=()=>current()&&me?.user_id===actor&&root.isConnected;
 let epoch=0;
 const table=(headers,rows)=>'<div class="table-wrap" role="region" tabindex="0" aria-label="'+esc(headers[0])+'"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
 const cells=values=>'<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
 const button=(label,attr,value)=>'<button type="button" '+attr+'="'+esc(value)+'">'+esc(label)+'</button>';
 const heading=(title,actions='')=>'<div class="heading"><h2>'+esc(title)+'</h2><div class="actions">'+actions+'</div></div>';
 const money=minor=>booksMoney(minor);
 const load=async(id=null,page=0,focus=null)=>{
  const request=++epoch;
  const data=await booksRpc('get_bank_reconciliation',{p_statement_id:id,p_book_page:page,p_focus_line:focus});
  if(!active()||request!==epoch)return;
  if(!Array.isArray(data?.accounts)||!Array.isArray(data.statements)||(id&&data.statement?.id!==id))throw Error('Reload the bank reconciliation details.');
  if(!id){
   root.innerHTML='<section class="card">'+heading('Bank statements',button('Import statement','data-bank-import',''))+
    '<p>Compare a TZS bank, cash or mobile money statement with posted entries in the same account.</p>'+
    (data.statements.length?table(['Statement','Account','Period','Status','Action'],data.statements.map(s=>'<tr><td>'+esc(s.reference)+'</td><td>'+esc(s.account)+'</td><td>'+esc(s.date_from)+' to '+esc(s.date_to)+'</td><td>'+(s.withdrawn?'Withdrawn':s.reconciled===true?'Reconciled':s.reconciled===false?'Needs review':'Open to check')+'</td><td>'+button('Open statement','data-bank-open',s.id)+'</td></tr>')):'<p>No statements imported.</p>')+'</section>';
   root.querySelector('[data-bank-import]').onclick=()=>openImport(data.accounts);
   root.querySelectorAll('[data-bank-open]').forEach(el=>el.onclick=()=>run(()=>load(el.dataset.bankOpen),{origin:el}));return;
  }
  renderDetail(data,page,focus);
 };
 const renderDetail=(data,page,focus)=>{
  const s=data.statement;
  booksExactRows([s],['opening_minor','closing_minor','book_opening_minor','book_closing_minor','opening_difference_minor','difference_minor','unmatched_bank_minor','unmatched_book_minor']);
  booksExactRows(s.bank_lines,['amount_minor']);booksExactRows(s.book_lines,['amount_minor']);
  const bankLine=s.bank_lines.find(l=>l.id===focus),withdrawn=!!s.withdrawal;
  const state=withdrawn?'Withdrawn':s.reconciled?'Reconciled':'Needs review';
  const account=data.statements.find(row=>row.id===s.id)?.account;
  const openRegister=button('Statements','data-bank-register','');
  root.innerHTML='<section class="card">'+heading(s.reference,openRegister)+
   '<p>'+esc(account)+' · '+esc(s.date_from)+' to '+esc(s.date_to)+' · TZS</p><p role="status"><strong>'+state+'</strong></p>'+
   table(['Balance','Statement','General ledger','Statement minus ledger'],[
    cells(['Opening',money(s.opening_minor),money(s.book_opening_minor),money(s.opening_difference_minor)]),
    cells(['Closing',money(s.closing_minor),money(s.book_closing_minor),money(s.difference_minor)])])+
   '<p>Unmatched bank transactions: '+esc(s.unmatched_bank_count)+' · '+esc(money(s.unmatched_bank_minor))+
   '. Unmatched ledger postings: '+esc(s.unmatched_book_count)+' · '+esc(money(s.unmatched_book_minor))+'.</p>'+
   (withdrawn?'<p>Withdrawal: '+esc(s.withdrawal.reason)+' · '+esc(s.withdrawal.at)+' · '+esc(s.withdrawal.by)+'</p>':'')+
   '</section><section class="card"><h2>Statement transactions</h2>'+
   (s.bank_lines.length?table(['Date','Transaction ID','Description','Signed amount','Matching'],s.bank_lines.map(l=>{
    const action=l.match_id?esc(l.entry_number)+' · line '+esc(l.line_no)+' '+(withdrawn?'':button('Undo match','data-bank-unmatch',l.id)):
     withdrawn?'Unmatched':button('Find matching posting','data-bank-focus',l.id);
    return '<tr><td>'+esc(l.date)+'</td><td>'+esc(l.transaction_id)+'</td><td>'+esc(l.description)+'</td><td class="numeric-cell">'+esc(money(l.amount_minor))+'</td><td>'+action+'</td></tr>';
   })):'<p>No bank transactions in this period.</p>')+'</section>'+
   '<section class="card" id="bankPostingChoices">'+heading(bankLine?'Matching ledger postings':'Ledger postings',bankLine?button('Show all postings','data-bank-clear',''):'')+
   (bankLine?'<p>Choose the posting for '+esc(bankLine.transaction_id)+' · '+esc(bankLine.date)+' · '+esc(money(bankLine.amount_minor))+'. Equal amounts can belong to different transactions.</p>':
    '<p>Earlier uncleared postings carry forward from the first imported period. A transaction can also be matched to an earlier opening-history posting.</p>')+
   (s.book_lines.length?table(['Date','Entry · line','Description','Signed amount','Match'],s.book_lines.map(l=>'<tr><td>'+esc(l.entry_date)+'</td><td>'+esc(l.entry_number)+' · '+esc(l.line_no)+'</td><td>'+esc(l.description||l.memo)+'</td><td class="numeric-cell">'+esc(money(l.amount_minor))+'</td><td>'+(bankLine&&!withdrawn?button('Review match','data-bank-match',l.id):l.cleared_on?'Cleared '+esc(l.cleared_on):'Unmatched')+'</td></tr>')):'<p>No matching ledger postings.</p>')+
   '<div class="actions">'+(page?button('Previous postings','data-bank-page',page-1):'')+(s.book_count>(page+1)*100?button('Next postings','data-bank-page',page+1):'')+'</div></section>'+
   '<section class="card"><h2>Match history</h2>'+(s.history.length?table(['Recorded at','Action','Transaction ID','Journal','Recorded by','Reason'],s.history.map(h=>cells([h.at,h.reversal?'Undid match':'Matched',h.transaction_id,h.entry_number+' · '+h.line_no,h.signer,h.reason]))):'<p>No matching actions recorded.</p>')+
   (!withdrawn?button('Withdraw statement','data-bank-void',''):'')+'</section>';
  root.querySelector('[data-bank-register]').onclick=()=>run(()=>load());
  const bind=(key,action)=>root.querySelectorAll('[data-bank-'+key+']').forEach(el=>el.onclick=()=>run(()=>action(el.getAttribute('data-bank-'+key)),{origin:el}));
  bind('focus',async line=>{await load(s.id,0,line);if(active())root.querySelector('#bankPostingChoices')?.scrollIntoView({block:'start'});});
  bind('page',n=>load(s.id,Number(n),focus));bind('clear',()=>load(s.id));
  bind('match',line=>openAction(s,bankLine,s.book_lines.find(row=>row.id===line),'match'));
  bind('unmatch',line=>openAction(s,s.bank_lines.find(row=>row.id===line),null,'unmatch'));bind('void',()=>openAction(s,null,null,'withdraw'));
 };
 const openAction=(s,line,book,kind)=>{
  if(!active()||!booksPostingConfirmLeave(active))return;
  const matching=kind==='match',withdraw=kind==='withdraw',action=withdraw?'Withdraw statement':matching?'Match posting':'Undo match';
  const requestId=crypto.randomUUID();
  const explanation=withdraw?'Withdraw '+s.reference+' so a corrected statement can be imported. The original import and audit history remain available.':
   line.transaction_id+' · '+line.date+' · '+money(line.amount_minor)+' with '+(book?.entry_number||line.entry_number)+' · line '+(book?.line_no||line.line_no)+
   (book?' · '+book.entry_date+' · '+(book.description||book.memo):'');
  root.innerHTML=booksAutomationForm(action,'<p>'+esc(explanation)+'</p>'+(!matching?'<label><span>Reason · required</span><input name="reason" required minlength="5" maxlength="300"></label>':''),action);
  const form=root.querySelector('form'),back=()=>load(s.id);booksAutomationBack(active,back);
  booksAutomationBind(form,{current:active,label:action.toLowerCase(),rpc:withdraw?'void_bank_statement':'set_bank_reconciliation_match',
   read:()=>withdraw?{p_statement_id:s.id,p_reason:form.elements.reason.value.trim()}:
    {p_id:requestId,p_statement_line_id:line.id,p_journal_line_id:book?.id||line.journal_line_id,p_reverses_id:matching?null:line.match_id,p_reason:matching?'':form.elements.reason.value.trim()},
   verify:value=>{if(value!==(withdraw?s.id:requestId))throw Error('The saved reconciliation action could not be verified.');return value;},
   confirmation:()=>withdraw?'Statement withdrawn.':matching?'Ledger posting matched.':'Match undone.',open:back});
 };
 const openImport=accounts=>{
  if(!active()||!booksPostingConfirmLeave(active))return;
  if(!accounts.length){root.innerHTML='<section class="card"><h2>Import bank statement</h2><p>Add an active cash, bank or mobile money account (1100–1299) in the chart of accounts.</p>'+button('Statements','data-bank-register','')+'</section>';root.querySelector('button').onclick=()=>run(()=>load());return;}
  const id=crypto.randomUUID(),today=booksToday();
  root.innerHTML=booksAutomationForm('Import bank statement',
   '<p>Use a TZS CSV of up to 1,000 transactions. Keep the bank’s unique transaction ID as text, including any leading zeros.</p>'+
   '<p>Supported headings: Transaction ID, Date, Amount, Description and optional Currency. For separate columns, Money in (Credit) increases the bank balance and Money out (Debit) decreases it. You can map other column names below. Use YYYY-MM-DD dates.</p>'+
   '<div class="grid"><label><span>Ledger account · required</span><select name="account" required><option value="">Choose account</option>'+accounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(booksAccountLabel(a))+'</option>').join('')+'</select></label>'+
   '<label><span>Bank statement reference · required</span><input name="reference" required maxlength="120"></label>'+
   booksDateField('from','Statement start',booksMonthStart(today))+booksDateField('to','Statement end',today)+
   '<label><span>Opening balance (TZS) · required</span><input name="opening" inputmode="text" required></label><label><span>Closing balance (TZS) · required</span><input name="closing" inputmode="text" required></label>'+
   '<label><span>Statement CSV · required</span><input name="file" type="file" accept=".csv,text/csv" required></label></div>'+
   '<div id="bankFileMapping"></div><button type="button" id="bankReview">Review transactions</button><div id="bankPreview" aria-live="polite"></div>','Confirm statement import');
  const form=root.querySelector('form'),mapArea=form.querySelector('#bankFileMapping'),preview=form.querySelector('#bankPreview'),submit=form.querySelector('[type="submit"]');
  let file=null,version=0,reviewed=null;
  const connected=()=>active()&&form.isConnected;
  const invalidate=()=>{reviewed=null;submit.disabled=true;preview.replaceChildren();};invalidate();
  booksAutomationBack(connected,()=>load());
  const read=()=>{
   if(!file)throw Error('Choose the statement CSV first.');
   const mapping=Object.fromEntries(bankStatementFields.map(([key])=>{const value=form.elements['column_'+key].value;return [key,value===''?null:Number(value)];}));
   const e=form.elements,rows=bankStatementReview(file,mapping,e.from.value,e.to.value,e.opening.value,e.closing.value);
   return {p_id:id,p_account_id:e.account.value,p_reference:e.reference.value.trim(),p_from:e.from.value,p_to:e.to.value,
    p_opening_minor:bankReconciliationMinor(e.opening.value),p_closing_minor:bankReconciliationMinor(e.closing.value),p_rows:rows};
  };
  const posting=booksAutomationBind(form,{current:connected,label:'bank statement import',rpc:'import_bank_statement',
   read:()=>{const request=read();if(!reviewed||JSON.stringify(request)!==reviewed)throw Error('Review the current transactions and balances before confirming.');return request;},
   verify:(value,args)=>{
    booksExactRecord(value,{account_id:args.p_account_id,reference:args.p_reference,date_from:args.p_from,date_to:args.p_to,
     opening_minor:args.p_opening_minor,closing_minor:args.p_closing_minor,row_count:args.p_rows.length},['id']);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id))throw Error('The saved statement identity could not be verified.');
    return value;
   },confirmation:s=>'Statement '+s.reference+' saved with '+s.row_count+' transactions.',open:s=>load(s.id)});
  form.addEventListener('input',()=>{if(!posting.locked())invalidate();});
  form.elements.file.onchange=async()=>{
   if(posting.locked())return;const currentFile=++version;file=null;invalidate();mapArea.replaceChildren();
   try{
    const upload=form.elements.file.files[0];if(!upload||!/\.csv$/i.test(upload.name))throw Error('Choose a CSV file.');
    const parsed=bankStatementFile(await financialImportRead(upload));
    if(!connected()||currentFile!==version)return;file=parsed;
    mapArea.innerHTML='<h3>Match file columns</h3><div class="grid">'+bankStatementFields.map(([key,label,aliases])=>{
     const selected=file.headers.findIndex(h=>aliases.includes(h.toLowerCase()));
     return '<label><span>'+esc(label)+'</span><select name="column_'+key+'"><option value="">Unused</option>'+file.headers.map((header,i)=>'<option value="'+i+'"'+(i===selected?' selected':'')+'>'+esc(header||'Column '+(i+1))+'</option>').join('')+'</select></label>';
    }).join('')+'</div>';preview.textContent='Check the column mapping, then review the statement.';
   }catch(error){if(connected()&&currentFile===version)preview.textContent=error.message;}
  };
  form.querySelector('#bankReview').onclick=()=>{
   if(posting.locked()||!connected())return;invalidate();if(!form.reportValidity())return;
   try{
    const request=read();
    if(!request.p_reference)throw Error('Enter a bank statement reference.');
    reviewed=JSON.stringify(request);submit.disabled=false;
    preview.innerHTML='<h3>Review '+esc(request.p_reference)+'</h3><p>'+esc(accounts.find(a=>a.id===request.p_account_id)?.name)+' · '+esc(request.p_from)+' to '+esc(request.p_to)+' · '+request.p_rows.length+
     ' transactions. Opening '+esc(money(request.p_opening_minor))+' · closing '+esc(money(request.p_closing_minor))+'.</p>'+
     (request.p_rows.length?table(['Date','Bank transaction ID','Description','Signed amount'],request.p_rows.map(row=>cells([row.value_date,row.transaction_id,row.description,money(row.amount_minor)]))):'<p>The statement contains no transactions.</p>');
   }catch(error){preview.textContent=error.message;}
  };
 };
 await load();
}
