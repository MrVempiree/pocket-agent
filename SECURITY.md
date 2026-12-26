# Security

pocket-agent lets a paired phone drive an AI agent on your laptop. Treat the
pairing link like a password.

- Pairing uses a QR code / link with a 6-digit code that expires in 2 minutes
  and locks after 5 wrong attempts.
- Messages are end-to-end encrypted (AES-256-GCM). The secret travels in the
  link fragment (`#...`), which browsers never send to the relay, so the relay
  only forwards opaque envelopes it cannot read.
- Agent permission requests appear on the phone as Allow / Deny and time out
  to Deny after 2 minutes.
- The phone has Stop (cancel) and Kill (stop the agent and host) buttons.
- Only pair your own phone. Anyone with the link can drive your agent until
  the host stops. Keep the laptop awake and locked when you step away.

Report vulnerabilities privately to the repository owner instead of opening a
public issue with exploit details.
