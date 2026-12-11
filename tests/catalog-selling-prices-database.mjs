import assert from 'node:assert/strict';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const {db,load,as,one,admin,id,OWNER,OUTSIDER,MACHINE,REAGENT}=await createOrderFixture({
 extraMigrations:['202610200116_customer_contracts.sql','202610200117_proforma_commercial_terms.sql',
  '202610200119_product_pricing_control.sql','202609230017_product_detail_review.sql']
});
const migration='202612110178_catalog_selling_prices.sql';
const page=async(product=null)=>(await one("select catalog_page('','all','','name',0,null,$1) as result",[product])).result;
const prices=async product=>(await one('select catalog_selling_prices($1) as result',[product])).result;
const grantState=()=>one(`select p.oid,p.proacl,p.prosecdef,p.provolatile,p.proconfig,
 (select relacl from pg_class where oid='product_sale_prices'::regclass) as price_acl,
 (select relacl from pg_class where oid='product_sale_price_events'::regclass) as history_acl
 from pg_proc p where p.oid='catalog_page(text,text,text,text,integer,uuid,uuid)'::regprocedure`);
try{
 await db.exec('reset role');
 await db.exec(`alter table products add column sku text default '',add column source jsonb default '{}';
 alter table products enable row level security;
 create policy products_read on products for select to authenticated using((select inventory_active_staff()));
 grant select on products to authenticated;
 update products set source='{"company":"Maker","specification":"Model","sale_status":"active","tax_basis_points":1800}' where id='${MACHINE}';`);
 for(const name of ['202609280032_product_machine_links.sql','202610290126_catalog_page.sql','202612100176_optional_catalog_stock_code.sql'])await load(name);
 await assert.rejects(load(migration),/Expected the catalogue function from migration 177/);
 await db.exec('rollback');
 assert.equal((await one("select to_regprocedure('catalog_selling_prices(uuid)') as f")).f,null);
 await load('202612110177_optional_catalog_lot_rules.sql');
 const previous=await grantState();
 await load(migration);
 await load(migration);
 assert.deepEqual(await grantState(),previous);
 await db.exec('set role authenticated');
 await as(OWNER);
 const setPrice=(request,currency,amount,version=0)=>one(
  "select * from set_product_sale_price($1,$2,$3,$4,$5,'Private pricing note')",
  [id(request),MACHINE,currency,version,amount]);
 await setPrice(920,'TZS',1200000);
 await setPrice(921,'USD',0);
 await setPrice(922,'EUR','8999999999999999');
 const expected={TZS:'1200000',USD:'0',EUR:'8999999999999999'};
 await as(OUTSIDER); // Active, with leads access only.
 assert.equal((await one('select count(*)::int n from product_sale_prices')).n,0);
 assert.equal((await one('select count(*)::int n from product_sale_price_events')).n,0);
 await assert.rejects(db.query('select * from catalog_price_private.current_prices'),/permission denied/);
 await assert.rejects(setPrice(923,'USD',100,1),/Only the owner or approved accounting/);
 const list=await page(),machine=list.rows.find(row=>row.id===MACHINE);
 assert.deepEqual(machine.selling_prices,expected);
 assert.deepEqual(list.rows.find(row=>row.id===REAGENT).selling_prices,{});
 assert.deepEqual((await page(MACHINE)).rows[0].selling_prices,expected);
 assert.deepEqual(await prices(MACHINE),expected);
 assert.doesNotMatch(JSON.stringify(list),/Private pricing note|updated_by|updated_at|actor_user_id|cost_minor/);
 assert.equal((await one("select catalog_page('','review') as result")).result.rows.some(row=>row.id===MACHINE),false);
 await as(OWNER);
 await setPrice(924,'TZS',1234567,1);
 await as(OUTSIDER);
 assert.deepEqual((await page(MACHINE)).rows[0].selling_prices,{...expected,TZS:'1234567'});
 await admin('update products set deleted_at=now() where id=$1',[MACHINE]);
 assert.equal((await page(MACHINE)).total,0);
 assert.deepEqual(await prices(MACHINE),{});
 await admin('update products set deleted_at=null where id=$1',[MACHINE]);
 await admin(`create policy hidden_product on products as restrictive for select to authenticated using(id<>'${MACHINE}')`);
 assert.equal((await page(MACHINE)).total,0);
 assert.deepEqual(await prices(MACHINE),{});
 await admin('drop policy hidden_product on products');
 await admin('update staff set active=false where user_id=$1',[OUTSIDER]);
 await assert.rejects(page(),/Active staff/);
 assert.deepEqual(await prices(MACHINE),{});
 await as(OWNER);
 await admin(`create or replace function auth.jwt() returns jsonb language sql stable as $$select '{"aal":"aal1"}'::jsonb$$`);
 await assert.rejects(page(),/Active staff/);
 assert.deepEqual(await prices(MACHINE),{});
 await db.exec('reset role;set role anon');
 await assert.rejects(page(),/permission denied/);
 await assert.rejects(prices(MACHINE),/permission denied/);
 console.log('PASS: catalog migrations 177 and 178, current before-VAT prices, absence, zero, exact large amounts, staff access, RLS, archive and MFA gates.');
}finally{await db.close();}
