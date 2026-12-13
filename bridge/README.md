# Windows ConnectRPC Bridge (`bridge/`)

Lightweight Node.js/TypeScript daemon running on your Windows desktop that auto-discovers Antigravity's local Language Server (`language_server*.exe` / `agy.exe`), translates ConnectRPC calls into a clean stateful REST + WebSocket API, and pairs with the Android app via QR code.

## Commands

```powershell
# 1. Install dependencies (Node.js 20+)
npm install

# 2. Run built-in ConnectRPC discovery & schema probe
npm run probe

# 3. Start bridge daemon (watch mode)
npm run dev

# Or compile & run production build:
npm run build
npm run start:prod
```

For a zero-dependency quick check before installing Node.js:
```powershell
.\scripts\probe.ps1
```

## Environment Variables (Optional Overrides)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `BRIDGE_PORT` | `4780` | Port exposed to Tailscale / LAN |
| `BRIDGE_HOST` | `0.0.0.0` | Bind interface |
| `BRIDGE_PUBLIC_HOST` | Auto-detected (prefers Tailscale `100.x.x.x`, then LAN IP) | Host embedded in pairing QR code |
| `BRIDGE_TOKEN` | Auto-generated in `.bridge-secret.json` | Bearer token required by Android app |
| `LS_PORT` | Auto-discovered | Manual override for Antigravity Language Server port |
| `LS_CSRF_TOKEN` | Auto-discovered | Manual override for `--csrf_token` |
| `LS_PROTOCOL` | `https` then `http` | Force `https` or `http` for local LS |
| `LS_SERVICE_PREFIX` | `exa.language_server_pb.LanguageServerService` | Override ConnectRPC service path |

## Endpoints

All `/api/*` and `/ws` endpoints require `Authorization: Bearer <token>` (or `?token=<token>` on WebSocket).

- `GET /health` — Unauthenticated liveness probe
- `GET /api/status` — Bridge & discovered Language Server status
- `POST /api/rediscover` — Force immediate Windows LS re-discovery
- `GET /api/conversations` — List all Antigravity GUI conversations
- `POST /api/conversations` — Start a new conversation (`{ workspaceUri? }`)
- `GET /api/conversations/:id` — Fetch normalized trajectory + pending approval
- `POST /api/conversations/:id/messages` — Send a prompt (`{ text }`)
- `POST /api/conversations/:id/approve` — Approve/deny interaction (`{ stepIndex, approved, kind? }`)
- `POST /api/conversations/:id/cancel` — Cancel active generation
- `WS /ws?token=<token>&sinceSeq=<seq>` — Real-time events + missed-event replay
