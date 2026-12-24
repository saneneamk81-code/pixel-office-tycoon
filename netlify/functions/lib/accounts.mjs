// Account API: testable request handler, no platform dependencies.
import { randomBytes, scrypt as cryptoScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(cryptoScrypt);
const HASH_OPTIONS = { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 };
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const HEX = /^[a-f0-9]{64}$/;
const TAG = /^[a-f0-9]{32}$/;
const sha = input => createHash('sha256').update(input).digest('hex');
const randomHex = size => randomBytes(size).toString('hex');
const cookieName = url => url.protocol === 'https:' ? '__Host-pixel_session' : 'pixel_session';
const local = url => ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
function cookie(url, token, age = Math.floor(SESSION_MS / 1000)) {
  return `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol==='https:'?'; Secure':''}`;
}
function readCookie(req, url) {
  const value = (req.headers.get('cookie') || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName(url)+'='))?.slice(cookieName(url).length+1);
  return HEX.test(value||'') ? sha(value) : null;
}
function respond(status, data, setCookie) {
  const headers = {'Cache-Control':'no-store, private', 'X-Content-Type-Options':'nosniff','Content-Type':'application/json; charset=utf-8'};
  if (setCookie) headers['Set-Cookie']=setCookie;
  return new Response(JSON.stringify(data), {status,headers});
}
function username(raw) {
  if (typeof raw !== 'string') return null;
  const name=raw.normalize('NFKC').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.-]{2,23}$/u.test(name)) return null;
  return {display:name, key:name.toLowerCase().normalize('NFKC')};
}
const validPassword = p => typeof p==='string' && p.length >= 8 && p.length <= 128 && Buffer.byteLength(p,'utf8') <= 512;
async function hashPassword(password, salt=randomHex(16)) {
  const hash=await scrypt(password, salt, 32, HASH_OPTIONS);
  return `scrypt-v1:${salt}:${hash.toString('hex')}`;
}
async function checkPassword(password, stored) {
  // Unknown users take the same KDF path; no plaintext passwords are stored.
  const [version,salt,hash] = (stored || 'scrypt-v1:00000000000000000000000000000000:'+'0'.repeat(64)).split(':');
  if (version !== 'scrypt-v1' || !TAG.test(salt||'') || !HEX.test(hash||'')) return false;
  const computed=await hashPassword(password,salt);
  const equal=timingSafeEqual(Buffer.from(computed.split(':')[2],'hex'),Buffer.from(hash,'hex'));
  return Boolean(stored) && equal;
}
function createSession() {
  const token=randomHex(32);
  return {token,hash:sha(token),tag:randomHex(16),expires:new Date(Date.now()+SESSION_MS).toISOString()};
}
function safeNumber(x,lo,hi) { return typeof x==='number' && Number.isFinite(x) && x>=lo && x<=hi; }
function safeInt(x,lo,hi) {return Number.isInteger(x)&&x>=lo&&x<=hi;}
export function validatedProgress(raw, now=Date.now()) {
  if (!raw || raw.version!==2 || raw.mode!=='hard' || !Array.isArray(raw.rooms) || raw.rooms.length!==13 ||
      !safeNumber(raw.money,0,1e15) || !safeNumber(raw.earned,0,1e15) || !safeNumber(raw.elapsed,0,1e10) ||
      !safeInt(raw.selected,0,12)) return null;
  const minStaff=[0,1,1,2,3,4], rooms=[];let prev=true;
  for(let i=0;i<13;i++){
    const r=raw.rooms[i];
    if (!r || typeof r.unlocked!=='boolean' || (!i&&!r.unlocked) || (r.unlocked&&!prev) ||
      !safeInt(r.level,1,5) || !safeInt(r.employees,r.unlocked?minStaff[r.level]:0,r.unlocked?r.level+1:0) ||
      !['computer','desk','decor'].every(k=>safeInt(r[k],0,4))) return null;
    rooms.push({unlocked:r.unlocked,level:r.level,employees:r.employees,computer:r.computer,desk:r.desk,decor:r.decor});
    prev=r.unlocked;
  }
  const boundedDate=(x,max)=>safeNumber(x,0,Number.MAX_SAFE_INTEGER)?Math.min(x,now+max):0;
  return {version:2,mode:'hard',money:raw.money,earned:raw.earned,elapsed:raw.elapsed,selected:raw.selected,rooms,
    savedAt:now,boostUntil:boundedDate(raw.boostUntil,900000),rewardCooldownUntil:boundedDate(raw.rewardCooldownUntil,120000)};
}
function publicAccount(row,session, fresh) {
  let progress=row.progress??null;
  if (typeof progress==='string') progress=JSON.parse(progress);
  return {name:row.display_name,session:session.tag,revision:row.revision,progress,savedAt:row.saved_at?new Date(row.saved_at).getTime():null,fresh};
}
export function makeHandler(repo) {
  return async function handler(req,context={}) {
    const url=new URL(req.url);
    if(req.method!=='POST') return respond(405,{error:'method'});
    if(url.protocol!=='https:'&&!local(url)) return respond(403,{error:'secure'});
    // Strict same-origin POSTs and JSON requests prevent cross-site account mutations.
    if(req.headers.get('origin')!==url.origin || req.headers.get('sec-fetch-site')==='cross-site') return respond(403,{error:'origin'});
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||'')) return respond(415,{error:'json'});
    try {
      if(Number(req.headers.get('content-length')||0)>24000) return respond(413,{error:'size'});
      const text=await req.text();
      if(Buffer.byteLength(text)>24000) return respond(413,{error:'size'});
      let body;try{body=JSON.parse(text)}catch{return respond(400,{error:'json'})}
      if(!body||typeof body!=='object'||Array.isArray(body)) return respond(400,{error:'json'});
      if(body.op==='signup'||body.op==='login'){
        const name=username(body.name);
        if(!name) return respond(400,{error:'name'});
        if(!validPassword(body.password)) return respond(400,{error:'password'});
        const bucket=Math.floor(Date.now()/WINDOW_MS);
        const ipKey=sha('ip:'+String(context.ip||'unknown'));
        const userKey=sha('account:'+name.key);
        const ipCount=await repo.attempt(ipKey,bucket);
        if(ipCount>24) return respond(429,{error:'rate'});
        const userCount=await repo.attempt(userKey,bucket);
        if(userCount>12) return respond(429,{error:'rate'});
        if(Math.random()<0.02) await repo.pruneAttempts(bucket-6);
        const session=createSession();
        let row;
        if(body.op==='signup'){
          const hashed=await hashPassword(body.password);
          row=await repo.create(name.key,name.display,hashed,session);
          if(!row)return respond(409,{error:'taken'});
        }else{
          const found=await repo.find(name.key);
          const valid=await checkPassword(body.password,found?.password_hash);
          if(!valid||!found)return respond(401,{error:'credentials'});
          row=await repo.startSession(name.key,session);
          if(!row)return respond(401,{error:'credentials'});
        }
        return respond(body.op==='signup'?201:200,publicAccount(row,session,body.op==='signup'),cookie(url,session.token));
      }
      if(body.op!=='save'&&body.op!=='logout'&&body.op!=='leaderboard') return respond(400,{error:'operation'});
      const sessionHash=readCookie(req,url);
      if(!sessionHash||!TAG.test(body.session||'')) return respond(401,{error:'session'});
      if(body.op==='leaderboard'){
        const periods=['daily','weekly','monthly'];
        if(!periods.includes(body.period)||!safeInt(body.page,0,400000)) return respond(400,{error:'period'});
        const board=await repo.leaderboard(sessionHash,body.session,body.period,body.page);
        if(!board)return respond(401,{error:'session'});
        return respond(200,board);
      }
      if(body.op==='logout'){
        await repo.endSession(sessionHash,body.session);
        // Do not clear another tab's newer session cookie on an old session logout.
        return respond(200,{ok:true});
      }
      if(!safeInt(body.revision,0,2147483646)) return respond(400,{error:'revision'});
      const progress=validatedProgress(body.progress);
      if(!progress) return respond(400,{error:'progress'});
      if(body.scoreMode!==undefined&&!['normal','rebase'].includes(body.scoreMode)) return respond(400,{error:'progress'});
      const row=await repo.save(sessionHash,body.session,body.revision,progress,body.scoreMode==='rebase');
      if(!row){
        const current=await repo.sessionExists(sessionHash,body.session);
        return respond(current?409:401,{error:current?'conflict':'session'});
      }
      return respond(200,{revision:row.revision,savedAt:new Date(row.saved_at).getTime()});
    } catch(error) {
      // Error name only; avoid logging request payloads, account names, credentials or database details.
      console.error('pixel-account failure:',error?.name||'Error');
      return respond(503,{error:'service'});
    }
  };
}
