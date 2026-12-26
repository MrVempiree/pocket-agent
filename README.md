# pocket-agent 📱

**Control your laptop AI coding agent from your phone chat.**

Your laptop stays home and does the work. Your phone is just the chat screen.
Distance does not matter — if both have internet, it works.

```
Phone (chat)  ──encrypted──▶  Relay  ──encrypted──▶  Laptop (your agent)
     ▲                                                    │
     └──────────────  replies, Allow/Deny  ◀──────────────┘
```

## Why

- **Any agent** — speaks ACP (Agent Client Protocol): Claude Code, Codex,
  Gemini CLI, OpenCode, Cursor, Copilot, Goose, Qwen Code, and any other ACP
  agent via `--agent-cmd`. Models like DeepSeek or MiniMax work through the
  agents that host them.
- **No phone app** — scan the QR code, the chat opens in your browser.
- **End-to-end encrypted** — AES-256-GCM. The secret lives in the link
  fragment and never reaches the relay, so the relay cannot read your chat.
- **You stay in control** — agent permission requests show up on your phone as
  **Allow / Deny**, with **Stop** (cancel) and **Kill** buttons.
- **Simple** — zero dependencies, plain Node.js 18+. Chat, status, and
  permissions. Nothing else.

## Quick start

Try it with the built-in echo agent first:

```bash
# terminal 1 — relay + phone page
npx pocket-agent relay

# terminal 2 — on your laptop
npx pocket-agent host --agent echo
```

A QR code appears in terminal 2. Scan it with your phone camera, then chat.
The pairing code is valid for 2 minutes.

Use a real agent:

```bash
npx pocket-agent host --agent claude-code
npx pocket-agent host --agent codex
npx pocket-agent host --agent opencode
npx pocket-agent host --agent-cmd "my-agent --acp"   # any ACP agent
```

Work in a specific folder:

```bash
npx pocket-agent host --agent claude-code --cwd ~/my-project
```

## Use it from anywhere

The relay above runs on your laptop, so the phone must reach it. To use it
from anywhere, deploy the relay on any small server (it is one Node process,
no database) and point the host at it:

```bash
# on your server
pocket-agent relay --port 8787

# on your laptop
pocket-agent host --relay https://your-relay.example.com --agent claude-code
```

Put the relay behind HTTPS in production. Messages stay encrypted either way,
but HTTPS also protects the pairing handshake.

## How pairing works

1. The host registers a room with the relay and prints a QR code containing
   the room, a 6-digit code (2-minute expiry, 5 attempts max), and the
   encryption secret in the link fragment.
2. Your phone scans it, joins with the code, and from then on both sides only
   exchange encrypted envelopes through the relay.
3. Agent output streams back to the phone. Permission requests wait for your
   Allow/Deny (timeout = Deny).

## Honest limits

- The laptop must stay awake and online; if it sleeps, work pauses.
- Anyone holding the pairing link can drive your agent until the host stops —
  treat it like a password. See [SECURITY.md](SECURITY.md).
- Agent presets are best-effort ACP commands; if an agent changes its CLI,
  use `--agent-cmd` with its current ACP command.

## Development

```bash
npm test   # 15 tests: crypto, QR, ACP, relay, permissions, CLI end-to-end
```

## License

MIT © Lavish Gangwar
