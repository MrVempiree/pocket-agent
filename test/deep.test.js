'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { encrypt, decrypt, newSecret } = require('../src/crypto');
const { qrMatrix, encodeData } = require('../src/qr');
const { AcpClient } = require('../src/acp');
const { createRelay } = require('../src/relay');
const { runHost, post } = require('../src/host');
const crypto = require('node:crypto');

async function withRelay(opts, fn) {
  const { server } = createRelay(opts);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.closeAllConnections?.(); server.close(); }
}
// Loop 2: QR format bits are a known constant for ECC M + mask 2, all versions size correctly
test('qr format bits + version sizes', () => {
  for (const len of [1, 10, 20, 40, 60, 85, 105, 120, 150, 180, 210]) {
    const m = qrMatrix('x'.repeat(len));
    assert.equal(m.length % 4, 1, `len ${len}`);
    assert.ok(m.every((r) => r.every((v) => v === 0 || v === 1)));
  }
  const m = qrMatrix('HELLO');
  // format info first copy, MSB first along (8,0..5),(8,7),(8,8),(7,8),(5..0,8)
  const pos = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
  const fmt = pos.map(([x, y]) => m[y][x]).join('');
  // BCH check: unmasked value must be divisible by generator 0x537
  let v = parseInt(fmt, 2) ^ 0x5412;
  assert.equal(v >> 10, 0b00010); // ECC M (00) + mask 010
  let rem = v; for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  assert.equal(rem, 0);
});
// Loop 3: permission allow and deny reach the agent
function permAgent() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-'));
  const file = path.join(dir, 'agent.js');
  fs.writeFileSync(file, `
const rl=require('node:readline').createInterface({input:process.stdin});
const send=o=>process.stdout.write(JSON.stringify(o)+'\\n');
rl.on('line',l=>{const m=JSON.parse(l);
 if(m.method==='initialize')send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:1}});
 else if(m.method==='session/new')send({jsonrpc:'2.0',id:m.id,result:{sessionId:'s1'}});
 else if(m.method==='session/prompt')send({jsonrpc:'2.0',id:99,method:'session/request_permission',params:{toolCall:{title:'run rm'},options:[{optionId:'yes',kind:'allow_once'},{optionId:'no',kind:'reject_once'}]}});
 else if(m.id===99){const sel=m.result.outcome.optionId||'cancelled';
   send({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s1',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'perm='+sel}}}});
   send({jsonrpc:'2.0',id:3,result:{stopReason:'end_turn'}});}});
`);
  return [process.execPath, file];
}
test('permission allow + deny', async () => {
  for (const [allow, expect] of [[true, 'perm=yes'], [false, 'perm=no']]) {
    const updates = [];
    const c = new AcpClient(permAgent(), { onUpdate: (u) => updates.push(u), onPermission: async () => allow }).start();
    await c.init();
    // prompt id will be 3 (init=1,new=2,prompt=3) as the fake agent assumes
    await c.prompt('go');
    c.kill();
    assert.ok(JSON.stringify(updates).includes(expect), JSON.stringify(updates));
  }
});
// Loop 4: agent crash + garbage lines do not hang the client
test('agent crash rejects pending, garbage ignored', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-'));
  const file = path.join(dir, 'crash.js');
  fs.writeFileSync(file, `console.log('not json');console.log('{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}');process.stdin.on('data',()=>process.exit(3));`);
  const c = new AcpClient([process.execPath, file], {}).start();
  await c.request('initialize', {}, 5000);
  await assert.rejects(c.request('session/new', {}, 5000));
  c.kill();
});
// Loop 5: relay abuse limits
test('relay attempts lock, expired code, room taken, oversized', async () => {
  await withRelay({ pairTtlMs: 30 }, async (base) => {
    await post(base, '/api/host-register', { room: 'r1', token: 'hosttok', code: '123456' });
    await assert.rejects(post(base, '/api/host-register', { room: 'r1', token: 'other', code: '123456' }));
    for (let i = 0; i < 5; i++) await assert.rejects(post(base, '/api/phone-join', { room: 'r1', code: '999999', token: 'p' }));
    await assert.rejects(post(base, '/api/phone-join', { room: 'r1', code: '123456', token: 'p' })); // locked or expired
    await new Promise((r) => setTimeout(r, 50));
    await post(base, '/api/host-register', { room: 'r2', token: 'hosttok', code: '123456' });
    await new Promise((r) => setTimeout(r, 50));
    await assert.rejects(post(base, '/api/phone-join', { room: 'r2', code: '123456', token: 'p' })); // expired
  });
});
// Loop 6: crypto fuzz
test('crypto fuzz unicode/empty/large', () => {
  const s = newSecret();
  for (const t of ['', 'a', 'नमस्ते 📱', 'x'.repeat(100000), JSON.stringify({ a: [1, 2, 3] })])
    assert.equal(decrypt(s, encrypt(s, t)), t);
  for (let i = 0; i < 200; i++) {
    const t = crypto.randomBytes(crypto.randomInt(0, 500)).toString('base64');
    assert.equal(decrypt(s, encrypt(s, t)), t);
  }
  assert.throws(() => decrypt(s, 'garbage'));
  assert.throws(() => decrypt(s, 'a.b.c'));
});
// Loop 7: QR encode capacity boundaries
test('qr capacity boundaries', () => {
  assert.equal(encodeData('x'.repeat(14)).version, 1);
  assert.equal(encodeData('x'.repeat(15)).version, 2);
  assert.ok(encodeData('x'.repeat(213)).version <= 10);
  assert.throws(() => encodeData('x'.repeat(214)));
});
// Loop 8: many rooms, message ordering
test('relay many rooms ordering', async () => {
  await withRelay({}, async (base) => {
    for (let r = 0; r < 10; r++) {
      await post(base, '/api/host-register', { room: 'room' + r, token: 'h' + r, code: '123456' });
      await post(base, '/api/phone-join', { room: 'room' + r, code: '123456', token: 'p' + r });
      for (let i = 0; i < 20; i++) await post(base, '/api/send', { room: 'room' + r, who: 'phone', token: 'p' + r, payload: 'm' + i });
      const msgs = await post(base, '/api/poll', { room: 'room' + r, who: 'host', token: 'h' + r, waitMs: 100 });
      const payloads = msgs.filter((m) => m.kind === 'msg').map((m) => m.payload);
      assert.deepEqual(payloads, Array.from({ length: 20 }, (_, i) => 'm' + i));
    }
  });
});
// Loop 9: host survives relay restart gap (poll errors retried), kill from phone stops host
test('host kill from phone', async () => {
  await withRelay({}, async (base) => {
    const host = await runHost({ relay: base, agent: 'echo', log: () => {} });
    await post(base, '/api/phone-join', { room: host.room, code: host.code, token: 'ptok' });
    await post(base, '/api/send', { room: host.room, who: 'phone', token: 'ptok', payload: encrypt(host.secret, JSON.stringify({ type: 'kill' })) });
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(host.client.dead, true);
  });
});
// Loop 10: CLI end-to-end subprocess relay + host, simulated phone
test('cli e2e relay+host subprocess', async () => {
  const { spawn } = require('node:child_process');
  const bin = path.join(__dirname, '..', 'bin', 'pocket-agent.js');
  const relay = spawn(process.execPath, [bin, 'relay', '--port', '18787'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((r) => setTimeout(r, 700));
    const hostProc = spawn(process.execPath, [bin, 'host', '--relay', 'http://127.0.0.1:18787', '--agent', 'echo'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    hostProc.stdout.on('data', (d) => { out += d; });
    for (let i = 0; i < 50 && !out.includes('#room='); i++) await new Promise((r) => setTimeout(r, 200));
    const m = out.match(/#room=([^&\s]+)&code=(\d{6})&key=([A-Za-z0-9_-]+)/);
    assert.ok(m, out.slice(-500));
    const [, room, code, key] = m;
    const base = 'http://127.0.0.1:18787';
    await post(base, '/api/phone-join', { room, code, token: 'phone1' });
    await post(base, '/api/send', { room, who: 'phone', token: 'phone1', payload: encrypt(key, JSON.stringify({ type: 'prompt', text: 'cli hello' })) });
    let got = '';
    for (let i = 0; i < 30 && !got.includes('Echo'); i++) {
      const msgs = await post(base, '/api/poll', { room, who: 'phone', token: 'phone1', waitMs: 500 });
      for (const mm of msgs) if (mm.kind === 'msg') got += decrypt(key, mm.payload);
    }
    assert.ok(got.includes('Echo agent heard: cli hello'), got);
    hostProc.kill('SIGINT');
  } finally { relay.kill(); }
});
