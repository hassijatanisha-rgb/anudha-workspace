import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {dom} from './helpers/dom-identity.mjs';

const from='2023-07-01',to='2024-06-30';
const data={period_start:from,period_end:to,settings_version:1,retained_id:'eq',retained_code:'3100',retained_name:'Earnings <unsafe>',profit_minor:'950',journal_count:'2',lines:[
 {account_id:'sales',account_type:'income',code:'4000',name:'Income <unsafe>',debit_minor:'1000',credit_minor:'0'},
 {account_id:'rent',account_type:'expense',code:'6100',name:'Rent',debit_minor:'0',credit_minor:'50'}]};
async function fixture(role='owner'){
 const document=dom(),$=selector=>document.querySelector(selector);
 document.body.innerHTML='<div id="booksBody"></div>';
 const calls=[];let action;
 const ctx=vm.createContext({me:{role,user_id:'actor'},document,$,crypto:{randomUUID:()=>'request'},booksSelectAll:async()=>[],
  booksMoney:value=>String(value),esc:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  booksDateField:(name,label,value)=>`<label>${label}<input name="${name}" value="${value}"></label>`,
  booksRpc:(name,args)=>new Promise((resolve,reject)=>calls.push({name,args,resolve,reject})),
  booksAutomationBind:(form,options)=>{action=options;form.onsubmit=()=>{};return {locked:()=>false};},
  booksExactRecord:(object,expected)=>{for(const [key,value] of Object.entries(expected))assert.equal(object[key],value);return object;}});
 vm.runInContext(readFileSync(new URL('../period-closing.js',import.meta.url),'utf8'),ctx);
 await ctx.periodClosingWorkspace('actor',()=>true);
 const dates=$('#booksCloseDates');
 dates.reportValidity=()=>true;
 dates.elements.from.value=from;dates.elements.to.value=to;
 return {ctx,document,$,calls,dates,action:()=>action,preview:()=>dates.onsubmit({preventDefault(){}})};
}
test('preview journals reconcile exact values and escape account names',async()=>{
 const f=await fixture();
 assert.equal(f.ctx.booksClosePreview(data,from,to).profit_minor,'950');
 assert.match(f.ctx.booksCloseLines(data),/Income &lt;unsafe&gt;/);
 assert.throws(()=>f.ctx.booksClosePreview({...data,profit_minor:'951'},from,to),/balance/);
 assert.throws(()=>f.ctx.booksClosePreview({...data,lines:[data.lines[0],data.lines[0]]},from,to),/incomplete/);
});
test('posting requires the reviewed dates, confirmation and an owner, and verifies the receipt',async()=>{
 const f=await fixture(),show=f.preview();f.calls[0].resolve(data);await show;
 assert.equal(f.calls[0].name,'preview_period_close');
 const form=f.$('[data-close-form]'),action=f.action();
 assert.throws(()=>action.read(),/approve/);
 form.elements.confirm.checked=true;form.elements.reason.value='Reviewed books';
 const args=action.read();assert.deepEqual(JSON.parse(JSON.stringify(args)),{p_id:'request',p_from:from,p_to:to,p_expected:data,p_reason:'Reviewed books'});
 const saved={id:'request',period_start:from,period_end:to,reason:'Reviewed books',created_by:'actor',created_at:'2025-01-05',journal_entry_id:'request',preview:data};
 assert.equal(action.verify(saved,args),saved);
 assert.throws(()=>action.verify({...saved,journal_entry_id:null},args),/verified/);
 const member=await fixture('head'),read=member.preview();member.calls[0].resolve(data);await read;assert.equal(member.$('[data-close-form]'),null);
});
test('a discarded or failed preview cannot expose a posting action',async()=>{
 const f=await fixture(),first=f.preview();f.dates.oninput();f.calls[0].resolve(data);await first;
 assert.equal(f.$('[data-close-form]'),null);
 const failed=f.preview();f.calls[1].reject(Error('Accounting access required'));await failed;
 assert.equal(f.$('[data-close-form]'),null);assert.match(f.$('[data-close-status]').textContent,/Accounting access/);
});
