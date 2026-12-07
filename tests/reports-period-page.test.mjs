import {workspacePageHeader} from './helpers/page-header.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8'),plain=value=>JSON.parse(JSON.stringify(value));
const keys={tasks:['given','onTime','late','open','lateNow'],proformas:['made','accepted'],leads:['recorded','won','lost','open'],purchasing:['requests','waiting','ordered','arrived','cancelled'],service:['installations','services','completed','open','late'],travel:['trips','days','places'],movements:['count','pieces_in','pieces_out','net'],deliveries:['days']};
function row(kind,n){const actor='person-'+n;
 return {tasks:{actor,given:4,onTime:1,late:1,open:1,lateNow:1},proformas:{actor,currency:n%2?'USD':'TZS',made:2,quoted:150000,accepted:1,acceptedValue:100000,rate:50},leads:{source:'source-'+n,recorded:4,won:1,lost:1,open:2,rate:50},purchasing:{supplier_id:'s'+n,supplier:'Fictional <supplier '+n+'>',requests:4,waiting:1,ordered:1,arrived:1,cancelled:1,arrivalMs:86400000,avgMs:86400000},service:{actor,installations:1,services:2,completed:1,open:1,late:1,doneMs:86400000,avgMs:86400000},travel:{actor,trips:1,ms:99360000,days:1.1,places:2},movements:{product_id:'p'+n,location_id:'l',movement_type:'consumer_issue',product:'Reviewed <product '+n+'>',location:'Godown',count:2,pieces_in:0,pieces_out:5,net:-5},deliveries:{id:'d'+n,delivery:'DN-'+n,proforma:'PF-'+n,client:'Fictional <customer>',delivered_at:'2026-10-20T12:00:00Z',ms:99360000,days:1.1}}[kind];
}
function snapshot(kind,page=0,total=105){return {kind,total,page,pages:Math.max(1,Math.ceil(total/50)),totals:Object.fromEntries(keys[kind].map(key=>[key,key==='net'?-999:999])),rows:Array.from({length:Math.min(50,Math.max(0,total-page*50))},(_,n)=>row(kind,page*50+n))};}
function fixture(kind='deliveries'){
 const calls=[],nodes=new Map(),downloads=[],blobs=[],errors=[];let pending;
 const node=()=>({innerHTML:'',disabled:false,isConnected:true,focus(){this.focused=true;},addEventListener(type,handler){this[type]=handler;}});
 const form={elements:{report:{},period:{},from:{value:'2026-10-01'},to:{value:'2026-10-31'}}};nodes.set('#reportPeriod',form);
 const ctx=vm.createContext({workspacePageHeader,Date,me:{user_id:'owner',role:'owner'},view:'reports',listsLoaded:false,products:[{id:'full-product'}],organizations:[{id:'full-customer'}],employeeName:id=>'Employee '+id,syncWorkspaceNavigation(){},esc:value=>String(value??'').replaceAll('<','&lt;'),$:selector=>{if(!nodes.has(selector))nodes.set(selector,node());return nodes.get(selector);},run:fn=>{pending=fn();return pending;},loadLists(){throw Error('No shared lists on any report landing');},client:{rpc:async(name,args)=>{calls.push({name,args});return {data:snapshot(args.p_kind,args.p_page)};},from(){throw Error('No raw history on any report landing');}},document:{body:{append(){}},createElement(){const link={click(){downloads.push({name:link.download,blob:blobs.at(-1)});},remove(){}};return link;}},Blob:class{constructor(parts){this.text=parts.join('');}},URL:{createObjectURL(blob){blobs.push(blob);return 'blob:test';},revokeObjectURL(){}},setTimeout(){} });
 vm.runInContext('function workspaceSkeleton(kind,label)'+readFileSync(new URL('../workspace-refresh.js',import.meta.url),'utf8').split('function workspaceSkeleton(kind,label)')[1].split('function workspaceLoading')[0],ctx);vm.runInContext(read('business-date.js'),ctx);vm.runInContext(read('reports.js'),ctx);const get=code=>vm.runInContext(code,ctx);get(`reportTab='${kind}';reportPeriod='custom';reportFrom='2026-10-01';reportTo='2026-10-31'`);
 return {ctx,calls,nodes,downloads,errors,form,get,get pending(){return pending;}};
}
for(const kind of Object.keys(keys))test(`${kind} cold landing makes one paged RPC with at most 50 rows and exact period totals`,async()=>{
 const f=fixture(kind),products=f.ctx.products;await f.ctx.reportsWorkspace();assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,'report_period_page');assert.equal(f.calls[0].args.p_kind,kind);assert.equal(f.calls[0].args.p_page,0);assert.equal(f.calls[0].args.p_since,new Date('2026-10-01T00:00:00').toISOString());assert.equal(f.calls[0].args.p_until,new Date('2026-11-01T00:00:00').toISOString());assert.equal(f.calls[0].args.p_today,f.ctx.companyDate(0,new Date(f.calls[0].args.p_now)));assert.equal(f.get('reportRows.length'),50);assert.equal(f.ctx.products,products);assert.equal(f.ctx.listsLoaded,false);const html=f.nodes.get('#content').innerHTML;assert.match(html,/105 rows/);assert.match(html,/totals cover the whole period/);assert.match(html,/Period total/);assert.match(html,/999/);assert.match(html,/Page 1 of 3/);assert.equal((html.match(/<tbody>.*?<\/tbody>/s)[0].match(/<tr>/g)||[]).length,50);if(kind==='proformas')assert.ok(!Object.hasOwn(f.get('reportPageData.totals'),'quoted'));
});
test('Next/Previous preserve filters and bounded page state, with keyboard focus after render',async()=>{
 const f=fixture();await f.ctx.reportsWorkspace();f.nodes.get('#reportNext').onclick();await f.pending;assert.equal(f.get('reportPage'),1);assert.equal(f.get('reportRows[0].delivery'),'DN-50');assert.equal(f.nodes.get('#reportNext').focused,true);f.nodes.get('#reportNext').onclick();await f.pending;assert.equal(f.get('reportRows.length'),5);assert.match(f.nodes.get('#content').innerHTML,/Page 3 of 3/);f.nodes.get('#reportPrevious').onclick();await f.pending;assert.equal(f.get('reportPage'),1);assert.equal(f.get('reportPeriod'),'custom');assert.equal(f.get('reportFrom'),'2026-10-01');
 f.form.elements.report.onchange({target:{value:'tasks'}});await f.pending;assert.equal(f.get('reportPage'),0);assert.equal(f.get('reportTab'),'tasks');
});
test('explicit CSV traverses all pages with the same clock and does not replace visible page data',async()=>{
 const f=fixture();await f.ctx.reportsWorkspace();f.nodes.get('#reportNext').onclick();await f.pending;const page=f.get('reportPageData');f.nodes.get('#reportCsv').click();await f.pending;assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].blob.text.split('\r\n').length,106);assert.match(f.downloads[0].blob.text,/DN-104/);assert.equal(f.get('reportPageData'),page);assert.equal(f.get('reportPage'),1);assert.deepEqual(f.calls.map(call=>call.args.p_page),[0,1,0,1,2]);assert.ok(f.calls.slice(2).every(call=>call.args.p_now===page.request.p_now&&call.args.p_today===page.request.p_today));
});
test('CSV rejects changing totals, counts or duplicated page identities without downloading',async()=>{
 for(const change of ['totals','count','duplicate']){const f=fixture();await f.ctx.reportsWorkspace();f.ctx.client.rpc=async(name,args)=>{const data=snapshot('deliveries',args.p_page);if(args.p_page===1){if(change==='totals')data.totals.days++;if(change==='count')data.total++;if(change==='duplicate')data.rows[0]=row('deliveries',0);}return {data};};f.nodes.get('#reportCsv').click();await assert.rejects(f.pending,/report changed/);assert.equal(f.downloads.length,0);}
});
test('incomplete pages, unsafe numbers and transport failures show an error without invented zero totals',async()=>{
 const variants=[null,{...snapshot('deliveries'),rows:[]},{...snapshot('deliveries'),pages:1},{...snapshot('deliveries'),page:1},{...snapshot('deliveries'),totals:{}},{...snapshot('deliveries'),rows:Array(50).fill(row('deliveries',0))},{...snapshot('deliveries'),rows:[{...row('deliveries',0),ms:-1},...snapshot('deliveries').rows.slice(1)]},{...snapshot('deliveries'),rows:[{...row('deliveries',0),client:undefined},...snapshot('deliveries').rows.slice(1)]},{...snapshot('deliveries'),totals:{days:Number.MAX_SAFE_INTEGER+1}}];
 for(const data of variants){const f=fixture();f.ctx.client.rpc=async()=>({data});await f.ctx.reportsWorkspace();assert.match(f.nodes.get('#content').innerHTML,/report page is incomplete/);assert.equal(f.get('reportPageData'),null);assert.doesNotMatch(f.nodes.get('#content').innerHTML,/Period total/);}
 const f=fixture();f.ctx.client.rpc=async()=>({error:{message:'Report denied'}});await f.ctx.reportsWorkspace();assert.match(f.nodes.get('#content').innerHTML,/Report denied/);
});
for(const change of ['actor','session','route','tab','epoch'])test(`late report page ignores ${change} change`,async()=>{
 const f=fixture();let finish;f.ctx.client.rpc=()=>new Promise(resolve=>finish=resolve);const pending=f.ctx.reportsWorkspace();if(change==='actor')f.ctx.me={user_id:'other',role:'owner'};if(change==='session')f.ctx.me={...f.ctx.me};if(change==='route')f.ctx.view='dashboard';if(change==='tab')f.get("reportTab='tasks'");if(change==='epoch')f.ctx.clearReports();f.nodes.get('#content').innerHTML='Replacement';finish({data:snapshot('deliveries')});await pending;assert.equal(f.nodes.get('#content').innerHTML,'Replacement');assert.equal(f.get('reportPageData'),null);
});
test('late exports and captured pager callbacks cannot cross session boundaries',async()=>{
 const f=fixture();await f.ctx.reportsWorkspace();const next=f.nodes.get('#reportNext').onclick;let finish;f.ctx.client.rpc=()=>new Promise(resolve=>finish=resolve);f.nodes.get('#reportCsv').click();f.ctx.me={...f.ctx.me};finish({data:snapshot('deliveries')});await f.pending;assert.equal(f.downloads.length,0);const count=f.calls.length;next();await f.pending;assert.equal(f.calls.length,count);assert.equal(f.get('reportPage'),0);
});
test('day labels retain JS binary rounding while money stays separated by currency',()=>{
 const f=fixture();assert.equal(f.ctx.reportFormatPage('travel',[row('travel',0)]).rows[0].days,1.1);assert.equal(f.ctx.reportFormatPage('deliveries',[row('deliveries',0)]).rows[0].days,1.1);const rows=plain(f.ctx.reportFormatPage('proformas',[row('proformas',0),row('proformas',1)]).rows);assert.equal(rows[0].currency,'TZS');assert.equal(rows[1].currency,'USD');assert.notEqual(rows[0].quoted,rows[1].quoted);
});
test('clearReports removes paged state and empty period remains a bounded empty result',async()=>{
 const f=fixture();f.ctx.client.rpc=async()=>({data:snapshot('deliveries',0,0)});await f.ctx.reportsWorkspace();assert.match(f.nodes.get('#content').innerHTML,/No recorded activity/);assert.equal(f.get('reportPageData.total'),0);f.ctx.clearReports();assert.equal(f.get('reportPageData'),null);assert.equal(f.get('reportPage'),0);assert.equal(f.get('reportRows.length'),0);
});

test('editing the custom period blocks a pending full CSV and a failed run cannot export',async()=>{
 const f=fixture();await f.ctx.reportsWorkspace();
 let finish;f.ctx.client.rpc=()=>new Promise(resolve=>finish=resolve);f.nodes.get('#reportCsv').click();
 f.form.elements.to.value='2026-11-30';f.form.elements.to.oninput();
 assert.equal(f.nodes.get('#reportCsv').disabled,true);assert.match(f.nodes.get('#reportFiltersStatus').textContent,/2026-10-01 to 2026-10-31/);
 finish({data:snapshot('deliveries')});await f.pending;assert.equal(f.downloads.length,0);
 f.ctx.client.rpc=async()=>({error:{message:'Read interrupted'}});f.form.onsubmit({preventDefault(){}});await f.pending;
 assert.match(f.nodes.get('#content').innerHTML,/Read interrupted/);assert.doesNotMatch(f.nodes.get('#content').innerHTML,/id="reportCsv"/);
});
