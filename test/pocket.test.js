'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { encrypt, decrypt, newSecret, pairingCode } = require('../src/crypto');
const { qrMatrix, qrTerminal, encodeData } = require('../src/qr');
const { parseCommand, PRESETS, AcpClient } = require('../src/acp');
const { createRelay } = require('../src/relay');
const { runHost, post } = require('../src/host');

test('crypto roundtrip + tamper fails', () => {
  const s = newSecret();
  const c = encrypt(s, 'hello phone');
  assert.equal(decrypt(s, c), 'hello phone');
  assert.throws(() => decrypt(newSecret(), c));
  assert.throws(() => decrypt(s, c.slice(0, -2) + 'AA'));
  assert.match(pairingCode(), /^\d{6}$/);
});
test('qr matrix shape + finder patterns', () => {
  const m = qrMatrix('https://example.com/#room=abc&code=123456');
  assert.equal(m.length, m[0].length);
  assert.equal(m[0][0], 1); assert.equal(m[0][6], 1); assert.equal(m[3][3], 1); assert.equal(m[1][1], 0);
  assert.ok(qrTerminal('hi').includes('█'));
  assert.throws(() => qrMatrix('x'.repeat(500)));
  assert.ok(encodeData('a'.repeat(100)).version >= 5);
});
test('parseCommand + presets', () => {
  assert.deepEqual(parseCommand('my-agent --flag "two words"'), ['my-agent', '--flag', 'two words']);
  for (const a of ['claude-code', 'codex', 'gemini', 'opencode', 'cursor', 'copilot']) assert.ok(PRESETS[a], a);
});
test('acp echo agent end to end', async () => {
  const updates = [];
  const c = new AcpClient(PRESETS.echo, { onUpdate: (u) => updates.push(u) }).start();
  await c.init();
  await c.prompt('namaste');
  c.kill();
  assert.ok(JSON.stringify(updates).includes('Echo agent heard: namaste'));
});
async function withRelay(fn) {
  const { server } = createRelay();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.closeAllConnections?.(); server.close(); }
}
test('relay pairing: wrong code, expiry attempts, encrypted flow', async () => {
  await withRelay(async (base) => {
    const host = await runHost({ relay: base, agent: 'echo', log: () => {} });
    await assert.rejects(post(base, '/api/phone-join', { room: host.room, code: '000000' === host.code ? '111111' : '000000', token: 'p1' }));
    await post(base, '/api/phone-join', { room: host.room, code: host.code, token: 'phone-token-1' });
    await post(base, '/api/send', { room: host.room, who: 'phone', token: 'phone-token-1', payload: encrypt(host.secret, JSON.stringify({ type: 'prompt', text: 'hello laptop' })) });
    // host replies via poll queue to phone
    let got = [];
    for (let i = 0; i < 20 && !JSON.stringify(got).includes('Echo'); i++) {
      const msgs = await post(base, '/api/poll', { room: host.room, who: 'phone', token: 'phone-token-1', waitMs: 500 });
      for (const m of msgs) if (m.kind === 'msg') got.push(JSON.parse(decrypt(host.secret, m.payload)));
    }
    assert.ok(JSON.stringify(got).includes('Echo agent heard: hello laptop'), JSON.stringify(got));
    await assert.rejects(post(base, '/api/send', { room: host.room, who: 'phone', token: 'wrong', payload: 'x' }));
    await host.stop();
  });
});
test('relay serves phone page + health', async () => {
  await withRelay(async (base) => {
    const page = await (await fetch(base + '/')).text();
    assert.ok(page.includes('pocket-agent'));
    assert.equal((await (await fetch(base + '/health')).json()).ok, true);
  });
});
