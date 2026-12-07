import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {cases,openMainPageScenario} from './helpers/main-page-scenarios.mjs';
import {landingHead,landingSnapshot,installLandingValueReflection,shellScripts,shellBootstrapScript,shellBootstrapSource,axeScript} from './helpers/landing-snapshot.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const index=read('index.src.html').toString();
const origin='http://localhost';
const enabled=process.env.STAFF_LAYOUT_BROWSER_QA==='1';

// Scrollable registers can extend past their clipping viewport. Their controls
// remain reachable by horizontal scrolling. A whole-page scrollbar is a fault.
function measureLayout(){
 const controls=[...document.querySelectorAll('button,a.button,summary,[role="button"]')].filter(el=>
  el.checkVisibility({visibilityProperty:true,opacityProperty:true,contentVisibilityAuto:true})&&el.getBoundingClientRect().width>1
 );
 const issues=new Set();
 const label=el=>[el.id?'#'+el.id:el.classList[0]||el.tagName.toLowerCase(),(el.innerText||el.ariaLabel||'').trim().replace(/\s+/g,' ').slice(0,48)].join(' ');
 const root=document.documentElement;
 if(root.scrollWidth>innerWidth+1)issues.add('page width '+root.scrollWidth);
 const siblings=new Map();
 for(const el of controls){
  const box=el.getBoundingClientRect();
  let scrollable=false;
  for(let ancestor=el.parentElement;ancestor;ancestor=ancestor.parentElement){
   const overflow=getComputedStyle(ancestor).overflowX;
   if((overflow==='auto'||overflow==='scroll')&&ancestor.scrollWidth>ancestor.clientWidth+1){
    scrollable=true;
    break;
   }
   if(overflow==='hidden'||overflow==='clip'){
    const clip=ancestor.getBoundingClientRect();
    if(box.left<clip.left-2||box.right>clip.right+2)issues.add('control clipped by '+ancestor.tagName.toLowerCase()+' '+label(el));
   }
  }
  if(!scrollable&&(box.left < -2||box.right>innerWidth+2))issues.add('control outside viewport '+label(el));
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  for(let node;node=walker.nextNode();){
   const parent=node.parentElement;
   if(!node.textContent.trim()||parent.closest('svg,[aria-hidden="true"]')||!parent.checkVisibility({visibilityProperty:true}))continue;
   if(parent.getBoundingClientRect().width<=1.5&&getComputedStyle(parent).clipPath!=='none')continue;
   // A notification badge straddles the outside corner of its button. Its own
   // bounds contain its count, while an icon-only button's clipped name stays accessible.
   const labelBox=parent.closest('.bell-count')?.getBoundingClientRect()||box;
   const range=document.createRange();range.selectNodeContents(node);
   for(const rect of range.getClientRects())if(rect.width>1&&rect.height>1&&
    (rect.left<labelBox.left-2||rect.right>labelBox.right+2||rect.top<labelBox.top-2||rect.bottom>labelBox.bottom+2)){
    issues.add('label outside control '+label(el));break;
   }
  }
  for(const other of siblings.get(el.parentElement)||[]){
   if(getComputedStyle(el).position==='fixed'||getComputedStyle(other).position==='fixed')continue;
   const prev=other.getBoundingClientRect();
   if(Math.min(box.right,prev.right)-Math.max(box.left,prev.left)>2&&Math.min(box.bottom,prev.bottom)-Math.max(box.top,prev.top)>2)
    issues.add('overlap '+label(other)+' / '+label(el));
  }
  if(!siblings.has(el.parentElement))siblings.set(el.parentElement,[]);
  siblings.get(el.parentElement).push(el);
 }
 return {count:controls.length,issues:[...issues]};
}

test('staff workspace buttons fit their labels, share rows without overlap and preserve viewport width', {skip:!enabled&&'Set STAFF_LAYOUT_BROWSER_QA=1 with local Playwright and Chromium',timeout:300000},async t=>{
 const module=process.env.PLAYWRIGHT_MODULE||resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs');
 const {chromium}=await import(pathToFileURL(module).href);
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 const assets=new Map(landingHead(index).styles.map(({href})=>[href.split('?')[0],read(href.split('?')[0].slice('/source/'.length))]));
 for(const file of shellScripts)assets.set(file,read(file.slice('/source/'.length)));
 assets.set(shellBootstrapScript,shellBootstrapSource);
 assets.set('/assets/anudha-logo.svg',read('assets/anudha-logo.svg'));
 let html='';
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname===axeScript)return route.fulfill({contentType:'application/javascript',body:''});
  const body=assets.get(url.pathname);
  if(!body)return route.abort();
  const contentType=url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.svg')?'image/svg+xml':'application/javascript';
  return route.fulfill({contentType,body});
 });
 let states=0,buttons=0,roleVariants=0;
 const failures=new Map();
 async function check(name,state){
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const result=await page.evaluate(measureLayout);
  buttons+=result.count;states++;
  for(const issue of result.issues){
   const key=name+' / '+issue;
   if(!failures.has(key))failures.set(key,new Set());
   failures.get(key).add(state);
  }
 }
 for(const entry of cases)for(const role of entry.roles){
  roleVariants++;
  const fixture=await openMainPageScenario(entry,role,f=>installLandingValueReflection(f.document));
  html=landingSnapshot(fixture.document,index);
  await page.goto(origin,{waitUntil:'load'});
  await page.waitForSelector('html[data-landing-shell-ready="true"]',{state:'attached'});
  const details=page.locator('#content details');
  for(const [width,scale] of [[320,1],[320,1.3],[390,1],[390,1.3],[768,1],[1280,1],[1280,1.3]]){
   await page.setViewportSize({width,height:844});
   await page.evaluate(scale=>{document.documentElement.style.zoom=scale;},scale);
   for(const expanded of [false,true]){
    await details.evaluateAll((elements,open)=>{for(const el of elements)el.open=open;},expanded);
    await check(entry.name+' ('+role+')',width+(scale===1?'':' extra-large')+(expanded?' open':''));
   }
   if(entry.name==='Products'&&width<=390&&role==='owner'){
    const menu=page.locator('#workspaceMenuToggle');
    await menu.focus();await menu.press('Enter');
    await page.waitForFunction(()=>document.activeElement.matches('#nav .nav-group-toggle'));
    const groups=page.locator('#nav .nav-group-toggle:visible');
    for(const group of await groups.all()){
     await group.press('Enter');
     await check('Navigation '+await group.innerText(),width+(scale===1?'':' extra-large'));
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.id==='workspaceMenuToggle');
   }
  }
 }
 t.diagnostic(cases.length+' screen variants, '+roleVariants+' role/screen combinations, '+states+' layout states and '+buttons+' button observations');
 assert.deepEqual([...failures].map(([issue,widths])=>issue+' at '+[...widths].join(', ')),[]);
});
