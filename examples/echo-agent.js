#!/usr/bin/env node
'use strict';
// Tiny ACP demo agent: echoes your prompt back. Use it to test pocket-agent
// without installing a real coding agent.
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
rl.on('line', (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (msg.method === 'session/new') send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'echo-1' } });
  else if (msg.method === 'session/prompt') {
    const text = ((msg.params.prompt || []).find((p) => p.type === 'text') || {}).text || '';
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'echo-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Echo agent heard: ${text}` } } } });
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  } else if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'unknown method' } });
});
