// Run against synthetic inventory only. Existing products deliberately lack the new fields.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const f = await createOrderFixture();
const {db, id, OWNER, SALES, ACCOUNTS, OUTSIDER, MACHINE, ORG, CONTACT, as, one, load, admin} = f;
const source = {origin:'manual', category:'machines', company:'Fixture Instruments', model:'FX-2',
 initial_price_currency:'TZS', initial_price_minor:25000};
const {initial_price_currency, initial_price_minor, ...cleanSource} = source;
const add = (key, data = source, name = 'Fixture instrument', sku = '') =>
 one('select * from public.add_product($1,$2,$3,$4)', [key, name, sku, JSON.stringify(data)]);
const quote = (key, productId, price) => one('select * from save_sales_proforma($1,0,$2,$3,\'TZS\',current_date+30,\'Seven days\',\'On delivery\',\'Optional price fixture\',$4)',
 [key,ORG,CONTACT,JSON.stringify([{productId,quantity:1,unitPriceMinor:price,discountBasisPoints:0,taxBasisPoints:0,uom:'unit',description:'Fixture product'}])]);
const applyList = () => one('select apply_product_list($1::jsonb)',[JSON.stringify([{code:'AN-00999',product:'List fixture',company:'Fixture Instruments',specification:'FX-2',category:'Machine'}])]);
const migration = name => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
const count = async (sql, params) => (await admin(sql,params)).rows[0].n;
let rejected = 0;
try {
 await db.exec('reset role');
 await db.exec("alter table products add column sku text default '', add column source jsonb default '{}'::jsonb, add column match_status text default 'unreviewed', add column revision integer default 1");
 // The base product audit schema is outside the migration fixture. Observe its insert
 // boundary to verify that the new RPC still emits an auditable, price-free product.
 await db.exec(`create table product_entry_audit(product_id uuid,actor_id uuid,after_data jsonb);
 create function audit_product_entry_fixture() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
 begin insert into product_entry_audit values(new.id,auth.uid(),to_jsonb(new));return new;end $$;
 create trigger products_audit after insert on products for each row execute function audit_product_entry_fixture();`);
 await load('202609230017_product_detail_review.sql');
 const countCatalogue = migration('202609300047_stock_count.sql').split('create table public.stock_count_sessions')[0];
 await db.exec(countCatalogue + '\ncommit;');
 await load('202609300048_apply_product_list.sql');
 // Apply the actual records-access transformations only to this fixture's import RPC.
 const accessBlocks = migration('202610070071_clients_items_records_access.sql').match(/do \$do\$[\s\S]*?end \$do\$;/g).slice(0,2);
 for (const block of accessBlocks) {
  const narrowed = block.replace(/foreach v_fn in array array\[[\s\S]*?\]::regprocedure\[\]/,
   "foreach v_fn in array array['public.apply_product_list(jsonb)']::regprocedure[]");
  assert.notEqual(narrowed,block);
  await db.exec(narrowed);
 }
 const stockWriter = migration('202610050060_department_heads_and_access.sql').match(/CREATE OR REPLACE FUNCTION public\.save_product_inventory_classification[\s\S]*?\$function\$;/i)[0];
 assert.match(stockWriter,/require_access\('stock'\)/);
 await db.exec(stockWriter);
 for (const file of ['202610200116_customer_contracts.sql','202610200117_proforma_commercial_terms.sql',
   '202610200119_product_pricing_control.sql','202612070172_required_product_entry.sql']) await load(file);
 const existingId = id(949);
 await add(existingId);
 const existingPrice = await one('select * from product_sale_prices where product_id=$1',[existingId]);
 const existingEvent = await one('select * from product_sale_price_events where product_id=$1',[existingId]);
 await load('202612150189_optional_product_entry_price.sql');
 assert.deepEqual(await one('select * from product_sale_prices where product_id=$1',[existingId]),existingPrice);
 assert.deepEqual(await one('select * from product_sale_price_events where product_id=$1',[existingId]),existingEvent);
 await db.exec('set role authenticated');
 await as(OWNER);
 assert.equal((await add(existingId)).id,existingId);
 const newId = id(910);
 const product = await add(newId);
 assert.equal(product.id,newId);
 assert.equal(product.sku,'');
 for(const n of [930,931]){
  const zeroCode=await add(id(n),source,'Fixture instrument '+n,'0');
  assert.equal(zeroCode.id,id(n));
  assert.equal(zeroCode.sku,'0');
 }
 assert.equal(Object.hasOwn(product.source,'initial_price_minor'),false);
 assert.equal(Object.hasOwn(product.source,'initial_price_currency'),false);
 assert.equal((await add(newId)).id,newId);
 assert.equal((await one('select unit_price_minor from product_sale_prices where product_id=$1',[newId])).unit_price_minor,25000);
 assert.equal((await one('select category from product_inventory_classifications where product_id=$1',[newId])).category,'machines');
 assert.equal(await count('select count(*)::int n from inventory_lots where product_id=$1',[newId]),0);
 assert.equal(await count('select count(*)::int n from product_sale_price_events where product_id=$1',[newId]),1);
 assert.equal(await count('select count(*)::int n from product_sale_prices where product_id=$1',[MACHINE]),0);
 const pricedAudit = (await admin('select actor_id,after_data from product_entry_audit where product_id=$1',[newId])).rows;
 assert.equal(pricedAudit.length,1);
 assert.equal(pricedAudit[0].actor_id,OWNER);
 assert.deepEqual(pricedAudit[0].after_data.source,cleanSource);
 await assert.rejects(add(newId,{...source,initial_price_minor:23000}),/already been used/);
 await assert.rejects(add(newId,{...source,company:'Different brand'}),/already been used/);
 const unpricedId = id(940), linkedId = id(941);
 assert.deepEqual((await add(unpricedId,cleanSource)).source,cleanSource);
 const linkedSource = {...cleanSource,category:'consumables',machine_ids:[unpricedId],model:'FX cartridge'};
 assert.deepEqual((await add(linkedId,linkedSource,'Fixture cartridge')).source,linkedSource);
 for (const [key,details] of [[unpricedId,cleanSource],[linkedId,linkedSource]]) {
  for (const table of ['product_sale_prices','product_sale_price_events','inventory_lots']) {
   assert.equal(await count(`select count(*)::int n from ${table} where product_id=$1`,[key]),0);
  }
  assert.deepEqual(await one('select category,created_by from product_inventory_classifications where product_id=$1',[key]),
   {category:details.category,created_by:OWNER});
  const audited = (await admin('select actor_id,after_data from product_entry_audit where product_id=$1',[key])).rows;
  assert.equal(audited.length,1);
  assert.equal(audited[0].actor_id,OWNER);
  assert.deepEqual(audited[0].after_data.source,details);
 }
 // With no trusted creation event, even identical unpriced retries must reopen the catalogue.
 await assert.rejects(add(unpricedId,cleanSource),/Reopen the catalogue/);
 await assert.rejects(add(newId,cleanSource),/already been used/);
 await assert.rejects(add(unpricedId,source),/already been used/);
 assert.equal(await count('select count(*)::int n from product_entry_audit where product_id=$1',[unpricedId]),1);
 assert.equal(await count('select count(*)::int n from product_inventory_classifications where product_id=$1',[unpricedId]),1);
 const invalidId = id(911);
 for (const [patch, expected] of [
   [{category:''},/category/],[{category:'unclassified'},/category/],[{category:'review'},/category/],
   [{company:' \t '},/brand/],[{company:42},/brand/],[{company:'A'.repeat(501)},/brand/],
   [{model:'\t',specification:'  '},/model number/],[{model:false},/model number/],
   [{initial_price_minor:undefined},/selling price/],[{initial_price_minor:null},/selling price/],
   [{initial_price_minor:'0'},/selling price/],[{initial_price_minor:-1},/selling price/],
   [{initial_price_minor:0.01},/selling price/],[{initial_price_minor:9000000000000001},/selling price/],
   [{initial_price_currency:undefined},/selling price/],[{initial_price_currency:null},/selling price/],
   [{initial_price_minor:null,initial_price_currency:null},/selling price/],
   [{initial_price_currency:'GBP'},/currency/],[{reference_expiry_date:'2026-02-30'},/expiry/],
   [{reference_expiry_date:'tomorrow'},/expiry/],[{reference_batch_number:42},/batch/]
 ]) {
  await assert.rejects(add(invalidId,{...source,...patch}),expected);
  rejected++;
 }
 await assert.rejects(add(invalidId,source,' \t '),/product name/);
 await assert.rejects(admin("insert into products(id,name,sku,source) values($1,'Name only','','{}')",[invalidId]),/category/);
 await assert.rejects(admin("insert into products(id,name,sku,source) values($1,'Complete identity','',$2)",[invalidId,JSON.stringify(source)]),/selling price/);
 for (const [patch,expected] of [[{category:''},/category/],[{company:''},/brand/],[{model:''},/model number/],
  [{reference_expiry_date:'2026-02-30'},/expiry/],[{reference_batch_number:42},/batch/]]) {
  await assert.rejects(add(invalidId,{...cleanSource,...patch}),expected);
  rejected++;
 }
 await assert.rejects(add(invalidId,cleanSource,' \t '),/product name/);
 await admin("insert into products(id,name,sku,source) values($1,'Unpriced import','',$2)",[id(942),JSON.stringify(cleanSource)]);
 await assert.rejects(add(id(942),cleanSource,'Unpriced import'),/already been used/);
 assert.equal(await count('select count(*)::int n from product_sale_prices where product_id=$1',[id(942)]),0);
 await assert.rejects(applyList(),/category/);
 await admin("insert into products(id,name,sku,source) values($1,'Existing import','','{}') on conflict (id) do nothing",[MACHINE]);
 assert.equal(await count('select count(*)::int n from products where id=$1',[invalidId]),0);
 assert.equal(await count('select count(*)::int n from product_entry_audit where product_id=$1',[invalidId]),0);
 await as(ACCOUNTS);
 await assert.rejects(add(invalidId,cleanSource),/access/i);
 await admin("update staff set access=array_append(access,'records') where user_id in ($1,$2)",[SALES,ACCOUNTS]);
 await as(SALES);
 await assert.rejects(add(invalidId),/approved accounting/);
 await assert.rejects(add(invalidId,cleanSource),/approved accounting/);
 // Privileged insert covers the trigger boundary even when an import RPC bypasses RLS.
 await assert.rejects(admin("insert into products(id,name,source) values($1,'Direct records insert',$2)",[invalidId,JSON.stringify(cleanSource)]),/can add products/);
 await assert.rejects(applyList(),/can add products/);
 assert.equal(await count("select count(*)::int n from count_catalogue where code='AN-00999'"),0);
 assert.equal(await count('select count(*)::int n from products where id=$1',[invalidId]),0);
 assert.equal(await count('select count(*)::int n from product_entry_audit where product_id=$1',[invalidId]),0);
 for (const price of [0,25000]) await assert.rejects(quote(id(950),unpricedId,price),/No configured TZS price/);
 assert.equal(await count('select count(*)::int n from sales_proformas where id=$1',[id(950)]),0);
 assert.equal(await count('select count(*)::int n from sales_proforma_lines where proforma_id=$1',[id(950)]),0);
 await as(OUTSIDER);
 await assert.rejects(add(invalidId),/access/i);
 await assert.rejects(add(invalidId,cleanSource),/access/i);
 await assert.rejects(admin("insert into products(id,name,source) values($1,'Direct outsider insert',$2)",[invalidId,JSON.stringify(cleanSource)]),/access/i);
 await as(ACCOUNTS);
 await assert.rejects(add(newId),/already been used/);
 await assert.rejects(add(unpricedId,cleanSource),/already been used/);
 await admin("insert into products(id,name,source) values($1,'Direct Accounts insert',$2)",[id(945),JSON.stringify(cleanSource)]);
 assert.equal((await admin('select actor_id from product_entry_audit where product_id=$1',[id(945)])).rows[0].actor_id,ACCOUNTS);
 const accountsId = id(943);
 assert.equal((await add(accountsId,cleanSource)).id,accountsId);
 assert.equal((await one('select created_by from product_inventory_classifications where product_id=$1',[accountsId])).created_by,ACCOUNTS);
 assert.equal((await admin('select actor_id from product_entry_audit where product_id=$1',[accountsId])).rows[0].actor_id,ACCOUNTS);
 assert.equal(await count('select count(*)::int n from product_sale_prices where product_id=$1',[accountsId]),0);
 assert.equal((await one("select has_access('stock') as allowed")).allowed,false);
 await assert.rejects(one("select * from save_product_inventory_classification($1,$2,0,'furniture','Test revision')",[id(925),invalidId]),/access/i);
 const desc = await add(invalidId,{...source,category:'furniture',model:undefined,specification:'Adjustable laboratory stool',
  initial_price_currency:'USD', initial_price_minor:0,reference_batch_number:'F-42',reference_expiry_date:'2028-02-29'});
 assert.equal(desc.source.reference_batch_number,'F-42');
 assert.equal(desc.source.reference_expiry_date,'2028-02-29');
 assert.equal((await one('select updated_by,unit_price_minor from product_sale_prices where product_id=$1',[invalidId])).updated_by,ACCOUNTS);
 assert.equal(await count('select count(*)::int n from inventory_lots where product_id=$1',[invalidId]),0);
 assert.equal((await one('select unit_price_minor from product_sale_prices where product_id=$1',[invalidId])).unit_price_minor,0);
 await one("select * from set_product_sale_price($1,$2,'TZS',1,32000,'Fixture revision')",[id(912),newId]);
 await as(OWNER);
 await add(newId);
 assert.equal((await one('select unit_price_minor from product_sale_prices where product_id=$1',[newId])).unit_price_minor,32000);
 await as(ACCOUNTS);
 await one("select * from set_product_sale_price($1,$2,'TZS',0,0,'Price added after catalogue organization')",[id(944),unpricedId]);
 await as(SALES);
 assert.equal((await quote(id(950),unpricedId,0)).total_minor,0);
 console.log('PASS: priced and unpriced product/category/audit creation, machine links, no fabricated prices/history/lots, historical records, exact priced retries and unpriced collision rejection, ' +
  rejected + ' invalid field combinations, blank and literal zero stock codes, optional batch/expiry, import identity guard, owner/Accounts and record-only permissions across add_product, direct inserts and apply_product_list, and ordinary quotes reject missing prices until explicitly configured. Product audit is an observed fixture boundary; concurrent writes are not exercised by single-session PGlite.');
} finally { await db.close(); }
