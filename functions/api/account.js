const UPSTREAM = new URL('https://pixel-office-tycoon.netlify.app/api/account');
const LIMIT = 24000;
const SESSION = '__Host-pixel_session';
const TOKEN = /^[a-f0-9]{64}$/;
const headers = () => ({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
});
const error = (status, reason) => new Response(JSON.stringify({ error: reason }), {
  status, headers: headers(),
});

export async function onRequest({ request }) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return error(405, 'method');
  if (url.protocol !== 'https:') return error(403, 'secure');
  if (request.headers.get('Origin') !== url.origin ||
      request.headers.get('Sec-Fetch-Site') === 'cross-site') return error(403, 'origin');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) return error(415, 'json');
  if (Number(request.headers.get('Content-Length') || 0) > LIMIT) return error(413, 'size');
  try {
    const body = await request.arrayBuffer();
    if (body.byteLength > LIMIT) return error(413, 'size');
    const sent = new Headers({
      'Content-Type': 'application/json',
      'Origin': UPSTREAM.origin,
    });
    const session = (request.headers.get('Cookie') || '').split(';').map(v => v.trim())
      .find(v => v.startsWith(SESSION + '='))?.slice(SESSION.length + 1);
    if (TOKEN.test(session || '')) sent.set('Cookie', SESSION + '=' + session);
    // Fixed destination; never forward unrelated browser cookies or auth headers.
    const res = await fetch(UPSTREAM, {
      method: 'POST', headers: sent, body, redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (res.status < 200 || (res.status >= 300 && res.status < 400) ||
        !/^application\/json(?:\s*;|$)/i.test(res.headers.get('Content-Type') || '')) return error(503, 'service');
    const output = new Headers(headers());
    // Re-issue the upstream's host-only cookie on this HTTPS host, with identical security flags.
    const cookie = res.headers.get('Set-Cookie');
    if (cookie) {
      const match = /^__Host-pixel_session=([a-f0-9]{64}); Path=\/; HttpOnly; SameSite=Strict; Max-Age=(\d+); Secure$/.exec(cookie);
      if (!match || Number(match[2]) > 604800) return error(503, 'service');
      output.set('Set-Cookie', SESSION + '=' + match[1] + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + match[2] + '; Secure');
    }
    return new Response(res.body, { status: res.status, headers: output });
  } catch {
    return error(503, 'service');
  }
}
