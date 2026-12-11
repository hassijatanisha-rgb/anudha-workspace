import test from 'node:test';
import assert from 'node:assert/strict';
import {cases,openMainPageScenario} from './helpers/main-page-scenarios.mjs';

const products = cases.find(entry => entry.name === 'Products');
const text = value => value.replaceAll('\u00a0',' ');

test('display currencies use exact saved amounts first and round direct estimates once', async () => {
 const f = await openMainPageScenario(products,'staff');
 const price = (prices,currency) => text(f.ctx.catalogPriceText(prices,currency));
 assert.equal(price({TZS:'0',USD:'2500'},'TZS'),'TZS 0.00');
 assert.equal(price({TZS:'1234',USD:'199'},'USD'),'US$1.99');
 assert.equal(price({USD:'3650000'},'TZS'),'≈ TZS 97,836,585.60');
 assert.equal(price({EUR:'10000'},'TZS'),'≈ TZS 290,722.08');
 assert.equal(price({USD:'12345'},'EUR'),'≈ €113.82');
 assert.equal(price({TZS:'9000000000000000'},'TZS'),'TZS 90,000,000,000,000.00');
 assert.equal(price({},'TZS'),'Not priced');
 assert.equal(price({TZS:'<bad>'},'TZS'),'Unavailable');
});

test('currency switching keeps the list, permissions and open product intact without writing or reloading', async () => {
 for(const role of products.roles){
  const f = await openMainPageScenario(products,role);
  const root = f.document.querySelector('#content');
  const first = root.querySelector('[data-catalog-row]');
  const before = f.calls.length;
  const source = f.evaluate('JSON.stringify(catalogResult.rows)');
  const control = code => root.querySelector('#catalogCurrency'+code);
  assert.equal(control('TZS').getAttribute('aria-pressed'),'true');
  assert.match(root.textContent,/Unit prices before VAT/);
  assert.match(root.textContent,/Bank of Tanzania/);
  assert.match(root.textContent,/11 Dec 2026/);
  assert.equal(root.querySelectorAll('[data-catalog-price]').length,25);
  assert.equal(root.querySelector('[data-catalog-price] input'),null);
  f.evaluate('catalogShowDetail(catalogResult.rows[0])');
  const card = root.querySelector('[data-catalog-detail]');
  const amount = card.querySelector('[data-catalog-price]');
  for(const [currency,expected] of [['USD','≈ US$27.98'],['EUR','≈ €25.80'],['TZS','TZS 75,000.00']]){
   control(currency).onclick();
   assert.equal(control(currency).getAttribute('aria-pressed'),'true');
   assert.equal(root.querySelectorAll('[data-catalog-currency][aria-pressed="true"]').length,1);
   assert.equal(text(amount.textContent),expected);
   assert.equal(text(first.querySelector('[data-catalog-price]').textContent),expected);
   assert.equal(root.querySelector('[data-catalog-detail]'),card);
   assert.equal(root.querySelector('[data-catalog-row]'),first);
  }
  assert.equal(f.calls.length,before);
  assert.equal(f.evaluate('JSON.stringify(catalogResult.rows)'),source);
  control('USD').onclick();
  f.evaluate('clearCatalogInventory()');
  assert.equal(f.evaluate('catalogCurrency'),'TZS');
 }
});
