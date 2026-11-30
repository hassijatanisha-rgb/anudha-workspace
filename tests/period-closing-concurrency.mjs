// Real PostgreSQL sessions in a new temporary cluster. The server listens only on a private Unix socket.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createOrderFixture} from './helpers/order-database-fixture.mjs';

const pgModule=process.env.PG_TEST_MODULE||new URL('../../accounting-concurrency-deps/node_modules/pg/lib/index.js',import.meta.url).href;
const {default:pg}=await import(pgModule);
const dir=mkdtempSync('/tmp/anudha-close-'),data=join(dir,'data'),socket=join(dir,'socket');
const config={host:socket,port:55439,user:'fixture',database:'postgres'};
let started=false,fixture;
const sessions=[];
try{
 mkdirSync(socket,{mode:0o700});
 execFileSync('initdb',['-D',data,'-U','fixture','-A','trust','--no-locale'],{stdio:'pipe'});
 execFileSync('pg_ctl',['-D',data,'-w','-l',join(dir,'postgres.log'),'-o',`-h '' -k ${socket} -p 55439 -F`,'start'],{stdio:'pipe'});started=true;
 const adapter=join(dir,'adapter.mjs');
 writeFileSync(adapter,`import pg from ${JSON.stringify(pgModule)};
 export class PGlite{
  constructor(){this.client=new pg.Client(${JSON.stringify(config)});this.ready=this.client.connect();}
  async query(sql,args=[]){await this.ready;return this.client.query(sql,args);}
  async exec(sql){return this.query(sql);}
  async close(){await this.client.end();}
 }`);
 process.env.PGLITE_MODULE=pathToFileURL(adapter).href;
 fixture=await createOrderFixture({extraMigrations:['202610160096_financial_import.sql','202611300170_period_closing.sql']});
 const {OWNER,ACCOUNTS,id}=fixture;
 async function connect(name,actor){
  const c=new pg.Client({...config,application_name:name});await c.connect();sessions.push(c);
  await c.query("set statement_timeout='15s';set lock_timeout='10s';set role authenticated");
  await c.query("select set_config('test.actor',$1,false)",[actor]);return c;
 }
 const a=await connect('close-first',OWNER),b=await connect('post-second',ACCOUNTS),c=await connect('close-retry',OWNER);
 const blocked=async name=>{
  for(let n=0;n<160;n++){
   const check=await fixture.admin('select exists(select 1 from pg_stat_activity where application_name=$1 and wait_event_type=\'Lock\') waiting',[name]);
   if(check.rows[0].waiting)return;
   await delay(25);
  }
  throw Error(name+' did not enter a database lock wait');
 };
 const outcome=promise=>promise.then(result=>({result}),error=>({error}));
 const journal=key=>['select * from post_manual_journal($1,$2,$3,$4)',[id(key),'2023-06-15','Racing source journal',JSON.stringify([
  {account_id:'a0000000-0000-4000-8000-000000001200',debit_minor:'310',credit_minor:'0'},
  {account_id:'a0000000-0000-4000-8000-000000004000',debit_minor:'0',credit_minor:'310'}])]];
 const preview=async()=>(await a.query("select preview_period_close('2022-07-01','2023-06-30') p")).rows[0].p;
 const close=(key,p)=>['select post_period_close($1,$2,$3,$4,$5) v',[id(key),'2022-07-01','2023-06-30',p,'Reviewed financial statements']];
 await b.query(...journal(89901));const earlier=await preview();
 await b.query('begin');await b.query(...journal(89902));const stale=outcome(a.query(...close(89903,earlier)));
 await blocked('close-first');await b.query('commit');assert.match((await stale).error.message,/changed since the preview/);
 const reviewed=await preview();assert.equal(reviewed.profit_minor,'620');
 await a.query('begin');const posted=(await a.query(...close(89904,reviewed))).rows[0].v;
 const conflicting=outcome(b.query(...journal(89905))),retry=outcome(c.query(...close(89904,reviewed)));
 await blocked('post-second');await blocked('close-retry');await a.query('commit');
 assert.match((await conflicting).error.message,/locked/);assert.deepEqual((await retry).result.rows[0].v,posted);
 await assert.rejects(c.query(...close(89906,reviewed)),/next fiscal period/);
 assert.equal((await c.query('select count(*)::int n from acc_period_closes')).rows[0].n,1);
 assert.equal((await c.query('select count(*)::int n from acc_journal_entries')).rows[0].n,3);
 console.log('PASS: concurrent posting-before-close rejects stale review, close-before-post prevents backdate, exact concurrent retry returns the same voucher and distinct retry cannot double-close');
}finally{
 await Promise.allSettled(sessions.map(c=>c.end()));
 if(fixture)await fixture.db.close();
 if(started)execFileSync('pg_ctl',['-D',data,'-m','immediate','-w','stop'],{stdio:'pipe'});
 rmSync(dir,{recursive:true,force:true});
}
