#!/usr/bin/env node
'use strict';
const { createRelay } = require('../src/relay');
const { runHost } = require('../src/host');
const { PRESETS } = require('../src/acp');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
async function main() {
  const cmd = args[0] || 'host';
  if (cmd === 'relay') {
    const port = Number(opt('port', process.env.PORT || 8787));
    const { server } = createRelay();
    server.listen(port, () => console.log(`pocket-agent relay on http://localhost:${port}`));
    return;
  }
  if (cmd === 'host') {
    const relay = opt('relay', process.env.POCKET_RELAY || 'http://localhost:8787');
    const agent = opt('agent', 'echo');
    const agentCmd = opt('agent-cmd', null);
    if (!agentCmd && !PRESETS[agent]) { console.error(`Unknown agent "${agent}". Known: ${Object.keys(PRESETS).join(', ')}. Or use --agent-cmd "..."`); process.exit(2); }
    const host = await runHost({ relay, agent, agentCmd, cwd: opt('cwd', process.cwd()) });
    process.on('SIGINT', async () => { await host.stop(); process.exit(0); });
    return;
  }
  console.log(`pocket-agent — control your laptop AI agent from your phone.

Usage:
  pocket-agent relay [--port 8787]                 run the relay + phone page
  pocket-agent host [--relay URL] [--agent NAME]   run on your laptop, shows QR
  pocket-agent host --agent-cmd "my-agent --acp"   any ACP agent command

Agents: ${Object.keys(PRESETS).join(', ')}
Try it: terminal 1: pocket-agent relay
        terminal 2: pocket-agent host --agent echo
        then scan the QR with your phone.`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
