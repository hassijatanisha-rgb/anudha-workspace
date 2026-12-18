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
 get('#practiceNext').onclick();get('#practiceNext').onclick();
 assert.match(get('#content').textContent,/Not valid for tax/);
 for(let i=0;i<3;i++)get('#practiceNext').onclick();
 await f.settle();assert.match(get('#content').textContent,/3 available/);
 add(4);assert.match(get('#practiceError').textContent,/Only 3/);
 assert.ok(f.calls.slice(start).every(c=>c.name==='catalog_page'));
});
