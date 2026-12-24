import test from 'node:test';
import assert from 'node:assert/strict';
import { NetlifyDB } from '@netlify/database-dev';
import { getDatabase } from '@netlify/database';
import { makeHandler } from '../netlify/functions/lib/accounts.mjs';
import { postgresRepo } from '../netlify/functions/lib/postgres.mjs';

const origin='https://game.example';
const progress=(earned=0,money=25)=>({version:2,mode:'hard',money,earned,elapsed:60,selected:0,
 rooms:Array.from({length:13},(_,i)=>({unlocked:i===0,level:1,employees:i===0?1:0,computer:0,desk:0,decor:0})),
 savedAt:Date.now(),boostUntil:0,rewardCooldownUntil:0});
test('leaderboard: authenticated UTC periods, saved earnings, atomic conflicts, rebase and pagination',async()=>{
 const db=new NetlifyDB({logger:()=>{}});
 const connectionString=await db.start();
 await db.applyMigrations(new URL('../netlify/database/migrations',import.meta.url).pathname);
 const client=getDatabase({connectionString});
 const handle=makeHandler(postgresRepo(client));
 const api=async(body,cookie='')=>{
  const resp=await handle(new Request(origin+'/api/account',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},body:JSON.stringify(body)}),{ip:'127.0.0.1'});
  return {status:resp.status,data:await resp.json(),cookie:resp.headers.get('set-cookie')?.split(';')[0]};
 };
 const save=(a,revision,p,scoreMode='normal')=>api({op:'save',session:a.data.session,revision,progress:p,scoreMode},a.cookie);
 const board=(a,period='daily',page=0)=>api({op:'leaderboard',session:a.data.session,period,page},a.cookie);
 const age=key=>db.query("UPDATE pixel_accounts SET saved_at=NOW()-INTERVAL '60 seconds' WHERE username_key=$1",[key]);
 try{
  const a=await api({op:'signup',name:'Office_A',password:'password-office-a'});
  const b=await api({op:'signup',name:'Office_B',password:'password-office-b'});
  assert.equal(a.status,201);assert.equal(b.status,201);
  assert.equal((await api({op:'leaderboard',period:'daily',page:0})).status,401);
  assert.equal((await board(a,'invalid')).status,400);
  assert.equal((await board(a,'daily',-1)).status,400);
  assert.equal((await api({op:'leaderboard',session:a.data.session,period:'daily',page:0},b.cookie)).status,401);
  // A first saved balance/earned lifetime is a baseline, not a score.
  assert.equal((await save(a,0,progress(100000,100000))).status,200);
  assert.equal((await save(b,0,progress())).status,200);
  let d=await board(a);assert.equal(d.status,200,JSON.stringify(d));assert.equal(d.data.me.earned,0);
  await age('office_a');await age('office_b');
  assert.equal((await save(a,1,progress(100040,10))).status,200);
  assert.equal((await save(a,1,progress(100040,10))).status,409);
  assert.equal((await save(b,1,progress(55,80))).status,200);
  d=await board(a);
  assert.deepEqual(d.data.rows.map(({name,earned,rank})=>({name,earned,rank})),[{name:'Office_B',earned:55,rank:1},{name:'Office_A',earned:40,rank:2}]);
  assert.equal(d.data.me.rank,2);assert.equal(d.data.rows[1].mine,true);
  assert.deepEqual(Object.keys(d.data.rows[0]).sort(),['earned','mine','name','rank']);
  // Imported historical money cannot be scored; reset preserves already accumulated daily points.
  await age('office_a');assert.equal((await save(a,2,progress(900000000,100),'rebase')).status,200);
  assert.equal((await board(a)).data.me.earned,40);
  assert.equal((await save(a,3,progress(0,25),'rebase')).status,200);
  await age('office_a');assert.equal((await save(a,4,progress(20,10))).status,200);
  assert.equal((await board(a)).data.me.earned,60);
  // Unrealistic client-submitted earnings get bounded rather than dominate ranking.
  await age('office_b');assert.equal((await save(b,2,progress(1e15,100))).status,200);
  const capped=(await board(b)).data.me.earned;assert.ok(capped>=55&&capped<200,JSON.stringify(capped));
  // Inject old local-test scores on known UTC period dates independently.
  const now=new Date();const today=now.toISOString().slice(0,10);
  const monday=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-((now.getUTCDay()+6)%7)));
  const month=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const days=[new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-1)),new Date(monday.getTime()-86400000),new Date(month.getTime()-86400000)];
  const fixture=new Map();for(const day of days){const key=day.toISOString().slice(0,10);fixture.set(key,(fixture.get(key)||0)+100);}
  for(const [day,earned] of fixture) await db.query("INSERT INTO pixel_leaderboard_daily(username_key,score_day,earned) VALUES('office_a',$1::date,$2) ON CONFLICT(username_key,score_day) DO UPDATE SET earned=pixel_leaderboard_daily.earned+EXCLUDED.earned",[day,earned]);
  for(const [period,start] of [['daily',today],['weekly',monday.toISOString().slice(0,10)],['monthly',month.toISOString().slice(0,10)]]){
   const result=await board(a,period);
   const expected=60+[...fixture].filter(([day])=>day>=start&&day<=today).reduce((sum,[,earned])=>sum+earned,0);
   assert.equal(result.status,200);assert.equal(result.data.periodStart,start);assert.equal(result.data.me.earned,expected);
  }
  // Zero-score accounts still appear, and ranks extend beyond one page.
  for(let i=0;i<27;i++)await db.query("INSERT INTO pixel_accounts(username_key,display_name,password_hash) VALUES($1,$2,'unused-test-hash')",['zero_'+i,'Zero_'+i]);
  const p0=(await board(a)).data,p1=(await board(a,'daily',1)).data;
  assert.equal(p0.total,29);assert.equal(p0.rows.length,25);assert.equal(p1.rows.length,4);
  assert.equal(p1.rows[0].rank,26);assert.equal(p1.me.earned,60);
  assert.equal(p1.rows[0].earned,0);
 }finally{await client.pool.end();await db.stop();}
});
