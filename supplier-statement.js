'use strict';

function supplierStatement(data,supplierId,from,to){
 if(typeof from!=='string'||typeof to!=='string'||financialImportDate(from)!==from||financialImportDate(to)!==to||from>to){
  throw Error('Choose a valid statement period with the start on or before the end.');
 }
 if(data?.as_of!==to)throw Error('Reload supplier accounts through the statement end date.');
 const supplier=data.suppliers.find(row=>row.id===supplierId);
 if(!supplier)throw Error('Choose a supplier for the statement.');

 let opening=0n,totalDebit=0n,totalCredit=0n;
 const entries=[];
 function addEntry(row,kind,entryDate,signedAmount,number,isReversal){
  if(entryDate>to)return;
  if(entryDate<from){opening+=signedAmount;return;}
  entries.push({entry_date:entryDate,kind,source_id:row.id,document_number:number,reference:row.reference,
   is_reversal:isReversal,amount:signedAmount,recorded_at:isReversal?row.voided_at:row.created_at});
 }
 // Applications and releases move money between a bill and an advance without changing the supplier balance.
 for(const [kind,documents,amountKey,sign] of [
  ['bill',data.bills,'total_minor',1n],['payment',data.payments,'amount_minor',-1n],
  ['credit',data.credits,'total_minor',-1n],['refund',data.refunds,'amount_minor',1n]
 ]){
  for(const row of booksExactRows(documents,[amountKey])){
   if(row.supplier_id!==supplierId)continue;
   if(row.currency!=null&&row.currency!=='TZS')throw Error('This supplier statement supports TZS postings only.');
   const imported=!!row.opening_import_id;
   // Corrections replace the opening schedule at its original cutover, without posting a journal.
   if(imported&&row.voided_on&&row.voided_on<=to)continue;
   const entryDate=financialImportDate(imported?row.opening_cutover_date:row[kind+'_date']);
   const amount=sign*BigInt(row[amountKey]),number=row[kind+'_number'];
   const entryKind=imported?(kind==='bill'?'opening_bill':'opening_advance'):kind;
   addEntry(row,entryKind,entryDate,amount,number,false);
   if(row.voided_on)addEntry(row,entryKind,financialImportDate(row.voided_on),-amount,number,true);
  }
 }
 entries.sort((a,b)=>a.entry_date.localeCompare(b.entry_date)
  ||(a.recorded_at||'').localeCompare(b.recorded_at||'')
  ||a.document_number.localeCompare(b.document_number)||Number(a.is_reversal)-Number(b.is_reversal));

 let balance=opening;
 const rows=entries.map(({amount,recorded_at,...entry})=>{
  const debit=amount<0n?-amount:0n,credit=amount>0n?amount:0n;
  totalDebit+=debit;totalCredit+=credit;balance+=amount;
  return {...entry,debit_minor:String(debit),credit_minor:String(credit),balance_minor:String(balance)};
 });
 const ageing=booksExactRows(data.ageing,['balance_minor']).find(row=>row.supplier_id===supplierId);
 const [summary]=booksExactRows([data.summary],['balance_minor']);
 // Only a supplier-filtered page has a null control-account difference.
 if(balance!==BigInt(ageing?.balance_minor??'0')||(summary.difference_minor===null&&balance!==BigInt(summary.balance_minor))){
  throw Error('The statement closing balance differs from the supplier account. Reload and review the postings.');
 }
 return {supplier_id:supplierId,supplier:supplier.name,currency:'TZS',from_date:from,to_date:to,
  opening_balance_minor:String(opening),total_debit_minor:String(totalDebit),total_credit_minor:String(totalCredit),
  closing_balance_minor:String(balance),rows};
}
