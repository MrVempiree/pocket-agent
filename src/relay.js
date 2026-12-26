'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { hash, timingSafeEqualStr } = require('./crypto');
// Relay: pairs one laptop host with one phone. It only forwards opaque
// (end-to-end encrypted) envelopes; it never sees the pairing secret,
// which travels in the QR link fragment and stays on the two devices.
function createRelay({ pairTtlMs = 120000, maxQueue = 200, maxBody = 262144 } = {}) {
  const rooms = new Map(); // roomId -> room
  function room(id) {
    if (!rooms.has(id)) rooms.set(id, { hostHash: null, codeHash: null, codeExp: 0, attempts: 0, phoneHash: null, queues: { host: [], phone: [] }, waiters: { host: [], phone: [] }, created: Date.now() });
    return rooms.get(id);
  }
  function deliver(r, to, env) {
    const w = r.waiters[to].shift();
    if (w) { clearTimeout(w.t); w.res.end(JSON.stringify([env])); }
    else { r.queues[to].push(env); if (r.queues[to].length > maxQueue) r.queues[to].shift(); }
  }
  function auth(r, who, token) {
    if (!token) return false;
    if (who === 'host') return !!r.hostHash && timingSafeEqualStr(hash(token), r.hostHash);
    return !!r.phoneHash && timingSafeEqualStr(hash(token), r.phoneHash);
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html')));
      }
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true, rooms: rooms.size });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > maxBody) return send(413, { error: 'too large' }); }
      const data = body ? JSON.parse(body) : {};
      const { room: roomId, who, token } = data;
      if (!roomId || typeof roomId !== 'string' || roomId.length > 64) return send(400, { error: 'bad room' });
      const r = room(roomId);
      if (url.pathname === '/api/host-register') {
        if (!data.token || !data.code) return send(400, { error: 'token and code required' });
        if (r.hostHash && !auth(r, 'host', token)) return send(409, { error: 'room taken' });
        r.hostHash = hash(token); r.codeHash = hash(data.code); r.codeExp = Date.now() + pairTtlMs; r.attempts = 0;
        return send(200, { ok: true, pairExpiresInMs: pairTtlMs });
      }
      if (url.pathname === '/api/phone-join') {
        if (Date.now() > r.codeExp) return send(410, { error: 'pairing code expired' });
        if (r.attempts >= 5) return send(429, { error: 'too many attempts' });
        if (!data.code || !timingSafeEqualStr(hash(data.code), r.codeHash || '')) { r.attempts++; return send(403, { error: 'wrong code' }); }
        if (!data.token) return send(400, { error: 'token required' });
        r.phoneHash = hash(data.token); r.codeExp = 0;
        deliver(r, 'host', { kind: 'phone-joined' });
        return send(200, { ok: true });
      }
      if (who !== 'host' && who !== 'phone') return send(400, { error: 'bad who' });
      if (!auth(r, who, token)) return send(403, { error: 'not paired' });
      const other = who === 'host' ? 'phone' : 'host';
      if (url.pathname === '/api/send') {
        if (typeof data.payload !== 'string' || data.payload.length > maxBody) return send(400, { error: 'bad payload' });
        deliver(r, other, { kind: 'msg', payload: data.payload });
        return send(200, { ok: true });
      }
      if (url.pathname === '/api/poll') {
        if (r.queues[who].length) { const out = r.queues[who]; r.queues[who] = []; return send(200, out); }
        const waitMs = Math.min(Number(data.waitMs) || 25000, 30000);
        return await new Promise((resolve) => {
          const w = { res, t: setTimeout(() => { r.waiters[who] = r.waiters[who].filter((x) => x !== w); send(200, []); resolve(); }, waitMs) };
          r.waiters[who].push(w);
          req.on('close', () => { clearTimeout(w.t); r.waiters[who] = r.waiters[who].filter((x) => x !== w); resolve(); });
        });
      }
      if (url.pathname === '/api/leave') {
        deliver(r, other, { kind: 'peer-left' });
        for (const w of r.waiters[who]) { clearTimeout(w.t); try { w.res.end('[]'); } catch {} }
        r.waiters[who] = [];
        if (who === 'host') rooms.delete(roomId); else r.phoneHash = null;
        return send(200, { ok: true });
      }
      return send(404, { error: 'not found' });
    } catch (e) { try { send(400, { error: 'bad request' }); } catch {} }
  });
  // drop idle rooms hourly
  const sweeper = setInterval(() => { const now = Date.now(); for (const [id, r] of rooms) if (now - r.created > 86400000) rooms.delete(id); }, 3600000);
  sweeper.unref();
  return { server, rooms };
}
module.exports = { createRelay };
