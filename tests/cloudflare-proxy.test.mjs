
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/account.js';
const origin='https://pixel-office-tycoon.pages.dev';
const token='a'.repeat(64);
const post=(extra={})=>new Request(origin+'/api/account',{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json',Cookie:'other=private; __Host-pixel_session='+token,...extra},body:JSON.stringify({op:'leaderboard',period:'daily',page:0})});
test('same origin, only expected cookie forwarded, origin translated and host-only cookie preserved',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url.href,'https://pixel-office-tycoon.netlify.app/api/account');assert.equal(opts.headers.get('Cookie'),'__Host-pixel_session='+token);
  assert.equal(opts.headers.get('Origin'),'https://pixel-office-tycoon.netlify.app');assert.equal(opts.redirect,'manual');
  assert.equal(JSON.parse(Buffer.from(opts.body).toString()).op,'leaderboard');
  return new Response('{"ok":true}',{headers:{'Content-Type':'application/json','Set-Cookie':'__Host-pixel_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure'}});
 };
 try{let res=await onRequest({request:post()});assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store, private');assert.match(res.headers.get('set-cookie'),/HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/);assert.deepEqual(await res.json(),{ok:true});}finally{globalThis.fetch=original}
});
test('reject cross-site, oversized, non-json, and GET before reaching upstream',async()=>{
 let old=globalThis.fetch;globalThis.fetch=async()=>{throw Error('unexpected fetch')};
 try {
  assert.equal((await onRequest({request:post({Origin:'https://evil.test'})})).status,403);
  assert.equal((await onRequest({request:post({'Sec-Fetch-Site':'cross-site'})})).status,403);
  assert.equal((await onRequest({request:post({'Content-Type':'text/plain'})})).status,415);
  assert.equal((await onRequest({request:post({'Content-Length':'24001'})})).status,413);
  assert.equal((await onRequest({request:new Request(origin+'/api/account')})).status,405);
 } finally {globalThis.fetch=old;}
});
test('never follows upstream redirect or serves HTML from upstream',async()=>{
 let old=globalThis.fetch;globalThis.fetch=async()=>new Response('not JSON',{status:302,headers:{Location:'https://evil.test'}});
 try{assert.equal((await onRequest({request:post()})).status,503);}finally{globalThis.fetch=old;}
});
