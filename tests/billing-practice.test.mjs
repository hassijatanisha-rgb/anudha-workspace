import test from 'node:test';
import assert from 'node:assert/strict';
import {mainPageFixture} from './helpers/main-page-budget-fixture.mjs';
test('HOD practice runs through delivery with only catalogue reads after sign-in',async()=>{
 const f=mainPageFixture({role:'head',rpcs:{catalog_page:()=>({rows:[{id:'one',name:'Pump <example>'}],total:1,page:0,pages:1,metrics:{},category_counts:{},colour_counts:{}})}});
 f.ctx.URLSearchParams=URLSearchParams;f.ctx.location.search='?practice=billing';
 await f.open({});
 const get=s=>f.document.querySelector(s);
 assert.match(get('#content').textContent,/10 available/);
 const start=f.calls.length;
 function add(qty){get('#practiceLine').onsubmit({preventDefault(){},target:{elements:{practiceProduct:{value:'0'},qty:{value:String(qty)},price:{value:'1000'},rate:{value:'18'}}}});}
 add(7);await f.settle();
 get('#practiceNext').onclick();get('#practiceBack').onclick();await f.settle();
 assert.match(get('#content').textContent,/10 available/);
 get('#practiceNext').onclick();assert.match(get('#content').textContent,/TEST-SRV-.*TEST-PF-/);
 get('#practiceNext').onclick();get('#practiceNext').onclick();
 assert.match(get('#content').textContent,/Not valid for tax/);
 for(let i=0;i<3;i++)get('#practiceNext').onclick();
 await f.settle();assert.match(get('#content').textContent,/3 available/);
 add(4);assert.match(get('#practiceError').textContent,/Only 3/);
 assert.ok(f.calls.slice(start).every(c=>c.name==='catalog_page'));
});
test('a recipient can resume a training order and pass the same items to packing',async()=>{
 const f=mainPageFixture({role:'head'}),d=f.document;
 f.ctx.actor=f.actor;f.evaluate("me=actor;view='personal';personalSection='task'");
 const dialog=d.createElement('dialog');dialog.setAttribute('id','billingExercise');d.body.append(dialog);
 dialog.close=()=>{};d.querySelector('#content').innerHTML='<div id="manualTasks"></div>';
 const order={number:'1234abcd',issue:'Repair',customer:'Practice clinic',step:1,lines:[{id:'p',name:'Pump',quantity:3,price:100000,rate:18}]};
 const task={details:'Billing exercise v1\n'+JSON.stringify(order)};
 f.ctx.billingPractice(dialog,f.evaluate('sessionLoadEpoch'),task);
 assert.match(dialog.textContent,/3,540/);
 d.querySelector('#practiceNext').onclick();
 d.querySelector('#practiceNext').onclick();
 let sent;f.ctx.openTeamTaskEditor=(_,payload)=>{sent=payload;};
 d.querySelector('#practiceAssign').onclick();
 assert.match(sent.title,/TRAINING.*Packing.*1234abcd/);
 assert.deepEqual(JSON.parse(sent.details.split('\n')[1]),{...order,step:3});
 assert.equal(f.calls.length,0);
});
