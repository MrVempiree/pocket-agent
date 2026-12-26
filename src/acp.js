'use strict';
const { spawn } = require('node:child_process');
// Agent presets: ACP (Agent Client Protocol) stdio commands. Best-effort defaults;
// any ACP agent works via a custom command. DeepSeek/MiniMax are models that run
// inside agents like OpenCode, so they are covered through those agents.
const PRESETS = {
  'claude-code': ['npx', '-y', '@zed-industries/claude-code-acp'],
  codex: ['npx', '-y', '@zed-industries/codex-acp'],
  gemini: ['gemini', '--experimental-acp'],
  opencode: ['opencode', 'acp'],
  cursor: ['cursor-agent', 'acp'],
  copilot: ['copilot', '--acp'],
  goose: ['goose', 'acp'],
  qwen: ['qwen', '--acp'],
  echo: [process.execPath, require('node:path').join(__dirname, '..', 'examples', 'echo-agent.js')],
};
function parseCommand(str) {
  const out = []; let cur = '', q = null;
  for (const ch of String(str)) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") q = ch;
    else if (/\s/.test(ch)) { if (cur) { out.push(cur); cur = ''; } }
    else cur += ch;
  }
  if (cur) out.push(cur);
  if (!out.length) throw new Error('empty agent command');
  return out;
}
// Minimal ACP client: JSON-RPC 2.0, newline-delimited, over the agent's stdio.
class AcpClient {
  constructor(cmd, { cwd = process.cwd(), onUpdate = () => {}, onPermission = async () => false, env = process.env } = {}) {
    this.cmd = cmd; this.cwd = cwd; this.onUpdate = onUpdate; this.onPermission = onPermission; this.env = env;
    this.nextId = 1; this.pending = new Map(); this.buf = ''; this.sessionId = null; this.dead = false;
  }
  start() {
    this.proc = spawn(this.cmd[0], this.cmd.slice(1), { cwd: this.cwd, env: this.env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => this._data(d));
    this.proc.stderr.on('data', () => {});
    this.proc.on('exit', (code) => {
      this.dead = true;
      for (const [, p] of this.pending) p.reject(new Error(`agent exited (${code})`));
      this.pending.clear();
      this.onUpdate({ type: 'agent-exit', code });
    });
    this.proc.on('error', (e) => { this.dead = true; this.onUpdate({ type: 'agent-error', message: e.message }); });
    return this;
  }
  _data(d) {
    this.buf += d;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      this._msg(msg);
    }
    if (this.buf.length > 5_000_000) this.buf = '';
  }
  async _msg(msg) {
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined) && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id); this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || 'agent error')); else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'session/update') { this.onUpdate({ type: 'update', update: msg.params && msg.params.update }); return; }
    if (msg.method === 'session/request_permission' && msg.id !== undefined) {
      let allowed = false;
      try { allowed = await this.onPermission(msg.params || {}); } catch { allowed = false; }
      const options = (msg.params && msg.params.options) || [];
      const pick = options.find((o) => allowed ? /allow/.test(o.kind || o.optionId || '') : /reject|deny/.test(o.kind || o.optionId || ''));
      this._send({ jsonrpc: '2.0', id: msg.id, result: { outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } } });
      return;
    }
    if (msg.method && msg.id !== undefined) {
      this._send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'not supported by pocket-agent' } });
    }
  }
  _send(obj) { if (!this.dead && this.proc && this.proc.stdin.writable) this.proc.stdin.write(JSON.stringify(obj) + '\n'); }
  request(method, params, timeoutMs = 120000) {
    if (this.dead) return Promise.reject(new Error('agent not running'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out`)); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this._send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async init() {
    await this.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } }, 30000);
    const s = await this.request('session/new', { cwd: this.cwd, mcpServers: [] }, 30000);
    this.sessionId = s && s.sessionId;
    if (!this.sessionId) throw new Error('agent did not return a session');
    return this.sessionId;
  }
  async prompt(text) {
    if (!this.sessionId) await this.init();
    return this.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text: String(text) }] }, 600000);
  }
  async cancel() { if (this.sessionId) this._send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } }); }
  kill() { this.dead = true; if (this.proc) { try { this.proc.kill('SIGTERM'); } catch {} } }
}
module.exports = { AcpClient, PRESETS, parseCommand };
