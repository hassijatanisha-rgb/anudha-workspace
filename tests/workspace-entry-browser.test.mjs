import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const enabled=process.env.PERSONAL_BROWSER_QA==='1';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const acceptance=(name,fn)=>test(name,{skip:!enabled&&'Set PERSONAL_BROWSER_QA=1 with local Playwright and Chrome'},fn);
let browser;
test.before(async()=>{
 if(!enabled)return;
 const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
 browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
});
test.after(async()=>{await browser?.close();});
async function fixture(t){
 const page=await browser.newPage({viewport:{width:390,height:844}});t.after(()=>page.close());
 await page.route('**/*',route=>route.request().url()==='http://fixture.invalid/'?route.fulfill({contentType:'text/html',body:'<nav id="nav" hidden><button data-view="books" data-workspace-section="overview" aria-current="page">Accounting</button></nav><main id="content"></main><div id="notice"></div>'}):route.abort());
 await page.goto('http://fixture.invalid/');
 await page.evaluate(()=>{
  window.$=selector=>document.querySelector(selector);window.esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  window.message=text=>$('#notice').textContent=text;window.run=async action=>{try{await action();}catch(error){message(error.message);}};
 });
 return page;
}
acceptance('rejected employee credentials retain a generic recovery path and password manager purposes',async t=>{
 const page=await fixture(t);
 await page.addScriptTag({content:read('employee-login.js')});
 await page.addScriptTag({content:read('app.js').split('\n').find(line=>line.startsWith('function login()'))});
 await page.evaluate(()=>{window.clear=()=>{};window.client={auth:{signInWithPassword:async()=>({error:{message:'Invalid login credentials'}})}};login();});
 assert.equal(await page.getByLabel('Employee ID or work email').getAttribute('autocomplete'),'username');
 assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('autocomplete'),'current-password');
 await page.getByLabel('Employee ID or work email').fill('test.employee');await page.getByLabel('Password',{exact:true}).fill('test-only');
 await page.getByRole('button',{name:'Sign in'}).click();assert.match(await page.locator('#notice').innerText(),/administrator for a password reset/);
});
for(const mode of ['verify','setup'])acceptance('rejected '+mode+' authenticator code is selected and described by an inline error',async t=>{
 const page=await fixture(t);await page.addScriptTag({content:read('client-rules.js')});await page.addScriptTag({content:read('two-step.js')});
 await page.evaluate(async mode=>{
  window.client={auth:{mfa:{listFactors:async()=>({data:{totp:[{id:'fixture',status:'verified'}]}}),enroll:async()=>({data:{id:'fixture',totp:{qr_code:'data:image/svg+xml,%3Csvg/%3E',secret:'FAKE'}}}),challengeAndVerify:async()=>({error:{message:'Invalid TOTP code'}})}}};
  if(mode==='verify')showTwoStepPrompt(()=>{});else await startTwoStepSetup($('#content'),()=>{});
 },mode);
 const code=page.getByRole('textbox',{name:'6-digit code'});await code.fill('012345');await page.getByRole('button',{name:mode==='verify'?'Continue':'Confirm',exact:true}).click();
 assert.deepEqual(await code.evaluate(node=>[node===document.activeElement,node.selectionStart,node.selectionEnd,node.getAttribute('aria-invalid')]),[true,0,6,'true']);
 const errorId=await code.getAttribute('aria-describedby');assert.match(await page.locator('#'+errorId).innerText(),/incorrect or has expired/);
 await page.keyboard.type('654321');assert.equal(await code.inputValue(),'654321');assert.equal(await code.getAttribute('aria-invalid'),null);
});
acceptance('tab titles follow viewed invoices, omit customer names and clear the reference on denied navigation and sign-out',async t=>{
 const page=await fixture(t);await page.addScriptTag({content:read('ui-page-header.js')});
 await page.evaluate(()=>{
  $('#nav').hidden=false;installWorkspaceHeaderScroll();
  window.renderFixture=()=>{$('#content').innerHTML='<h1>'+({ '#one':'Invoice INV-2026-000001','#two':'Invoice INV-2026-000002','#customer':'Fictional Private Customer'}[location.hash]||'Accounting')+'</h1>';};
  window.addEventListener('popstate',renderFixture);history.replaceState({},'','#one');renderFixture();
 });
 await page.waitForFunction(()=>document.title.includes('000001'));await page.evaluate(()=>{history.pushState({},'','#two');renderFixture();});
 await page.waitForFunction(()=>document.title.includes('000002'));await page.goBack();await page.waitForFunction(()=>document.title.includes('000001'));
 await page.goForward();await page.waitForFunction(()=>document.title.includes('000002'));await page.evaluate(()=>clearWorkspaceRecordTitle());
 assert.equal(await page.title(),'Accounting · Anudha ERP');
 await page.evaluate(()=>{location.hash='customer';renderFixture();});await page.waitForTimeout(0);assert.equal(await page.title(),'Accounting · Anudha ERP');
 await page.evaluate(()=>{$('#nav').hidden=true;$('#content').innerHTML='<form id="login"><h1>Welcome back</h1></form>';});await page.waitForFunction(()=>document.title==='Sign in · Anudha ERP');
});
acceptance('financial guidance exposes the access requirement and launches only on the opened reports page',async t=>{
 const page=await fixture(t);await page.addScriptTag({content:read('ui-page-header.js')});await page.addScriptTag({content:read('how-to-use.js')});
 await page.evaluate(()=>{
  window.me={user_id:'test',role:'staff'};window.view='guide';window.booksSection='overview';window.workspaceNavigationContext=()=>({current:()=>true});
  window.openAccountingSection=async section=>{if(window.allowRoute){window.view='books';window.booksSection=section;$('#content').innerHTML='<h1>Financial reports</h1>';}};
  $('#nav').hidden=false;$('#nav button').hidden=true;guide();
 });
 const topic=page.locator('details').filter({has:page.getByText('See the financial reports',{exact:true})});await topic.locator('summary').click();
 assert.match(await topic.innerText(),/requires access to Accounting/);assert.equal(await topic.getByRole('button').count(),0);
 await page.evaluate(()=>{$('#nav button').hidden=false;guide();});await topic.locator('summary').click();await topic.getByRole('button').click();
 assert.equal(await page.locator('#howToWalk').count(),0);await page.evaluate(()=>window.allowRoute=true);await topic.getByRole('button').click();await page.locator('#howToWalk').waitFor();
 assert.equal(await page.getByRole('heading',{name:'Financial reports',exact:true}).count(),1);
});
