# Second Bridge Setup Handoff (Antigravity Remote)

> Paste or point another Antigravity session on your second computer (Windows, macOS, or Linux) to this file so it can clone, verify, and start a second bridge on the same Tailscale network.

## Goal

Set up and run a second instance of `DanFLewis/antigravity-remote`'s desktop bridge on this machine so the user can switch between hosts from the **Antigravity Remote** Android app over Tailscale.

## Prerequisites

1. **Antigravity Desktop** is installed and running on this machine.
2. **Node.js 20+** and **git** are installed.
3. **Tailscale** is installed and signed in to the **same tailnet** as the phone and the primary bridge host.

Check Tailscale status and grab this machine's Tailscale IPv4 address (`100.x.y.z`):

```powershell
# Windows (PowerShell 5.1)
tailscale status; tailscale ip -4
```

```bash
# macOS / Linux
tailscale status && tailscale ip -4
```

## Setup Steps

### Option A: Windows (PowerShell 5.1)

> **PowerShell 5.1 notes:** Use `npm.cmd` (not `npm`), chain commands with `;` (not `&&`/`||`), and check `$LASTEXITCODE`.

```powershell
# 1. Clone the repository (adjust parent directory if needed)
git clone https://github.com/DanFLewis/antigravity-remote.git
Set-Location .\antigravity-remote\bridge

# 2. Install dependencies
npm.cmd install

# 3. Probe Antigravity Desktop Language Server discovery
npm.cmd run probe
# Confirm probe output finds the running LS PID, port, and succeeds on GetAllCascadeTrajectories.

# 4. Build TypeScript
npm.cmd run build

# 5. Start the bridge daemon (prints Tailscale URL, pairing link, and QR code)
npm.cmd run start:prod
```

If port `4780` is blocked from other Tailscale devices by Windows Defender Firewall, allow inbound TCP `4780` on the Tailscale interface/network (admin PowerShell):

```powershell
New-NetFirewallRule -DisplayName "Antigravity Remote Bridge" -Direction Inbound -Protocol TCP -LocalPort 4780 -Action Allow -Profile Any
```

### Option B: macOS / Linux

```bash
# 1. Clone the repository (adjust parent directory if needed)
git clone https://github.com/DanFLewis/antigravity-remote.git
cd antigravity-remote/bridge

# 2. Install dependencies
npm install

# 3. Probe Antigravity Desktop Language Server discovery
npm run probe

# 4. Build TypeScript
npm run build

# 5. Start the bridge daemon (prints Tailscale URL, pairing link, and QR code)
npm run start:prod
```

### Optional Environment Variables

- `PORT` — Override listen port (default `4780`).
- `BRIDGE_PUBLIC_HOST` — Override the preferred host/IP embedded in the printed QR code and pairing URL if auto-detection picks a LAN IP instead of your Tailscale IP (`100.x.y.z`).
- `BRIDGE_PWA_URL` — Override the printed `Web / iOS PWA` base URL (e.g., if running `tailscale serve --bg 4780`).

Example (PowerShell 5.1):

```powershell
$env:BRIDGE_PUBLIC_HOST = (tailscale ip -4 | Select-Object -First 1).Trim()
npm.cmd run start:prod
```

Example (macOS / Linux):

```bash
BRIDGE_PUBLIC_HOST="$(tailscale ip -4 | head -n 1)" npm run start:prod
```

### Optional: HTTPS via Tailscale Serve (for iOS PWA / Web Push)

```bash
tailscale serve --bg 4780
```

## Verification Checks

Run these locally after `npm run start:prod` is running (never echo the raw bearer token into public logs, issues, or commits):

### Windows (PowerShell 5.1)

```powershell
# 1. Unauthenticated health check (expect ok = true and this machine's hostname)
Invoke-RestMethod http://127.0.0.1:4780/health

# 2. Authenticated LS connectivity check (expect connected = true)
$secret = Get-Content .\.bridge-secret.json -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Bearer $($secret.token)" }
Invoke-RestMethod http://127.0.0.1:4780/api/status -Headers $headers

# 3. Same check over Tailscale IP (replace 100.x.y.z)
$tsIp = (tailscale ip -4 | Select-Object -First 1).Trim()
Invoke-RestMethod "http://${tsIp}:4780/health"
```

### macOS / Linux

```bash
# 1. Unauthenticated health check
curl -s http://127.0.0.1:4780/health

# 2. Authenticated LS connectivity check
TOKEN="$(node -e "console.log(JSON.parse(require('fs').readFileSync('.bridge-secret.json','utf8')).token)")"
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4780/api/status

# 3. Same check over Tailscale IP
TS_IP="$(tailscale ip -4 | head -n 1)"
curl -s "http://${TS_IP}:4780/health"
```

## Pair This Machine as a Second Host in the Android App

Once the bridge is running and printing its Tailscale URL + QR code:

1. Open **Antigravity Remote** on your Android phone (update to the latest APK via the top-bar Update icon if you haven't already).
2. Tap the **current host name** in the top bar to open **Switch Host**.
3. Tap **Add Host (Scan or Import QR)**.
4. Pair using any of the three methods:
   - **Scan Pairing QR Code** — Point the camera at the terminal QR code.
   - **Import QR Image** — Pick a screenshot of the terminal QR code from your gallery/files (dark-mode terminal QR screenshots are supported automatically).
   - **Paste Pairing Link / JSON** — Paste the printed `Web / iOS PWA` URL (`http://<tailscale-ip>:4780/#token=...`) or the raw QR JSON into the **Bridge URL** field and the app will auto-fill URL and token.
5. After connecting, tap the host name in the top bar anytime to switch between machines on your tailnet.

## Troubleshooting

- **`connected: false` or LS not found:** Confirm Antigravity Desktop is open and signed in, then re-run `npm run probe` and click the **Search / Re-discover** icon or `POST /api/rediscover`.
- **Phone can't reach `http://100.x.y.z:4780`:** Confirm both devices are online in `tailscale status`, verify `curl http://100.x.y.z:4780/health` works, and check the host firewall allows inbound TCP `4780`.
- **QR code doesn't scan/import from screenshot:** Crop closer to the QR code with a small quiet border around it, or paste the `Web / iOS PWA` `#token=...` URL directly into **Bridge URL**.

## Security & Git Guardrails

- **Never commit or share** `.bridge-secret.json`, `.bridge-push.json`, `.bridge-orchestrator.json`, or `bridge/package-lock.json`.
- **Never echo raw bearer tokens, VAPID private keys, or LS CSRF tokens** in public channels, PRs, or screenshots posted publicly.
- If a token is ever exposed, stop the bridge, delete `bridge/.bridge-secret.json`, restart the bridge to rotate it, and re-pair the host.
