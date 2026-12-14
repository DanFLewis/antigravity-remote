# Cross-Platform ConnectRPC Bridge (`bridge/`)

Lightweight Node.js/TypeScript daemon running on your **Windows, macOS, or Linux** desktop that auto-discovers Antigravity's local Language Server (via `~/.gemini/antigravity/daemon/*.json` or OS process + socket inspection), translates ConnectRPC calls into a clean stateful REST + WebSocket API, and pairs with the Android app via QR code.

## Commands

```bash
# 1. Install dependencies (Node.js 20+)
npm install

# 2. Run built-in ConnectRPC discovery & schema probe
npm run probe

# 3. Sync latest signed Android APK release from GitHub (optional, also triggerable from phone)
npm run update:sync

# 4. Build and run production bridge daemon:
npm run build
npm run start:prod

# Or start in watch mode for development:
npm run dev
```

For zero-dependency quick checks before installing Node.js:
- **Windows (PowerShell):** `.\scripts\probe.ps1`
- **macOS / Linux (Bash):** `./scripts/probe.sh`

## Environment Variables (Optional Overrides)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `BRIDGE_PORT` | `4780` | Port exposed to Tailscale / LAN |
| `BRIDGE_HOST` | `0.0.0.0` | Bind interface |
| `BRIDGE_PUBLIC_HOST` | Auto-detected (prefers Tailscale `100.x.x.x`, then LAN IP) | Host embedded in pairing QR code |
| `BRIDGE_PWA_URL` | `http://<BRIDGE_PUBLIC_HOST>:<BRIDGE_PORT>` | Public/HTTPS base URL printed for the one-tap iOS/Web PWA pairing link (e.g. `https://my-pc.tailnet.ts.net`) |
| `PUSH_SUBJECT` | `mailto:antigravity-remote@localhost` | VAPID subject identifier for Web Push notifications |
| `BRIDGE_TOKEN` | Auto-generated in `.bridge-secret.json` | Bearer token required by Android app |
| `GITHUB_REPO` | Auto-detected from `git remote` (fallback: `DanFLewis/antigravity-remote`) | Repo used by `POST /api/update/sync` (HTTPS Releases + `gh` CLI fallback) |
| `LS_DAEMON_DIR` | `~/.gemini/antigravity/daemon` | Override Antigravity 2.x daemon discovery directory |
| `LS_PORT` | Auto-discovered | Manual override for Antigravity Language Server port |
| `LS_CSRF_TOKEN` | Auto-discovered | Manual override for `--csrf_token` |
| `LS_PROTOCOL` | `https` then `http` | Force `https` or `http` for local LS |
| `LS_SERVICE_PREFIX` | `exa.language_server_pb.LanguageServerService` | Override ConnectRPC service path |

## Endpoints

All `/api/*` and `/ws` endpoints require `Authorization: Bearer <token>` (or `?token=<token>` on WebSocket).

- `GET /` — Built-in mobile-first iOS / Web PWA shell (static assets only; all data/APIs require Bearer auth)
- `GET /health` — Unauthenticated liveness probe
- `GET /api/status` — Bridge & discovered Language Server status
- `POST /api/rediscover` — Force immediate Language Server re-discovery
- `GET /api/push/vapid-key` — Return VAPID public key for Web Push subscription
- `POST /api/push/subscribe` / `POST /api/push/unsubscribe` — Register/remove a browser/iOS PWA Web Push subscription
- `POST /api/push/test` — Send a test Web Push alert to all subscribed devices
- `GET /api/update` — Return staged APK version metadata (`bridge/updates/update-manifest.json`)
- `POST /api/update/sync` — Pull the latest signed GitHub Release APK into `bridge/updates/` via direct HTTPS (with `gh` CLI fallback)
- `GET /api/update/apk` — Stream staged `antigravity-remote.apk` with `Content-Length` and `X-APK-SHA256`
- `GET /api/models` — List available Antigravity models & remaining quota metadata
- `GET /api/orchestrator` / `POST /api/orchestrator` — Read/update desktop Orchestrator model & executor model settings
- `GET /api/usage` — Return live 5h/weekly quota buckets, plan credits, and per-model remaining quota
- `GET /api/permissions` / `POST /api/permissions` — Read/update desktop agent permission preset mode
- `GET /api/context` — Enumerate attachable workspace files, skills, rules, workflows, and conversations
- `GET /api/conversations` — List all Antigravity GUI conversations (hides archived & internal subagent chats by default)
- `POST /api/conversations` — Start a new conversation (`{ workspaceUri? }`)
- `GET /api/conversations/:id` — Fetch normalized trajectory, queued messages, and pending approval
- `POST /api/conversations/:id/messages` — Send or queue a prompt (`{ text, model?, deliveryStrategy?, media?, contextItems? }`)
- `POST /api/conversations/:id/queue/send-now` — Promote a queued message to inject immediately (`{ stepIndex, model? }`)
- `POST /api/conversations/:id/queue/delete` — Remove a queued message (`{ stepIndex }`)
- `POST /api/conversations/:id/approve` — Approve/deny interaction (`{ stepIndex, approved, kind? }`)
- `POST /api/conversations/:id/cancel` — Cancel active generation
- `WS /ws?token=<token>&sinceSeq=<seq>` — Real-time events + missed-event replay
