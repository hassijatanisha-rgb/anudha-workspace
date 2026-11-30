'use strict';

const booksCashFlowActivities=[
 ['operating','Operating activities'],['investing','Investing activities'],['financing','Financing activities'],
 ['unclassified','Unclassified cash movements'],['opening_adjustment','Opening balance imports and reversals']
];

function booksCashFlowStatement(snapshot,from,to){
 const invalid=()=>Error('The cash flow statement could not be reconciled. Reload before using these figures.');
 if(snapshot?.from_date!==from||snapshot.to_date!==to||snapshot.currency!=='TZS'||!snapshot.activities||Object.keys(snapshot.activities).length!==booksCashFlowActivities.length)throw invalid();
 const exact=(value,signed=false)=>{
  if(typeof value!=='string'||!(signed?/^-?(0|[1-9]\d*)$/:/^(0|[1-9]\d*)$/).test(value))throw invalid();
  return BigInt(value);
 };
 const opening=exact(snapshot.opening_minor,true),closing=exact(snapshot.closing_minor,true);
 const activities=booksCashFlowActivities.map(([key,label])=>{
  const item=snapshot.activities[key],inflow=exact(item?.inflow_minor),outflow=exact(item?.outflow_minor),count=exact(item?.entry_count);
  if(count===0n&&(inflow!==0n||outflow!==0n))throw invalid();
  return {key,label,inflow,outflow,count,net:inflow-outflow};
 });
 const adjustments=activities.pop(),net=activities.reduce((sum,row)=>sum+row.net,0n);
 const reviewCount=activities.find(row=>row.key==='unclassified').count,review=snapshot.review_entries;
 if(opening+net+adjustments.net!==closing||!Array.isArray(review)||BigInt(review.length)!==(reviewCount>10n?10n:reviewCount)
  ||review.some(number=>typeof number!=='string'||!number.trim())||new Set(review).size!==review.length)throw invalid();
 const balances=[{label:'Opening cash balance',net:opening},{label:'Net cash movement',net},
  {label:adjustments.label,net:adjustments.net},{label:'Closing cash balance',net:closing}];
 return {from,to,activities,balances,reviewCount,review};
}

function booksCashFlowContent(statement){
 const {from,to,activities,balances,reviewCount,review}=statement;
 const scope='Cash includes the standard cash, bank, mobile money and petty cash accounts and additional cash assets in the 1100–1299 range.';
 const reviewText=reviewCount?`Review ${reviewCount} unclassified journal ${reviewCount===1n?'entry':'entries'}. ${reviewCount>10n?'Latest 10':'Journal references'} · ${review.join(', ')}.`:'';
 const html=`<h2>Cash flow statement</h2><p>${esc(from)} to ${esc(to)} · TZS</p>
  <p class="muted">${scope} Transfers within these accounts cancel out.</p>
  ${activities.every(row=>row.count===0n)?'<p>No cash activity for this period. Any opening imports appear in the reconciliation.</p>':''}
  ${reviewText?`<p class="warning">${esc(reviewText)}</p>`:''}
  <div class="table-wrap" tabindex="0" role="region" aria-label="Cash flow by activity"><table aria-label="Cash flow by activity"><thead><tr>
  <th scope="col">Activity</th><th scope="col" class="numeric-cell">Cash in</th><th scope="col" class="numeric-cell">Cash out</th><th scope="col" class="numeric-cell">Net change</th></tr></thead><tbody>
  ${activities.map(row=>`<tr><th scope="row">${esc(row.label)}</th>${[row.inflow,row.outflow,row.net].map(value=>`<td class="numeric-cell">${esc(booksMoney(value))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <h3>Cash reconciliation</h3><div class="table-wrap" role="region" aria-label="Cash reconciliation" tabindex="0"><table aria-label="Cash reconciliation"><thead><tr><th scope="col">Balance or movement</th><th scope="col" class="numeric-cell">Amount</th></tr></thead>
  <tbody>${balances.map(row=>`<tr class="books-total"><th scope="row">${esc(row.label)}</th><td class="numeric-cell">${esc(booksMoney(row.net))}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted">The standard chart maps trade, payroll and trading expenses to operating activities, equipment and vehicles to investing, and loans, capital and drawings to financing. Unmapped accounts and entries with ambiguous offsets appear under unclassified movements at their net cash amount.</p>`;
 const columns=[['from','From'],['to','To'],['label','Activity or balance'],['inflow','Cash in (TZS)','decimal'],
  ['outflow','Cash out (TZS)','decimal'],['net','Net change or balance (TZS)','decimal']];
 const rows=[...activities,...balances].map(row=>({from,to,label:row.label,inflow:row.inflow===undefined?'':booksDecimal(row.inflow),
  outflow:row.outflow===undefined?'':booksDecimal(row.outflow),net:booksDecimal(row.net)}));
 if(reviewText)rows.push({from,to,label:reviewText});
 return {html,columns,rows};
}

function booksCashFlowReport(request,current){
 const body=$('#booksBody');
 body.innerHTML=`<section class="card"><form id="booksReportForm" class="grid books-comparison-form">
  <label class="wide"><span>Report</span><select name="kind">${booksReportKinds.map(([key,label])=>`<option value="${esc(key)}"${key===request.kind?' selected':''}>${esc(label)}</option>`).join('')}</select></label>
  <label><span>From</span><input type="date" name="from" required value="${esc(request.from)}"></label>
  <label><span>To</span><input type="date" name="to" required value="${esc(request.to)}"></label>
  <div class="actions wide"><button type="submit">Show report</button><button type="button" id="booksReportCsv" disabled>Download CSV</button>
  <button type="button" id="booksReportPrint" disabled>Print / PDF</button></div></form><p id="booksCashFlowStatus" role="status"></p></section>
  <section id="booksCashFlowResult" data-statement-result class="card books-report" hidden></section>`;
 const form=$('#booksReportForm'),fields=form.elements,status=$('#booksCashFlowStatus'),result=$('#booksCashFlowResult');
 const csv=$('#booksReportCsv'),print=$('#booksReportPrint'),active=()=>current()&&form.isConnected;
 let sequence=0;
 function clear(text){
  sequence++;
  result.hidden=true;
  result.replaceChildren();
  csv.disabled=print.disabled=true;
  csv.onclick=print.onclick=null;
  status.textContent=text;
 }
 async function load(){
  if(!active())return;
  clear('Loading the cash flow statement…');
  const attempt=sequence,from=fields.from.value,to=fields.to.value;
  try{
   if(!from||!to||from>to)throw Error('Choose a valid date range with the start on or before the end.');
   booksReport={...request,from,to};
   const snapshot=await booksRpc('acc_cash_flow_report',{p_from:from,p_to:to});
   if(!active()||attempt!==sequence)return;
   const report=booksCashFlowContent(booksCashFlowStatement(snapshot,from,to));
   result.innerHTML=report.html;result.hidden=false;
   csv.disabled=print.disabled=false;
   status.textContent='Cash balances reconciled.';
   csv.onclick=()=>{if(active()&&attempt===sequence)booksDownload(`cash-flow-${from}-to-${to}.csv`,booksCsv(report.columns,report.rows));};
   print.onclick=()=>{if(active()&&attempt===sequence)booksPrint(result);};
  }catch(error){
   if(active()&&attempt===sequence)status.textContent=`Cash flow statement unavailable. ${error.message} Choose Show report to retry.`;
  }
 }
 form.oninput=event=>{if(active()&&['from','to'].includes(event.target.name))clear('Choose Show report to load these dates.');};
 form.onsubmit=event=>{event.preventDefault();return load();};
 fields.kind.onchange=()=>run(()=>{
  if(!active())return;
  clear('');
  booksReport={...booksReport,kind:fields.kind.value};
  booksLedgerPage=0;
  return booksWorkspace();
 });
 void load();
}
