'use strict';

function booksPreviousProfitPeriod(from,to){
 const day=value=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return NaN;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?date.getTime():NaN;
 };
 const start=day(from),end=day(to);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)throw Error('Choose valid dates with the start on or before the end.');
 const length=(end-start)/86400000+1;
 const previousFrom=booksAddDays(from,-length);
 if(previousFrom<'0001-01-01')throw Error('Choose a later or shorter period so the previous period has a valid start date.');
 return {from:previousFrom,to:booksAddDays(from,-1)};
}

function booksCompareProfitRows(selected,previous){
 const accounts=new Map();
 for(const [period,rows] of [['selected',selected],['previous',previous]]){
  for(const row of rows){
   const {account_id:id,account_type:type,code,name}=row;
   if(!['income','expense'].includes(type)||![id,code,name].every(value=>typeof value==='string'&&value.trim()))throw Error('An account is missing from the report details. Refresh the comparison.');
   const account=accounts.get(id)||{type,code,name};
   if(Object.hasOwn(account,period)||account.type!==type||account.code!==code||account.name!==name)throw Error('The account details are inconsistent. Refresh the comparison.');
   account[period]=BigInt(row.amount_minor);
   accounts.set(id,account);
  }
 }
 const output=[],net={selected:0n,previous:0n};
 for(const [type,section] of [['income','Income'],['expense','Expenses']]){
  const group=[...accounts.values()].filter(account=>account.type===type).sort((a,b)=>a.code.localeCompare(b.code));
  const total={section,code:'',name:'Total '+section.toLowerCase(),selected:0n,previous:0n};
  for(const account of group){
   const {code,name,selected=0n,previous=0n}=account;
   output.push({section,code,name,selected,previous});
   total.selected+=selected;
   total.previous+=previous;
  }
  output.push(total);
  const sign=type==='income'?1n:-1n;
  net.selected+=sign*total.selected;
  net.previous+=sign*total.previous;
 }
 output.push({section:'Result',code:'',name:'Net profit / (loss)',...net});
 return output.map(row=>({...row,variance:row.selected-row.previous}));
}

function booksProfitComparisonReport(range,prior,selected,previous){
 const rows=booksCompareProfitRows(selected,previous);
 const columns=[['section','Section'],['code','Code'],['name','Account'],
  ['selected',`Current · ${range.from} to ${range.to}`,'decimal'],
  ['previous',`Previous · ${prior.from} to ${prior.to}`,'decimal'],['variance','Variance','decimal']];
 const emptyPeriod=!selected.length&&!previous.length?'both periods':!selected.length?'the current period':!previous.length?'the previous period':'';
 const html=`<h2>Comparative profit and loss</h2><p class="muted">Amounts in TZS. Variance equals the current amount minus the previous amount.</p>
  ${emptyPeriod?`<p>Income and expense accounts net to zero in ${emptyPeriod}.</p>`:''}
  <div class="table-wrap" role="region" aria-label="Profit and loss comparison" tabindex="0"><table aria-label="Comparative profit and loss"><thead><tr>
  ${columns.map(([,label],i)=>`<th scope="col"${i>=3?' class="numeric-cell"':''}>${esc(label)}</th>`).join('')}
  </tr></thead><tbody>${rows.map(row=>`<tr${row.code?'':' class="books-total"'}><td>${esc(row.section)}</td><td>${esc(row.code)}</td><th scope="row">${esc(row.name)}</th>
  <td class="numeric-cell">${esc(booksMoney(row.selected))}</td><td class="numeric-cell">${esc(booksMoney(row.previous))}</td><td class="numeric-cell">${row.variance>0n?'+':''}${esc(booksMoney(row.variance))}</td></tr>`).join('')}</tbody></table></div>`;
 const csvColumns=columns.map(([key,label,format])=>format==='decimal'?[key,label+' (TZS)',format]:[key,label]);
 const csvRows=rows.map(row=>({...row,selected:booksDecimal(row.selected),previous:booksDecimal(row.previous),variance:booksDecimal(row.variance)}));
 return {csvColumns,csvRows,html};
}

function booksComparativeProfitLoss(request,current){
 const body=$('#booksBody');
 body.innerHTML=`<section class="card"><form id="booksReportForm" class="grid books-comparison-form">
  <label class="wide"><span>Report</span><select name="kind">${booksReportKinds.map(([kind,label])=>`<option value="${esc(kind)}"${kind===request.kind?' selected':''}>${esc(label)}</option>`).join('')}</select></label>
  <label><span>From</span><input name="from" type="date" required value="${esc(request.from)}"></label>
  <label><span>To</span><input name="to" type="date" required value="${esc(request.to)}"></label>
  <div class="actions wide"><button type="submit">Show report</button><button type="button" id="booksReportCsv" disabled>Download CSV</button>
  <button type="button" id="booksReportPrint" disabled>Print / PDF</button></div></form><p id="booksComparisonStatus" role="status"></p></section>
  <section id="booksComparisonResult" class="card books-report" hidden></section>`;
 const form=$('#booksReportForm'),fields=form.elements,status=$('#booksComparisonStatus'),result=$('#booksComparisonResult');
 const csv=$('#booksReportCsv'),print=$('#booksReportPrint'),active=()=>current()&&form.isConnected;
 let sequence=0;
 function clear(message){
  sequence++;
  result.hidden=true;
  result.replaceChildren();
  csv.disabled=print.disabled=true;
  csv.onclick=print.onclick=null;
  status.textContent=message;
 }
 async function compare(){
  if(!active())return;
  clear('Loading both periods…');
  const attempt=sequence,range={from:fields.from.value,to:fields.to.value};
  try{
   const prior=booksPreviousProfitPeriod(range.from,range.to);
   booksReport={...request,...range};
   const snapshot=period=>booksReportSnapshot('pl',{p_from:period.from,p_to:period.to});
   const [selected,previous]=await Promise.all([snapshot(range),snapshot(prior)]);
   if(!active()||sequence!==attempt)return;
   const report=booksProfitComparisonReport(range,prior,selected,previous);
   result.innerHTML=report.html;
   result.hidden=false;
   status.textContent='Comparison ready.';
   csv.disabled=print.disabled=false;
   csv.onclick=()=>{if(active()&&sequence===attempt)booksDownload(`comparative-profit-and-loss-${range.from}-to-${range.to}.csv`,booksCsv(report.csvColumns,report.csvRows));};
   print.onclick=()=>{if(active()&&sequence===attempt)booksPrint(result);};
  }catch(error){
   if(active()&&sequence===attempt)status.textContent=`Comparison unavailable. ${error.message} Choose Show report to retry.`;
  }
 }
 form.oninput=event=>{
  if(active()&&['from','to'].includes(event.target.name))clear('Choose Show report to compare the selected dates.');
 };
 form.onsubmit=event=>{event.preventDefault();return compare();};
 fields.kind.onchange=()=>run(()=>{
  if(!active())return;
  clear('');
  booksReport={...booksReport,kind:fields.kind.value};
  booksLedgerPage=0;
  return booksWorkspace();
 });
 void compare();
}
