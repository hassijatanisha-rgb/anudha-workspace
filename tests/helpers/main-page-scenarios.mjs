import assert from 'node:assert/strict';
import {mainPageFixture} from './main-page-budget-fixture.mjs';

// These are fictional transport responses, not replacement renderers/loaders.
// Every cold case starts with empty production caches and runs actual load().
const stock={rows:Array.from({length:50},(_,i)=>({id:'lot-'+i,product_id:'product-0',location_id:'hub',pack_definition_id:'pack',stock_status:'available',sealed_cartons:2,loose_units:100,reserved_units:10,version:7})),products:[{id:'product-0',name:'Fictional Stock Product',sku:'STOCK',source:{company:'Fictional Maker',specification:'100ml'}}],locations:[{id:'hub',name:'Fictional Hub',code:'HUB',active:true,is_dispatch_hub:true}],packs:[{id:'pack',base_unit:'bottle',units_per_carton:10,version:1}],total:8537,scope_count:8537,page:0,pages:171,totals:{cartons:17074,loose:853700,reserved:85370,freeLoose:768330,invoiceableLoose:768330}};
const catalog={rows:Array.from({length:25},(_,i)=>({id:'product-'+i,name:'Fictional Product '+i,sku:'CODE-'+i,catalog_current:true,catalog_duplicate_count:1,catalog_classification:{category:'machines',version:1},source:{company:'Fictional Maker',specification:'Model '+i,sale_status:'active',category:'machines'}})),total:105,page:0,pages:5,metrics:{products:105,review:105,active:105,manufacturers:1},category_counts:{review:105,all:105,machines:105},colour_counts:{ok:105}};
const dashboard={today:'2026-10-29',open:{overdue:5,overdue_parts:{leads:3,tasks:0,steps:2,service:null},due_today:1,due_today_parts:{leads:0,tasks:1,steps:0,service:null},opportunities:774,cases:null,accounts:9353,scheduled_service:null,quotes:3659,webqueries:60,contacts:20116,tasks:4740},periodic:{opportunities:2,cases:null,scheduled_service:null,quotes:11,webqueries:0,tasks:54},result:{cases_cancelled:null,cases_resolved:null,opportunities_won:1,opportunities_lost:2,quotes_closed:0,tasks_completed:0,webqueries_closed:0}};
const taskGroups=['forMe','gave','results','finished','inactive'];
const tasks={groups:Object.fromEntries(taskGroups.map((key,i)=>[key,{total:81+i,page:0,pages:5,rows:Array.from({length:20},(_,n)=>({id:key+'-'+n,title:'Fictional Task '+n,task_number:'TK-'+key+'-'+n,assignee_user_id:key==='gave'||key==='results'?'employee-1':'actor',assigned_by:key==='gave'||key==='results'?'actor':'employee-1',status:key==='results'||key==='finished'?'done':'open',due_at:'2099-01-01T09:00:00Z',closed_at:key==='results'||key==='finished'?'2026-10-29T09:00:00Z':null,urgency:'normal'}))}]))};
const handoffs={total:45,page:0,pages:3,rows:Array.from({length:20},(_,i)=>({id:'handoff-'+i,record_type:'purchase',record_id:'purchase-'+i,record_label:'PO-'+i,task:'Fictional Stock Check',assignee_user_id:'actor',assigned_by:'employee-1',due_on:'2026-10-29',status:'open',version:2,created_at:'2026-10-26T00:00:00Z',expected_on:null,age_level:'',overdue:false}))};
const invoices={today:'2026-10-29',settings:{version:2,locked_through:null},invoice_count:105,waiting_count:43,invoice_page:0,waiting_page:0,summary:{total_minor:1000000,paid_minor:100000,credited_minor:10000,outstanding_minor:890000,customer_credit_minor:0},invoices:Array.from({length:50},(_,n)=>({id:'invoice-'+n,invoice_number:'INV-'+n,organization_id:'customer-'+n,customer_name:'Fictional Invoice Customer '+n,proforma_id:'proforma-'+n,proforma_number:'PF-'+n,invoice_date:'2026-10-20',due_date:'2026-11-20',total_minor:10000,paid_minor:2000,outstanding_minor:7000,credited_minor:1000,customer_credit_minor:0,status_key:'part',status_label:'Part settled',tra_receipt_number:'',buyer_tin:'TIN-'+n})),to_invoice:Array.from({length:20},(_,n)=>({id:'waiting-'+n,document_number:'PF-W-'+n,organization_id:'waiting-customer',customer_name:'Fictional Waiting Customer',currency:'USD',total_minor:12345})),tax_ids:[{organization_id:'customer-0',tin:'Current TIN'}]};
const rpcs={inventory_stock_page:stock,catalog_page:catalog,dashboard_counts:dashboard,team_task_counts:[{user_id:'employee-1',department:'sales',open_count:4,completed_count:11,late_count:1}],team_task_page:tasks,my_handoff_page:handoffs,deadline_request_page:{rows:[],identities:[],total:0,page:0,pages:1},unowned_work:[],acc_invoice_register:invoices};
const tables={work_notices:query=>{assert.equal(query.columns,'id,record_type,record_id,record_label,message,created_at');assert.equal(query.limit,50);return [{id:'notice',record_type:'purchase',record_id:'purchase-0',record_label:'PO-0',message:'Fictional order update',created_at:'2026-10-29T09:00:00Z'}];}};
Object.assign(rpcs,{
 completed_task_page:args=>{
  assert.deepEqual({...args},{p_department:'all',p_page:0});
  return {total:45,page:0,pages:3,rows:Array.from({length:20},(_,n)=>({origin:'erp',source_module:'task',source_id:'archived-'+n,
   source_number:'TK-'+n,title:'Fictional completed task '+n,source_status:'done',department:'sales',assignee_user_id:'actor',
   source_owner:null,activity_date:'2026-10-29',is_engineering:false}))};
 },
 pending_stock_page:{rows:Array.from({length:50},(_,n)=>({id:'pending-'+n,request_number:'PS-'+n,product_id:'product-0',organization_id:'clinic',quantity:20,status:'waiting',expires_on:'2099-01-01',salesperson_user_id:'actor',version:2,extension_count:0,proforma_id:null,proforma_line_id:null,closed_at:null,notes:'',close_note:'',page_summary:true,product_name:'Fictional Pending Product',client_label:'Fictional Clinic',available_units:30,handoff:null,handoff_delay:null})),total:10000,page:0,pages:200,as_of:'2026-10-29',availability_error:false,mine_arrived:30,counts:{waiting:9000,arrived:100,mine:1000,due:5,closed:1000,all:10000}},
 sales_lead_page:{rows:Array.from({length:25},(_,n)=>({id:'lead-'+n,page_summary:true,lead_number:'LD-'+n,stage:'lead',subject:'Fictional Lead '+n,client_label:'Fictional Clinic',owner_user_id:'actor',next_action_on:'2099-01-01'})),total:105,page:0,pages:5,counts:{open:105,new:4,mine:100,won:3,lost:2,all:110}},
 purchasing_page:args=>({section:args.p_section,filter:args.p_filter,query:args.p_query,total:45,page:0,pages:3,counts:{all:45,requested:45,approved:0,ordered:0,overdue:0},rows:Array.from({length:20},(_,i)=>args.p_section==='orders'?{id:'order-'+i,kind:'orders',register_summary:true,po_number:'PO-'+i,status:'requested',supplier_name:'Fictional Supplier',expected_on:null,lpo_reference:''}:{id:'supplier-'+i,kind:'suppliers',register_summary:true,name:'Fictional Supplier '+i,supplier_number:'SUP-'+i,active:true,country:'Tanzania',contact_name:'Fictional Contact'})}),
 customer_request_page:args=>({rows:Array.from({length:25},(_,n)=>({id:'request-'+n,request_number:'REQ-'+n,kind:args.p_section==='complaints'?'complaint':'inquiry',status:'received',name:'Fictional Person '+n,organization:'Fictional Clinic',created_at:'2026-10-29T08:00:00Z',subject:'Fictional Request'})),total:105,page:0,pages:5,counts:{all:105,open:105,new:105,mine:0,done:0}}),
 service_portal_page:args=>{
  const scope=args.p_scope;
  assert.ok(['ongoing','reports','history','review'].includes(scope));
  assert.ok(['case','task'].includes(args.p_module));
  assert.deepEqual({...args},{p_scope:scope,p_search:'',p_module:args.p_module,p_client:'',p_engineer:'',p_machine:'',p_date:null,p_recent:false,p_page:0});
  return {rows:Array.from({length:50},(_,n)=>({origin:'crm',source_module:args.p_module,source_id:'service-'+n,source_number:(args.p_module==='task'?'TASK-':'CASE-')+n,
   title:'Fictional '+args.p_module+' '+n,source_owner:'Fictional Engineer',account:'Fictional Clinic',product:'Fictional Analyzer',model:'M1',
   activity_date:'2026-10-29',source_status:scope==='review'?null:args.p_module==='task'?(scope==='history'?'Completed':'Inprocess'):(scope==='history'?'Resolved':'Active')})),page:0,total:105};
 },
 service_case_page:args=>({rows:Array.from({length:50},(_,n)=>({id:'case-'+n,case_number:'INS-'+n,case_type:args.p_case_type,status:'new',version:1,organization_id:'clinic',product_id:'product-0',created_at:'2026-10-01T08:00:00Z',updated_at:'2026-10-01T08:00:00Z',assigned_user_id:null,scheduled_for:null,display:{product_name:'Fictional Service Machine',organization_name:'Fictional Clinic',organization_location:'Ward',serial_number:'SERIAL'},latest_event:{id:'event-'+n,to_status:'new',actor_user_id:'employee-1',created_at:'2026-10-01T08:00:00Z'},report_summary:null,coordinator:null,coordinator_delay:null,page_summary:true})),page:0,pages:200,total:10000,metrics:{awaiting_engineer:9999,awaiting_date:9998,oldest_engineer_days:100,oldest_date_days:90,due_30:10,overdue:5}}),
 travel_request_page:args=>({filter:args.p_filter,total:1057,page:0,pages:43,as_of:args.p_now,counts:{upcoming:1057,waiting:1057,mine:1057,past:1057},rows:Array.from({length:25},(_,n)=>({id:'trip-'+n,request_number:'TR-'+n,status:'requested',depart_at:'2099-11-01T08:00:00Z',return_at:'2099-11-03T17:00:00Z',first_place:'Fictional Destination '+n,stop_count:20,traveller_ids:['actor','employee-1'],traveller_count:20}))}),
 product_price_page:{rows:Array.from({length:25},(_,n)=>({id:'price-product-'+n,name:'Fictional Priced Product '+n,sku:'SKU-'+n,company:'Fictional Maker',specification:'200ml',prices:[{product_id:'price-product-'+n,currency:'TZS',unit_price_minor:12500,version:4,updated_by:'actor',updated_at:'2026-10-29T08:00:00Z'}]})),total:1067,page:0,pages:43,totals:{products:1077,configured:1067,missing:10},can_edit:true},
 inventory_operations_page:args=>({section:args.p_section,total:1067,page:0,pages:Math.ceil(1067/(args.p_section==='transfers'?25:50)),totals:args.p_section==='transfers'?{all:1067,requested:267,in_transit:200,received:200,quarantine:200,cancelled:200}:{all:1067,active:1060,dispatch_hub:1},rows:Array.from({length:args.p_section==='transfers'?25:50},(_,n)=>args.p_section==='transfers'?{id:'transfer-'+n,product_name:'Fictional Transfer Product',sku:'SKU',company:'Fictional Maker',specification:'200ml',from_name:'Fictional Godown',to_name:'Fictional Hub',cartons:2,expected_units:20,base_unit:'bottle',expected_at:'2099-10-30',status:'requested'}:{id:'location-'+n,name:'Fictional Godown '+n,code:'G-'+n,active:true,is_dispatch_hub:false})}),
 packing_queue_board:{now:'2026-10-29T08:30:00Z',offset:0,amber_minutes:20,overdue_minutes:30,can_release:true,mine:null,coming:{count:0},waiting:[{id:'delivery-0',delivery_number:'DN-0',version:1,customer_waiting:false,organization:'Fictional Packing Clinic',location:'Dar',queued_at:'2026-10-29T08:00:00Z',items:[{name:'Fictional Reagent',quantity:2,uom:'kit'}],promise_kind:'consumables',promised_by:null,blocked_reason:null,call_customer:false}],packing:[]},
 report_work_summary:[{actor:'actor',department:'management',finished:3,open_now:4,overdue_now:2,delays:1,stepMs:3600000,longestMs:3600000}],report_activity_summary:[{actor:'actor',inquiries:4,qualified:1,won:1,lost:0,proformas:3,sent:2,accepted:1,delivered:2,serviceReports:1,pendingCreated:1,pendingFulfilled:1,stepsDone:3}]
});
tables.workspace_entries=query=>{assert.equal(query.columns,'*');assert.deepEqual(query.range,[0,99]);return [{id:'personal',kind:query.filters.some(row=>row[0]==='in')?'note':'event',visibility:'personal',owner_id:'actor',title:'Fictional Personal Entry',body:'Fictional note',starts_at:new Date().toISOString(),ends_at:null,completed:false,priority:'normal'}];};
// Sales and Books return their bounded summaries; editor-only collections stay absent.
const proforma=n=>({id:'proforma-'+n,document_number:'PF-'+n,organization_id:'clinic',contact_id:'contact',status:'accepted',revision:1,currency:'TZS',total_minor:10000,created_at:'2026-10-29T08:00:00Z',register_summary:true,register_tag:'partial',organization:{name:'Fictional Sales Clinic',location:'Arusha'},contact_name:'Fictional Contact',items_summary:'10 × Fictional Reagent'});
const account=n=>({id:'account-'+n,code:String(1000+n),name:'Fictional Account '+n,account_type:n%2?'expense':'asset',active:true,system_key:n===0?'bank':null,version:2,balance_minor:10000+n});
Object.assign(rpcs,{
 sales_proforma_page:{rows:Array.from({length:50},(_,n)=>proforma(n)),total:105,page:0,pages:3,counts:{all:105,mine:0,placement:0,partial:105},live_status:[],discount_policy:{head_limit_basis_points:1000}},
 sales_delivery_page:args=>({rows:Array.from({length:50},(_,n)=>({id:'delivery-'+n,delivery_number:'DN-'+n,proforma_id:'proforma-'+n,organization_id:'clinic',contact_id:'contact',status:'delivered',expected_delivery_date:'2026-10-30',created_at:'2026-10-29T08:00:00Z',register_summary:true,kind:'delivery',organization:{name:'Fictional Delivery Clinic',location:'Arusha'},contact_name:'Fictional Contact',proforma_number:'PF-'+n,responsible:{assignee_user_id:'actor',assignee_name:'Fictional Current Employee',sender_name:'Fictional Sender',task:'Arrange delivery',created_at:'2026-10-29T08:00:00Z'},responsible_delay:null})),total:105,page:0,pages:3,filter:args.p_filter,counts:{notes:105,awaiting:105}}),
 acc_overview:{today:'2026-10-29',settings:{version:2,locked_through:null},summary:{money_minor:100000,receivables_minor:20000,vat_minor:1000,profit_minor:15000},invoices:invoices.invoices.slice(0,20).map(row=>({...row,status_key:'overdue',status_label:'Overdue'})),to_invoice:invoices.to_invoice,tax_ids:invoices.tax_ids,overdue_count:105,waiting_count:43,unrecorded_tra_count:105,unrecorded_tra:invoices.invoices.slice(0,20).map(row=>({...row,voided_at:null,opening_import_id:null,tra_verification_code:'',buyer_vrn:''}))},
 acc_transaction_page:args=>({section:args.p_section,page:0,pages:3,total:57,today:'2026-10-29',settings:{version:2,locked_through:null},summary:args.p_section==='receipts'?{amount_minor:9990000,applied_minor:5550000,credit_minor:4440000}:{debit_minor:9990000,credit_minor:9990000},rows:Array.from({length:25},(_,n)=>args.p_section==='receipts'?{id:'receipt-'+n,receipt_number:'RC-'+n,organization_id:'clinic',customer_name:'Fictional Receipt Customer',receipt_date:'2026-10-20',amount_minor:10000+n,applied_minor:5000,method:'bank',reference:'REF-'+n,voided_at:null}:{id:'journal-'+n,entry_number:'JE-'+n,entry_date:'2026-10-20',memo:'Fictional Journal Memo',source_type:'manual',created_by:'actor',reverses_entry_id:null,reversed:false,debit_minor:5000,credit_minor:5000})}),
 acc_account_page:{accounts:Array.from({length:50},(_,n)=>account(n)),total:1104,page:0,pages:23,today:'2026-10-29',settings:{version:4,locked_through:null},summary:{account_count:1104,debit_minor:999000,credit_minor:999000}},
 acc_ledger_page:args=>({account:account(0),from:args.p_from,to:args.p_to,total:1201,page:0,pages:25,settings:{version:4,locked_through:null},summary:{opening_minor:100,debit_minor:12000,credit_minor:0,closing_minor:12100},rows:Array.from({length:50},(_,n)=>({line_id:n?'line-'+n:null,entry_id:n?'entry-'+n:null,entry_date:args.p_from,entry_number:n?'JE-'+n:'',memo:n?'Fictional Posting '+n:'Opening balance',description:'Line',debit_minor:n?10:0,credit_minor:0,balance_minor:100+n*10}))})
});
tables.customer_contracts=query=>{assert.match(query.columns,/customer:organizations\(name\)/);assert.deepEqual(query.range,[0,30]);return Array.from({length:31},(_,n)=>({id:'contract-'+n,contract_number:'CON-'+n,title:'Fictional Contract '+n,kind:'service',status:'draft',organization_id:'clinic',customer:{name:'Fictional Contract Customer'},starts_on:'2026-10-01',ends_on:null,reference:'',version:1}));};
tables.acc_accounts=query=>{assert.equal(query.columns,'*');assert.ok([0,50].includes(query.range[0]));assert.equal(query.range[1],query.range[0]+499);return Array.from({length:50},(_,n)=>account(n)).slice(query.range[0],query.range[1]+1);};
tables.acc_settings=query=>{assert.equal(query.columns,'*');return [{version:2,locked_through:null}];};
tables.acc_period_closes=()=>[];
rpcs.get_bank_reconciliation={accounts:[],statements:[]};
tables.discount_policy=query=>{assert.equal(query.columns,'id,head_limit_basis_points,version,updated_by,updated_at');assert.deepEqual(query.filters,[]);assert.equal(query.single,true);return {id:true,version:3,head_limit_basis_points:1500,updated_by:'actor',updated_at:'2026-10-29T08:00:00Z'};};
rpcs.acc_financial_report=args=>{assert.equal(args.p_kind,'trial');assert.match(args.p_as_of,/^\d{4}-\d{2}-\d{2}$/);return {kind:'trial',row_count:50,rows:Array.from({length:50},(_,n)=>({...account(n),debit_minor:'10000',credit_minor:'10000'}))};};
// Read-only menu pages, populated register boundaries, and explicit import entry screens.
const countSession={id:'count-session',name:'Fictional Physical Count',status:'open',version:1,opened_by:'actor',opened_at:'2026-10-29T08:00:00Z'};
Object.assign(rpcs,{
 client_directory_snapshot:{organizations:Array.from({length:105},(_,n)=>({id:'client-'+n,name:'Fictional Client '+String(n).padStart(3,'0'),location:'Arusha',type:'Clinic',parent_id:null,status:'approved',deleted_at:null})),contacts:[]},
 stock_count_page:args=>({catalogue_total:1067,open_session:countSession,session:countSession,sessions:{rows:[countSession],total:1,page:0,pages:1},entries:args.p_tab==='review'?{rows:Array.from({length:50},(_,n)=>({id:'count-entry-'+n,session_id:'count-session',godown:'Haadi',code:'AN-'+String(n+1).padStart(5,'0'),unlisted:'',quantity:1.001,unit:'PCS',condition:'good',batch:'',expiry:null,notes:'',counted_at:'2026-10-29T08:00:00Z',counted_by:'actor',status:'recorded',status_note:'',version:1,catalogue:{code:'AN-'+String(n+1).padStart(5,'0'),product:'Fictional Count Product '+n,company:'Fictional Maker',specification:'Unit',category:'Consumable'}})),total:1067,page:0,pages:22}:{rows:[],total:0,page:0,pages:1},stats:{all:1067,recorded:1067,accepted:0,rejected:0,void:0,accepted_lines:0,godowns:[{godown:'Haadi',total:1067}]}}),
 tally_stock_review_page:{total:1057,page:0,pages:22,scope:{total:1057,reviewed:700,negative:100,missingQuantity:5},rows:Array.from({length:50},(_,n)=>({id:'source-'+n,product_name:'Fictional Tally Product '+n,godown:'Fictional Godown',quantity:10,unit:'PCS',balance_date:'2026-09-01',pieces:10,reviewed:true,checks_passed:true})),readiness:{total:53,page:0,pages:3,rows:Array.from({length:20},(_,n)=>({name:'Fictional Godown '+n,total:20,checked:10,blocked:10,unmapped:2,negative:1,mapping:null}))}}
});
tables.product_serial_settings=query=>{assert.equal(query.columns,'product_id,serial_required');assert.deepEqual(query.filters,[]);return [{product_id:'product-0',serial_required:true}];};
tables.staff_calls=query=>{
 assert.equal(query.options.count,'exact');
 assert.deepEqual(query.range,[0,24]);
 assert.deepEqual(query.orders.map(([column,options])=>[column,options.ascending]),[['occurred_at',false],['id',false]]);
 assert.match(query.columns,/organizations\(name,location\),contacts\(title,first_name,last_name\)/);
 return Array.from({length:25},(_,n)=>({
  id:'call-'+n,version:1,direction:'inbound',outcome:'answered',occurred_at:'2026-10-29T09:00:00Z',
  work_line:'Fictional reception',remote_number:'+1202555'+String(100+n).padStart(4,'0'),
  recorded_by:'actor',handled_by:'actor',organization_id:'clinic',organizations:{name:'Fictional Clinic',location:'Dar'},
  contact_id:'contact-'+n,contacts:{title:'N/A',first_name:'Fictional Caller',last_name:String(n)}
 }));
};
tables.accounting_drafts=query=>{assert.equal(query.columns,'id,kind,version,organization_id,contact_id,body,updated_at,customer:organizations(name)');assert.deepEqual(query.range,[0,24]);return Array.from({length:25},(_,n)=>({id:'draft-'+n,kind:'tax_invoice',version:1,organization_id:'clinic',contact_id:null,body:{number:'Fictional Draft '+n},updated_at:'2026-10-29T08:00:00Z',customer:{name:'Fictional Draft Customer'}}));};
tables.project_approval_questions=query=>{assert.equal(query.columns,'id,title,version');assert.deepEqual(query.range,[0,19]);return Array.from({length:20},(_,n)=>({id:'question-'+n,title:'Fictional Decision '+n,version:1}));};
for(const table of ['organizations','contacts','products','sales_proformas'])tables[table]=query=>{
 if(table==='sales_proformas'&&query.columns==='id,organization_id,document_number,revision,acceptance_reference,accepted_at,created_at,customer:organizations(name)'){
  assert.deepEqual(query.filters,[['eq','status','accepted']]);assert.deepEqual(query.range,[0,24]);return Array.from({length:25},(_,n)=>({id:'accepted-'+n,organization_id:'clinic',document_number:'Fictional Accepted PF '+n,revision:1,acceptance_reference:'Signed quote',accepted_at:'2026-10-29T08:00:00Z',created_at:'2026-10-01T08:00:00Z',customer:{name:'Fictional Accounts Customer'}}));
 }
 assert.deepEqual(query.filters,[['not','deleted_at','is',null]],'Only deleted-page reads are modeled for '+table);assert.deepEqual(query.range,[0,24]);
 return Array.from({length:25},(_,n)=>({id:table+'-deleted-'+n,name:'Fictional Deleted '+n,first_name:'Fictional',last_name:'Deleted '+n,parent_id:null,organization_id:'deleted-clinic',organization:{name:'Fictional Deleted Clinic',deleted_at:'2026-10-28'},parent:null,document_number:'PF-Deleted-'+n,version:1,deletion_batch:'batch',deleted_at:'2026-10-29T08:00:00Z'}));
};
rpcs.get_supplier_books_page=args=>({as_of:args.p_as_of,suppliers:[{id:'supplier',name:'Fictional Accounting Supplier',supplier_number:'SUP-1',active:true}],bills:[],payments:[],credits:[],refunds:[],allocations:[],credit_releases:[],ageing:[],opening_imports:[],opening_gl_imports:[],summary:{balance_minor:'0',unapplied_credit_minor:'0',control_payables_minor:'0',difference_minor:'0',reconciled:true}});
rpcs.inventory_cost_status={enabled:false,inventory_value_minor:'0',gl_inventory_minor:'0',difference_minor:'0',products:[{product_id:'product',product_name:'Fictional Accounting Stock',physical_quantity:200,financial_quantity:0,inventory_value_minor:'0',invoiced_undispatched_quantity:0,invoiced_undispatched_value_minor:'0'}],lots:[],receipts:[],purchase_order_lines:[],cost_layers:[],opening_gl_batches:[],locations:[],pack_definitions:[]};
const common=['two_step_setup_required','staff','list_staff_display_names','accounting_access','notification_summary'];
function assertUsable(f,{heading,selector,rows,contains}){
 const content=f.document.querySelector('#content');assert.match(content.textContent,heading);
 if(selector)assert.equal(content.querySelectorAll(selector).length,rows);
 if(contains)assert.match(content.textContent,contains);
 const alerts=[...f.document.querySelectorAll('[role="alert"]')].filter(node=>node.textContent.trim());
 assert.deepEqual(alerts.map(node=>node.textContent),[],'An error screen is not a successful cheap landing');
 assert.doesNotMatch(content.textContent,/could not be loaded|could not be confirmed|unavailable|Loading…|Checking…/i);
 assert.equal(f.evaluate('listsLoaded'),false,'Bounded landing must not hydrate shared full lists');
 assert.equal(f.document.querySelector('#nav').hidden,false);
 assert.match(f.document.querySelector('#identity').textContent,/Fictional Current Employee/);
 assert.match(f.document.querySelector('#bell .bell-button').getAttribute('aria-label'),/3 new/);
 for(const name of common)assert.ok(f.calls.some(call=>call.name===name),'Missing actual common read '+name);
 assert.deepEqual(f.authCalls,f.evaluate('view')==='settings'?['getUser','mfa.getAuthenticatorAssuranceLevel','mfa.listFactors']:['getUser','mfa.getAuthenticatorAssuranceLevel']);
 assert.ok(f.calls.length<=10,`Main-page cold open exceeded 10 database requests (${f.calls.length}): ${f.calls.map(call=>call.name).join(', ')}`);
}
const cases=[
 {name:'Stock',state:{view:'inventory',inventorySection:'stock'},heading:/Stock/,selector:'[data-stock-lot]',rows:50,contains:/Fictional Stock Product/,roles:['owner','head','staff']},
 {name:'Products',state:{view:'inventory',inventorySection:'catalog'},heading:/Products/,selector:'[data-catalog-row]',rows:25,contains:/Fictional Product 24/,roles:['owner','head','staff']},
 {name:'Dashboard',state:{view:'dashboard'},heading:/Dashboard/,selector:'[data-dashboard-person]',rows:1,contains:/4 open/,roles:['owner','head']},
 {name:'Dashboard staff redirect',state:{view:'dashboard'},redirect:true,heading:/My tasks/,selector:'[data-team-task]',rows:20,contains:/Fictional Task 19/,roles:['staff']},
 {name:'My tasks',state:{view:'personal',personalSection:'task'},heading:/My tasks/,selector:'[data-team-task]',rows:20,contains:/Fictional Task 19/,roles:['owner','head','staff']},
 {name:'Staff',state:{view:'staff'},heading:/Staff/,selector:'[data-staff-directory]',rows:1,contains:/Fictional Current Employee/,roles:['owner','head']},
 {name:'Books invoices',state:{view:'books',booksSection:'invoices'},heading:/Customer invoices/,selector:'[data-books-fiscal-cell]',rows:50,contains:/Fictional Invoice Customer 49/,roles:['owner','head','staff']},
 {name:'Pending stock',state:{view:'pending'},heading:/Pending stock/,selector:'[data-pending-card]',rows:50,contains:/Fictional Pending Product/,roles:['owner','head','staff']},
 {name:'Leads',state:{view:'leads',leadSection:'leads'},heading:/Leads/,selector:'[data-lead-summary]',rows:25,contains:/Fictional Lead 24/,roles:['owner','head','staff']},
 {name:'Call register',state:{view:'leads',leadSection:'calls'},heading:/Call register/,selector:'[data-call-id]',rows:25,contains:/Fictional Caller 24/,roles:['owner','head','staff']},
 {name:'Purchasing',state:{view:'purchasing',purchaseSection:'orders'},heading:/Purchasing/,selector:'[data-purchase-open]',rows:20,contains:/PO-19/,roles:['owner','head','staff']},
 {name:'Suppliers',state:{view:'purchasing',purchaseSection:'suppliers'},heading:/Suppliers/,selector:'[data-purchase-open]',rows:20,contains:/Fictional Supplier 19/,roles:['owner','head','staff']},
 ...['inquiries','complaints'].map(section=>({name:section,state:{view:'requests',requestSection:section},heading:section==='inquiries'?/Inquiries/:/Complaints/,selector:'[data-request-open]',rows:25,contains:/Fictional Person 24/,roles:['owner','head','staff']})),
 ...[['ongoing','Ongoing tickets'],['reports','Service reports'],['history','Service history']].map(([section,title])=>({
  name:title,state:{view:'service',serviceSection:section},heading:new RegExp(title),selector:'[data-row]',rows:50,contains:/Fictional case 49/,roles:['owner','head','staff']
 })),
 {name:'Completed tasks',state:{view:'personal',personalSection:'completed'},heading:/Completed tasks/,selector:'[data-row]',rows:20,contains:/Fictional completed task 19/,roles:['owner','head','staff']},
 {name:'Tasks needing review',state:{view:'personal',personalSection:'review'},heading:/Tasks needing review/,selector:'[data-row]',rows:50,contains:/Fictional task 49/,roles:['owner','head','staff']},
 ...['installations','schedule'].map(section=>({name:'Service '+section,state:{view:'service',serviceSection:section},heading:section==='installations'?/Machines to install/:/Service & maintenance/,selector:'[data-service-card]',rows:50,contains:/Fictional Service Machine/,roles:['owner','head','staff']})),
 {name:'Travel',state:{view:'travel'},heading:/Travel requests/,selector:'[data-travel-summary]',rows:25,contains:/Fictional Destination 24/,roles:['owner','head','staff']},
 {name:'Prices',state:{view:'prices'},heading:/Product prices/,selector:'[data-price-product]',rows:25,contains:/Fictional Priced Product 24/,roles:['owner','head','staff']},
 ...['transfers','locations'].map(section=>({name:'Inventory '+section,state:{view:'inventory',inventorySection:section},heading:section==='transfers'?/Move stock/:/Godowns/,contains:/Fictional Godown/,roles:['owner','head','staff']})),
 {name:'Packing',state:{view:'packing',packingSection:'queue'},heading:/Packing/,contains:/Fictional Packing Clinic/,roles:['owner','head','staff']},
 ...['work','activity'].map(tab=>({name:'Reports '+tab,state:{view:'reports',reportTab:tab},heading:/Reports/,contains:/Fictional Current Employee/,roles:['owner','head','staff']})),
 ...['note','event'].map(section=>({name:'Personal '+section,state:{view:'personal',personalSection:section},heading:section==='note'?/^My notes & reminders/:/My calendar/,selector:'[data-personal-entry]',rows:1,contains:/Fictional Personal Entry/,roles:['owner','head','staff']})),
 {name:'Pro formas',state:{view:'sales',salesSection:'proformas'},heading:/Pro formas/,selector:'[data-open-proforma]',rows:50,contains:/Fictional Sales Clinic/,roles:['owner','head','staff']},
 {name:'Delivery',state:{view:'sales',salesSection:'delivery'},heading:/Delivery/,selector:'[data-open-delivery]',rows:50,contains:/Fictional Delivery Clinic/,roles:['owner','head','staff']},
 {name:'Contracts',state:{view:'contracts'},heading:/Contracts/,selector:'[data-contract-card]',rows:30,contains:/Fictional Contract 29/,roles:['owner','head','staff']},
 {name:'Books overview',state:{view:'books',booksSection:'overview'},heading:/Accounting/,contains:/Fictional Invoice Customer 19/,roles:['owner','head','staff']},
 ...['receipts','journal'].map(section=>({name:'Books '+section,state:{view:'books',booksSection:section},heading:section==='receipts'?/Customer receipts/:/Journal entries/,selector:'[data-books-transaction]',rows:25,contains:section==='receipts'?/Fictional Receipt Customer/:/Fictional Journal Memo/,roles:['owner','head','staff']})),
 {name:'Books customer credits',state:{view:'books',booksSection:'credits'},heading:/Customer credits/,selector:'#creditCustomerSearch',rows:1,roles:['owner','head','staff']},
 {name:'Books suppliers',state:{view:'books',booksSection:'suppliers'},heading:/Supplier accounts/,selector:'#supplierBooksFilter',rows:1,contains:/No supplier bills for this selection/,roles:['owner','head','staff']},
 {name:'Books stock accounting',state:{view:'books',booksSection:'valuation'},heading:/Stock accounting/,contains:/Fictional Accounting Stock/,roles:['owner','head','staff']},
 {name:'Books accounts',state:{view:'books',booksSection:'accounts'},heading:/Chart of accounts/,selector:'[data-books-account-row]',rows:50,contains:/Fictional Account 49/,roles:['owner','head','staff']},
 {name:'Books reports',state:{view:'books',booksSection:'reports'},heading:/Financial reports/,contains:/Fictional Account 49/,roles:['owner','head','staff']},
 {name:'Books bank reconciliation',state:{view:'books',booksSection:'bank'},heading:/Bank reconciliation/,selector:'[data-bank-import]',rows:1,roles:['owner','head','staff']},
 {name:'Books year-end close',state:{view:'books',booksSection:'closing'},heading:/Year-end close/,selector:'#booksCloseDates',rows:1,roles:['owner','head','staff']},
 {name:'Client accounts',state:{view:'contacts','location.hash':'#/clients'},heading:/Choose a client/,selector:'.profile-tile',rows:30,contains:/Fictional Client 029/,roles:['owner','head','staff']},
 {name:'Accounting forms',state:{view:'accounting'},heading:/Company forms/,selector:'[data-accounting-open]',rows:25,contains:/Fictional Accepted PF 24/,roles:['owner','head','staff']},
 ...['import','opening'].map(section=>({name:'Books '+section,state:{view:'books',booksSection:section},heading:section==='import'?/Import Excel/:/Opening receivables/,selector:section==='import'?'#financialImportForm':'#openingForm',rows:1,roles:['owner','head','staff']})),
 {name:'Service forms',state:{view:'service',serviceSection:'forms'},heading:/Service forms/,contains:/Equipment handover and installation report/,roles:['owner','head','staff']},
 {name:'Stock count',state:{view:'stockcount',countTab:'count'},heading:/Stock count/,selector:'#countGodown',rows:1,contains:/Fictional Physical Count/,roles:['owner','head','staff']},
 {name:'Review counts',state:{view:'stockcount',countTab:'review'},heading:/Stock count/,contains:/Fictional Count Product 49/,roles:['owner']},
 {name:'Tally review',state:{view:'inventory',inventorySection:'review'},heading:/Tally stock review/,selector:'[data-tally-review]',rows:50,contains:/Fictional Tally Product 49/,roles:['owner']},
 {name:'Packing TV',state:{view:'packing',packingSection:'screen'},heading:/Packing/,contains:/Fictional Packing Clinic/,roles:['owner','head','staff']},
 {name:'Help',state:{view:'guide'},heading:/How to use/,contains:/Sign in and find your way around/,roles:['owner','head','staff']},
 {name:'Settings',state:{view:'settings'},heading:/My settings/,selector:'#settingsProfileForm',rows:1,contains:/Two-step sign-in/,roles:['owner','head','staff']},
 {name:'Deleted items',state:{view:'recycle'},heading:/Deleted items/,contains:/Fictional Deleted 24/,roles:['owner','head','staff']},
 {name:'Questions',state:{view:'approvals'},heading:/Questions for the owner/,selector:'[data-approval-open]',rows:20,contains:/Fictional Decision 19/,roles:['owner']}
];
const areas=['stock','stock_count','reports','leads','purchasing','service','travel','deliveries','proformas','records'];
const sectionKeys={personal:'personalSection',inventory:'inventorySection',sales:'salesSection',service:'serviceSection',leads:'leadSection',purchasing:'purchaseSection',stockcount:'countTab',requests:'requestSection',packing:'packingSection',books:'booksSection'};
const routeKey=(view,section)=>view+':'+(section||'');

export async function openMainPageScenario(entry,role,beforeOpen){
 assert.ok(entry.roles.includes(role),'Scenario role is explicitly covered');
 const f=mainPageFixture({role,department:role==='head'?'sales':'management',access:areas,accounting:entry.name.startsWith('Books')||entry.name==='Accounting forms'||role==='owner',rpcs,tables});
 beforeOpen?.(f);
 await f.open(entry.state);assertUsable(f,entry);
 const target=['completed','review'].includes(entry.state.personalSection)?routeKey('personal','task'):['books','accounting'].includes(entry.state.view)?routeKey('books','overview'):routeKey(entry.state.view,entry.state[sectionKeys[entry.state.view]]);
 const menu=[...f.document.querySelectorAll('#nav [data-view]')].find(button=>routeKey(button.dataset.view,button.dataset.workspaceSection)===target);
 assert.ok(menu,'Navigation destination exists');
 if(entry.redirect){assert.equal(menu.hidden,true);assert.equal(f.evaluate('view'), 'personal');}
 else assert.equal(menu.hidden,false,'Tested role can actually reach this main navigation destination');
 if(entry.name==='My tasks'||entry.name==='Dashboard staff redirect'){
  assert.equal(f.document.querySelectorAll('[data-work-open]').length,20,'Independent handoff pane rendered');
  assert.match(f.document.querySelector('#teamTaskRelated').textContent,/Updates · 1/,'Notices completed their independent read');
  assert.equal(f.evaluate('deadlinePageData.total'),0,'Deadline decorator completed');
 }
 if(entry.name==='Staff'){
  assert.match(f.document.querySelector('#staffList').textContent,/Two-step: on/,'Async two-step decorator completed');
  if(role==='owner')assert.match(f.document.querySelector('#staffList').textContent,/Accounting: on/,'Async accounting decorator completed');
 }
 return f;
}

export {stock,rpcs,tables,cases,areas,sectionKeys,routeKey,assertUsable};
