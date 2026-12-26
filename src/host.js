'use strict';
const { AcpClient, PRESETS, parseCommand } = require('./acp');
const { newSecret, pairingCode, roomId, encrypt, decrypt } = require('./crypto');
const { qrTerminal } = require('./qr');
const crypto = require('node:crypto');
async function post(base, pathName, data, signal) {
  const res = await fetch(base.replace(/\/$/, '') + pathName, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), signal });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = {}; }
  if (!res.ok) throw new Error(json.error || `relay ${res.status}`);
  return json;
}
// Laptop side: registers with the relay, prints the pairing QR, runs the agent,
// and bridges encrypted phone messages to it.
async function runHost({ relay, agent = 'echo', agentCmd = null, cwd = process.cwd(), log = console.log, onReady = () => {} }) {
  const secret = newSecret();
  const room = roomId();
  const code = pairingCode();
  const token = crypto.randomBytes(24).toString('base64url');
  await post(relay, '/api/host-register', { room, token, code });
  const link = `${relay.replace(/\/$/, '')}/#room=${room}&code=${code}&key=${secret}`;
  log('\nScan with your phone camera, or open the link:\n');
  try { log(qrTerminal(link)); } catch { /* link below still works */ }
  log(`\n${link}\nPairing code: ${code} (valid 2 minutes)\nAgent: ${agentCmd || agent}  Folder: ${cwd}\nKeep this laptop awake. Ctrl+C stops everything.\n`);
  let phoneHere = false;
  const sendPhone = (obj) => post(relay, '/api/send', { room, who: 'host', token, payload: encrypt(secret, JSON.stringify(obj)) }).catch(() => {});
  const pendingPerms = new Map();
  const client = new AcpClient(agentCmd ? parseCommand(agentCmd) : PRESETS[agent], {
    cwd,
    onUpdate: (u) => {
      if (u.type === 'update' && u.update) {
        const upd = u.update;
        const text = upd.content && upd.content.type === 'text' ? upd.content.text : null;
        if (text) sendPhone({ type: 'agent-text', text });
        else if (upd.sessionUpdate === 'tool_call') sendPhone({ type: 'status', text: `Tool: ${upd.title || upd.kind || 'working'}` });
      } else if (u.type === 'agent-exit') sendPhone({ type: 'status', text: `Agent exited (${u.code}).` });
      else if (u.type === 'agent-error') sendPhone({ type: 'status', text: `Agent error: ${u.message}` });
    },
    onPermission: (params) => new Promise((resolve) => {
      const id = crypto.randomBytes(6).toString('hex');
      pendingPerms.set(id, resolve);
      const title = (params.toolCall && (params.toolCall.title || params.toolCall.kind)) || 'an action';
      sendPhone({ type: 'permission', id, title: String(title).slice(0, 200) });
      setTimeout(() => { if (pendingPerms.delete(id)) resolve(false); }, 120000).unref();
    }),
  }).start();
  let stopped = false;
  const ac = new AbortController();
  const stop = async () => { if (stopped) return; stopped = true; ac.abort(); client.kill(); await post(relay, '/api/leave', { room, who: 'host', token }).catch(() => {}); };
  onReady({ room, code, secret, link, stop, client });
  (async () => {
    while (!stopped) {
      let msgs;
      try { msgs = await post(relay, '/api/poll', { room, who: 'host', token, waitMs: 25000 }, ac.signal); }
      catch { if (stopped) break; await new Promise((r) => setTimeout(r, 2000)); continue; }
      for (const m of msgs || []) {
        if (m.kind === 'phone-joined') { phoneHere = true; log('Phone connected.'); sendPhone({ type: 'status', text: `Connected. Agent: ${agentCmd || agent}` }); continue; }
        if (m.kind === 'peer-left') { phoneHere = false; log('Phone disconnected.'); continue; }
        if (m.kind !== 'msg') continue;
        let obj; try { obj = JSON.parse(decrypt(secret, m.payload)); } catch { continue; }
        if (obj.type === 'prompt' && typeof obj.text === 'string' && obj.text.trim()) {
          sendPhone({ type: 'status', text: 'Working…' });
          client.prompt(obj.text.slice(0, 20000))
            .then(() => sendPhone({ type: 'done' }))
            .catch((e) => sendPhone({ type: 'status', text: `Error: ${e.message}` }));
        } else if (obj.type === 'permission-answer' && pendingPerms.has(obj.id)) {
          pendingPerms.get(obj.id)(!!obj.allow); pendingPerms.delete(obj.id);
        } else if (obj.type === 'cancel') { client.cancel(); sendPhone({ type: 'status', text: 'Cancel sent.' }); }
        else if (obj.type === 'kill') { log('Kill received from phone.'); await stop(); process.exitCode = 0; return; }
      }
    }
  })();
  return { room, code, secret, link, stop, client };
}
module.exports = { runHost, post };
