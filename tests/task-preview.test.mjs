import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {dom} from './helpers/dom-identity.mjs';

const source=readFileSync(new URL('../task-preview.js',import.meta.url),'utf8');
const flush=()=>new Promise(setImmediate);
function fixture(load=async()=>[['Details','Instructions <img src=x>']]){
 const document=dom(),proto=Object.getPrototypeOf(document.body),window={events:{}},timers=new Map(),reads=[],observers=[];let time=0,sequence=0;
 Object.defineProperty(proto,'id',{get(){return this.attrs.id;},set(value){this.attrs.id=value;}});
 Object.defineProperty(proto,'style',{get(){return this._style??={};}});
 proto.removeAttribute=function(key){delete this.attrs[key];};
 proto.getBoundingClientRect=()=>({left:20,right:260,top:20,bottom:64,width:240,height:100});
 const listen=function(type,fn,options={}){(this.events[type]??=[]).push({fn,signal:options.signal});};
 proto.addEventListener=listen;document.events={};document.addEventListener=listen;window.addEventListener=listen;
 document.body.innerHTML='<section><article data-task="task"><button data-subject aria-describedby="existing-help"><strong>Task subject</strong></button></article></section>';
 const root=document.querySelector('section'),subject=document.querySelector('[data-subject]'),title=subject.querySelector('strong');
 const ctx=vm.createContext({document,window,AbortController,crypto:{randomUUID:()=> 'fixture'},innerWidth:390,innerHeight:800,
  setTimeout(fn,delay){const id=++sequence;timers.set(id,{fn,at:time+delay});return id;},clearTimeout:id=>timers.delete(id),
  MutationObserver:class{constructor(fn){this.fn=fn;observers.push(this);}observe(){this.active=true;}disconnect(){this.active=false;}}
 });vm.runInContext(source,ctx);
 ctx.bindTaskPreview(root,{subjectSelector:'[data-subject]',current:()=>true,rowFor:control=>control.closest('[data-task]')?.dataset.task,load:id=>{reads.push(id);return load(id);}});
 function fire(target,type,extra={}){
  const event={target:title,pointerType:'mouse',defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.immediateStopped=true;},...extra};
  for(const {fn,signal}of [...(target.events[type]||[])]){if(!signal?.aborted)fn(event);if(event.immediateStopped)break;}return event;
 }
 function advance(elapsed){const end=time+elapsed;for(;;){const next=[...timers].filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;time=next[1].at;timers.delete(next[0]);next[1].fn();}time=end;}
 return {document,root,subject,title,reads,observers,fire,advance,panel:()=>root.querySelector('[role="tooltip"]')};
}

test('hover waits before reading and inserts preview text without interpreting HTML',async()=>{
 const f=fixture();f.fire(f.root,'pointerover');f.advance(259);await flush();assert.equal(f.panel(),null);assert.equal(f.reads.length,0);
 f.advance(1);assert.equal(f.panel().textContent,'Loading preview…');await flush();assert.deepEqual(f.reads,['task']);
 assert.equal(f.panel().querySelector('dd').textContent,'Instructions <img src=x>');assert.equal(f.panel().querySelector('img'),null);
});

test('leaving the subject before the hover delay cancels the read',async()=>{
 const f=fixture();f.fire(f.root,'pointerover');f.advance(100);f.fire(f.root,'pointerout',{relatedTarget:f.document.body});f.advance(1000);await flush();
 assert.equal(f.panel(),null);assert.equal(f.reads.length,0);
});

test('moving into the preview keeps it readable until the pointer leaves both surfaces',async()=>{
 const f=fixture();f.fire(f.root,'pointerover');f.advance(260);await flush();const panel=f.panel();assert.ok(panel);
 f.fire(f.root,'pointerout',{relatedTarget:panel});f.fire(f.root,'pointerover',{target:panel});f.advance(1000);
 assert.equal(f.panel(),panel);assert.deepEqual(f.reads,['task']);
 f.fire(f.root,'pointerout',{target:panel,relatedTarget:f.document.body});f.advance(139);assert.equal(f.panel(),panel);
 f.advance(1);assert.equal(f.panel(),null);assert.equal(f.subject.getAttribute('aria-describedby'),'existing-help');
});

test('keyboard focus bypasses pending hover delay and Escape restores existing descriptions',async()=>{
 const f=fixture();f.fire(f.root,'pointerover');f.fire(f.root,'focusin');assert.ok(f.panel());await flush();f.advance(1000);await flush();
 assert.deepEqual(f.reads,['task']);assert.equal(f.subject.getAttribute('aria-describedby'),'existing-help task-preview-fixture');
 f.fire(f.document,'keydown',{key:'Escape'});assert.equal(f.panel(),null);assert.equal(f.subject.getAttribute('aria-describedby'),'existing-help');assert.equal(f.observers.every(observer=>!observer.active),true);
});

test('a closed preview cannot return when its asynchronous read completes',async()=>{
 let finish;const f=fixture(()=>new Promise(resolve=>{finish=resolve;}));f.fire(f.root,'focusin');await flush();const old=f.panel();
 f.fire(f.document,'keydown',{key:'Escape'});finish([['Details','Late private response']]);await flush();
 assert.equal(f.panel(),null);assert.equal(old.isConnected,false);assert.doesNotMatch(f.root.textContent,/Late private response/);assert.equal(f.subject.getAttribute('aria-describedby'),'existing-help');
});

test('touch pointer hover does not create a preview or read task data',async()=>{
 const f=fixture();f.fire(f.root,'pointerover',{pointerType:'touch'});f.advance(1000);await flush();assert.equal(f.panel(),null);assert.equal(f.reads.length,0);
});

test('clicking the subject closes its preview without preventing the record action',async()=>{
 const f=fixture();let opened=0;f.root.addEventListener('click',event=>{if(event.target.closest('[data-subject]')&&!event.defaultPrevented)opened++;});
 f.fire(f.root,'focusin');await flush();assert.ok(f.panel());const event=f.fire(f.root,'click');
 assert.equal(f.panel(),null);assert.equal(opened,1);assert.equal(event.defaultPrevented,false);assert.equal(event.stopped,undefined);assert.equal(event.immediateStopped,undefined);
});
