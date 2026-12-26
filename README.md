# pocket-agent 📱

**Control your laptop AI coding agent from your phone chat.**

Your laptop stays at home and does the real work. Your phone is only the chat
screen. You can be in another room, another city, or another country — if
both have internet, it works.

No phone app to install. Scan a QR code, chat, done.

```
Phone (chat)  ──encrypted──▶  Relay  ──encrypted──▶  Laptop (your agent)
     ▲                                                    │
     └──────────────  replies, Allow/Deny  ◀──────────────┘
```

## What is pocket-agent?

AI coding agents like Claude Code, Codex, and Gemini normally run on your
laptop, in a terminal. That means you must sit in front of the laptop to use
them.

pocket-agent removes that limit:

- The agent keeps running on your laptop, with your files and your tools.
- Your phone becomes a remote control with a simple chat screen.
- You send a message from your phone, the agent works on the laptop, and the
  reply comes back to your phone.
- If the agent wants permission to do something, **Allow / Deny** buttons
  appear on your phone.
- Everything between phone and laptop is end-to-end encrypted.

## Which agents work?

pocket-agent speaks **ACP (Agent Client Protocol)** — one common language
that many agents understand. Built-in presets:

| Agent | Command |
|---|---|
| Claude Code | `--agent claude-code` |
| Codex | `--agent codex` |
| Gemini CLI | `--agent gemini` |
| OpenCode | `--agent opencode` |
| Cursor | `--agent cursor` |
| Copilot | `--agent copilot` |
| Goose | `--agent goose` |
| Qwen Code | `--agent qwen` |
| Any other ACP agent | `--agent-cmd "my-agent --acp"` |

Models like DeepSeek or MiniMax are not agents by themselves — they run
inside agents like OpenCode, so they work through those agents.

You need the agent already installed and signed in on your laptop.
pocket-agent does not replace your agent; it only connects your phone to it.

## Setup — easy way

You need only two things:

1. **Node.js 18 or newer** on your laptop — free from https://nodejs.org
2. **Your agent** installed on the laptop (for example Claude Code or Codex)

### Step 1 — Try it in 1 minute (demo agent)

Open two terminals on your laptop.

Terminal 1 — start the relay (it also serves the phone chat page):

```bash
npx pocket-agent relay
```

Terminal 2 — start the host with the built-in demo agent:

```bash
npx pocket-agent host --agent echo
```

A big QR code and a 6-digit code appear in terminal 2.

### Step 2 — Connect your phone

1. Open your phone camera.
2. Point it at the QR code on the laptop screen.
3. Tap the link that appears. The chat page opens in your phone browser.
   No app install needed.
4. Type a message and send. The agent reply comes back to your phone.

The QR code is valid for **2 minutes** only, for safety. If it expires,
stop the host with `Ctrl+C` and start it again to get a fresh QR code.

### Step 3 — Use your real agent

Replace `echo` with your agent:

```bash
npx pocket-agent host --agent claude-code
npx pocket-agent host --agent codex
npx pocket-agent host --agent gemini
npx pocket-agent host --agent opencode
```

To make the agent work inside a specific project folder:

```bash
npx pocket-agent host --agent claude-code --cwd ~/my-project
```

That is all. Scan, chat, work from anywhere.

## Use it from anywhere (outside your home)

In the steps above, the relay runs on your laptop, so your phone must be
able to reach it — for example on the same Wi-Fi.

To use pocket-agent from truly anywhere, put the relay on any small server
you control. The relay is one small Node process, no database:

```bash
# on your server
pocket-agent relay --port 8787

# on your laptop
pocket-agent host --relay https://your-relay.example.com --agent claude-code
```

Put the relay behind HTTPS in production. Your messages stay encrypted
either way, but HTTPS also protects the pairing step.

## How it works

1. The host on your laptop creates a private room on the relay.
2. It prints a QR code. The QR contains the room, a 6-digit pairing code
   (2-minute expiry, maximum 5 attempts), and the encryption secret inside
   the link fragment — the part after `#`, which browsers never send to a
   server.
3. Your phone scans the QR and joins the room with the code.
4. From then on, phone and laptop exchange only encrypted messages
   (AES-256-GCM) through the relay. The relay passes messages along but
   cannot read them.
5. Agent output streams back to your phone as it is produced.

## Allow / Deny, Stop, Kill

You stay in control at all times:

- **Allow / Deny** — when the agent asks permission (for example to edit a
  file or run a command), buttons appear on your phone. If you do not
  answer in time, the answer is Deny.
- **Stop** — cancels the current task. The agent stays connected.
- **Kill** — stops the agent completely from your phone.

## Security

- **End-to-end encrypted:** AES-256-GCM. The secret lives in the QR link
  fragment and never reaches the relay.
- **Short-lived pairing:** the 6-digit code expires in 2 minutes and allows
  at most 5 attempts.
- **Treat the pairing link like a password.** Anyone holding it can drive
  your agent until the host stops. Do not share screenshots of the QR code.
- **Keep the laptop awake.** If the laptop sleeps or loses internet, work
  pauses until it is back.

See [SECURITY.md](SECURITY.md) for details.

## FAQ

**Do I need to install an app on my phone?**
No. The chat opens in your phone browser after scanning the QR code.

**Does my code or chat go to a cloud service?**
Your agent and files stay on your laptop. The relay only passes encrypted
messages; it cannot read them.

**Which phone works?**
Any phone with a camera and a browser — Android or iPhone.

**The QR code expired. What now?**
Press `Ctrl+C` in the host terminal and run the host command again. A fresh
QR code appears.

**My agent is not in the list. Can I still use it?**
Yes, if it supports ACP. Use `--agent-cmd` with its ACP command:

```bash
npx pocket-agent host --agent-cmd "my-agent --acp"
```

**Can I use DeepSeek or MiniMax?**
Yes — through an agent that hosts them, such as OpenCode. Start that agent
with pocket-agent and pick the model inside the agent as usual.

**What if my laptop sleeps?**
Work pauses. Wake the laptop and the connection continues. For long tasks,
keep the laptop plugged in and awake.

**Is it free?**
Yes. MIT license, zero dependencies, plain Node.js 18+.

## Development

```bash
npm test   # 15 tests: crypto, QR, ACP, relay, permissions, CLI end-to-end
```

## License

MIT © Lavish Gangwar
