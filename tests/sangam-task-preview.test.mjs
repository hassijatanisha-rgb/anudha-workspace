import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('To do reads preview notes from the correct task source even when identifiers match',async()=>{
 const calls=[];
 const note='<sample> original notes';
 const client={from(table){
  const response={team_tasks:{details:'Native task'},team_task_events:[{note:'Latest note'}],service_history_records:{native_fields:{'Comments / History':note}}};
  const read={data:response[table],select(value){calls.push([table,'select',value]);return this;},
   eq(key,value){calls.push([table,key,value]);return this;},order(){return this;},limit(){return this;},single(){return this;}};
  return read;
 }};
 const ctx=vm.createContext({client});
 for(const file of ['task-preview.js','service-history-register.js']){
  vm.runInContext(readFileSync(new URL('../'+file,import.meta.url),'utf8'),ctx);
 }
 const opts=vm.runInContext('bindTaskPreview=(_,options)=>options;installTeamTaskPreviews({},()=>true)',ctx);
 const sourceId='12345678-1234-4234-8234-123456789012';
 const card={dataset:{teamTaskOrigin:'sangam',teamTask:'sangam:'+sourceId},querySelector:()=>({dataset:{teamTaskOpen:sourceId}})};
 assert.equal(opts.rowFor({closest:()=>card}),card);
 assert.deepEqual(Array.from((await opts.load(card))[0]),['Comments',note]);
 assert.deepEqual(calls.splice(0),[['service_history_records','select','native_fields'],['service_history_records','source_module','task'],['service_history_records','source_id',sourceId]]);
 const native=await opts.load({dataset:{teamTask:sourceId}});
 assert.deepEqual(Array.from(native[0]),['Latest progress','Latest note']);
 assert.ok(calls.some(([table,key,value])=>table==='team_tasks'&&key==='id'&&value===sourceId));
 assert.ok(calls.some(([table,key,value])=>table==='team_task_events'&&key==='task_id'&&value===sourceId));
 assert.ok(calls.every(([table])=>table!=='service_history_records'));
});
