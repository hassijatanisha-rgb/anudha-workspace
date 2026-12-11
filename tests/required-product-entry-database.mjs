// Run against synthetic inventory only. Existing products deliberately lack the new fields.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const f = await createOrderFixture();
const {db, id, OWNER, SALES, ACCOUNTS, OUTSIDER, MACHINE, as, one, load, admin} = f;
const source = {origin:'manual', category:'machines', company:'Fixture Instruments', model:'FX-2',
 initial_price_currency:'TZS', initial_price_minor:25000};
const add = (key, data = source, name = 'Fixture instrument', sku = '') =>
 one('select * from public.add_product($1,$2,$3,$4)', [key, name, sku, JSON.stringify(data)]);
const migration = name => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
const count = async (sql, params) => (await admin(sql,params)).rows[0].n;
let rejected = 0;
try {
 await db.exec('reset role');
 await db.exec("alter table products add column sku text default '', add column source jsonb default '{}'::jsonb");
 const furniture = migration('202609300048_apply_product_list.sql').split('create function public.apply_product_list')[0];
 await db.exec(furniture + '\ncommit;');
 const stockWriter = migration('202610050060_department_heads_and_access.sql').match(/CREATE OR REPLACE FUNCTION public\.save_product_inventory_classification[\s\S]*?\$function\$;/i)[0];
 assert.match(stockWriter,/require_access\('stock'\)/);
 await db.exec(stockWriter);
 for (const file of ['202610200116_customer_contracts.sql','202610200117_proforma_commercial_terms.sql',
   '202610200119_product_pricing_control.sql','202612070172_required_product_entry.sql']) await load(file);
 await db.exec('set role authenticated');
 await as(OWNER);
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
 await assert.rejects(add(newId,{...source,initial_price_minor:23000}),/already been used/);
 await assert.rejects(add(newId,{...source,company:'Different brand'}),/already been used/);
 const invalidId = id(911);
 for (const [patch, expected] of [
   [{category:''},/category/],[{category:'unclassified'},/category/],[{category:'review'},/category/],
   [{company:' \t '},/brand/],[{company:42},/brand/],[{company:'A'.repeat(501)},/brand/],
   [{model:'\t',specification:'  '},/model number/],[{model:false},/model number/],
   [{initial_price_minor:undefined},/selling price/],[{initial_price_minor:null},/selling price/],
   [{initial_price_minor:'0'},/selling price/],[{initial_price_minor:-1},/selling price/],
   [{initial_price_minor:0.01},/selling price/],[{initial_price_minor:9000000000000001},/selling price/],
   [{initial_price_currency:'GBP'},/currency/],[{reference_expiry_date:'2026-02-30'},/expiry/],
   [{reference_expiry_date:'tomorrow'},/expiry/],[{reference_batch_number:42},/batch/]
 ]) {
  await assert.rejects(add(invalidId,{...source,...patch}),expected);
  rejected++;
 }
 await assert.rejects(add(invalidId,source,' \t '),/product name/);
 await assert.rejects(admin("insert into products(id,name,sku,source) values($1,'Name only','','{}')",[invalidId]),/category/);
 await assert.rejects(admin("insert into products(id,name,sku,source) values($1,'Complete identity','',$2)",[invalidId,JSON.stringify(source)]),/selling price/);
 const cleanSource = {...source};
 delete cleanSource.initial_price_minor;
 delete cleanSource.initial_price_currency;
 await assert.rejects(admin("insert into products(id,name,sku,source) values($1,'Unpriced','',$2)",[invalidId,JSON.stringify(cleanSource)]),/selling price/);
 await admin("insert into products(id,name,sku,source) values($1,'Existing import','','{}') on conflict (id) do nothing",[MACHINE]);
 assert.equal(await count('select count(*)::int n from products where id=$1',[invalidId]),0);
 await admin("update staff set access=array_append(access,'records') where user_id in ($1,$2)",[SALES,ACCOUNTS]);
 await as(SALES);
 await assert.rejects(add(invalidId),/approved accounting/);
 await as(OUTSIDER);
 await assert.rejects(add(invalidId),/access/i);
 await as(ACCOUNTS);
 await assert.rejects(add(newId),/already been used/);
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
 console.log('PASS: atomic product, category and price creation, historical records, exact and conflicting retries, ' +
  rejected + ' invalid field combinations, blank and literal zero stock codes, optional batch/expiry, import guard, owner/Accounts and record-only permissions.');
} finally { await db.close(); }
