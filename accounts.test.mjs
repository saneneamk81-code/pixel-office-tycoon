import test from 'node:test';
import assert from 'node:assert/strict';
import { NetlifyDB } from '@netlify/database-dev';
import { getDatabase } from '@netlify/database';
import { makeHandler } from '../netlify/functions/lib/accounts.mjs';
import { postgresRepo } from '../netlify/functions/lib/postgres.mjs';
const origin='https://game.example';
const freshProgress=()=>({version:2,mode:'hard',money:25,earned:0,elapsed:0,selected:0,rooms:Array.from({length:13},(_,i)=>({unlocked:i===0,level:1,employees:i===0?1:0,computer:0,desk:0,decor:0})),savedAt:Date.now(),boostUntil:0,rewardCooldownUntil:0});
test('real local Postgres: register, login, durable save, isolation, session expiry, conflict, logout',async()=>{
 const db=new NetlifyDB({logger:()=>{}});
 const connectionString=await db.start();
 await db.applyMigrations(new URL('../netlify/database/migrations',import.meta.url).pathname);
 const client=getDatabase({connectionString}); 
 const handle=makeHandler(postgresRepo(client));
 async function api(body,cookie='',ip='127.0.0.1',requestOrigin=origin){
  const resp=await handle(new Request(origin+'/api/account',{method:'POST',headers:{'Content-Type':'application/json',Origin:requestOrigin,Cookie:cookie},body:JSON.stringify(body)}),{ip});
  return {status:resp.status,data:await resp.json(),cookie:resp.headers.get('set-cookie')?.split(';')[0],cookieFull:resp.headers.get('set-cookie')};
 }
 try{
  const a=await api({op:'signup',name:'Office_A',password:'long-password-a'});
  assert.equal(a.status,201);assert.match(a.cookieFull,/HttpOnly; SameSite=Strict/);assert.match(a.cookieFull,/Secure/);assert.equal(a.data.progress,null);
  const duplicate=await api({op:'signup',name:'office_a',password:'long-password-b'});assert.equal(duplicate.status,409);
  const wrong=await api({op:'login',name:'Office_A',password:'wrong-password'});assert.equal(wrong.status,401);
  let progress=freshProgress();progress.money=12345;progress.boostUntil=Date.now()+300000;
  let saved=await api({op:'save',session:a.data.session,revision:0,progress},a.cookie);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.data.revision,1);
  const conflict=await api({op:'save',session:a.data.session,revision:0,progress},a.cookie);assert.equal(conflict.status,409);
  const b=await api({op:'signup',name:'Office_B',password:'long-password-b'});assert.equal(b.status,201);assert.equal(b.data.progress,null);
  const cross=await api({op:'save',session:a.data.session,revision:1,progress},b.cookie);assert.equal(cross.status,401);
  const login=await api({op:'login',name:'office_a',password:'long-password-a'},'', '127.0.0.2');assert.equal(login.status,200);assert.equal(login.data.progress.money,12345);assert.equal(login.data.progress.boostUntil,progress.boostUntil);
  assert.equal((await api({op:'save',session:a.data.session,revision:1,progress},a.cookie)).status,401);
  assert.equal((await api({op:'save',session:login.data.session,revision:1,progress},login.cookie,'127.0.0.2','https://evil.example')).status,403);
  assert.equal((await api({op:'logout',session:login.data.session},login.cookie)).status,200);
  assert.equal((await api({op:'save',session:login.data.session,revision:1,progress},login.cookie)).status,401);
  const rows=await db.query('SELECT username_key,password_hash,progress FROM pixel_accounts ORDER BY username_key');
  assert.equal(rows.rows.length,2);assert.match(rows.rows[0].password_hash,/^scrypt-v1:[0-9a-f]{32}:[0-9a-f]{64}$/);assert.equal(rows.rows[1].progress,null);
 } finally {await client.pool.end();await db.stop();}
});
