# Antigravity Remote (Cross-Platform ConnectRPC Bridge + Android App & iOS/Web PWA)

A mobile-first companion for **Antigravity Desktop** featuring a lightweight desktop bridge daemon (Windows, macOS, and Linux), a **native Android app**, and a **bridge-hosted PWA for iOS / iPadOS / Web**—giving you two-way sync with your live desktop GUI chats, model selection, context attachments, lock-screen push alerts, and permission approvals without frozen mobile sessions.

> **Unofficial Companion Notice:** This project is an independent, unofficial community tool and is not affiliated with or endorsed by Google. It communicates with Antigravity Desktop's local ConnectRPC Language Server endpoints (`exa.language_server_pb.LanguageServerService`), which are internal and may change across Antigravity updates.

## Architecture

```text
[Native Android App — Kotlin/Compose]  or  [iOS / Web PWA — Served by Bridge]
        │  WebSocket (live updates) + REST (full state resync on unlock/resume)
        │  Bearer token auth over Tailscale, Cloudflare Tunnel, or LAN
        ▼
[Desktop Bridge Daemon — Node.js / TypeScript (Windows, macOS, Linux)]
        │  Auto-discovers daemon JSON / LS PID, CSRF token, and listening port
        │  Self-heals on LS restarts, caches trajectory state, fires Web Push alerts
        ▼
[Antigravity Language Server (localhost)]  ◄──►  [Antigravity Desktop GUI]
```

### Why this avoids frozen/locked sessions
- **Stateful desktop bridge:** The bridge maintains the active trajectory cache and a monotonic event sequence (`seq`). If Android kills the background socket or you switch Wi-Fi ↔ 5G, the Android app reconnects and cleanly resyncs the latest snapshot instead of getting stuck on a stale stream.
- **Auto-healing LS discovery:** Reads Antigravity 2.x daemon discovery files (`~/.gemini/antigravity/daemon/*.json`) or falls back to OS process + TCP socket inspection (`Get-CimInstance` + `Get-NetTCPConnection` on Windows; `ps` + `lsof`/`ss` on macOS and Linux) so restarts on new ephemeral ports or CSRF tokens heal automatically.
- **Mobile-first native UI:** Jetpack Compose UI with Markdown rendering, proper keyboard insets (`imePadding`), grouped Thinking / Command / Read / Edited collapsible traces, full context attachments (`+` files, images, workspace items, skills, rules, workflows, chats), model/permission controls, sticky **Approve / Deny** bars, and native Android notifications.

## Repository Layout

- [`bridge/`](bridge/README.md) — Cross-platform Node.js/TypeScript ConnectRPC auto-discovery, schema probe, HTTP/WebSocket daemon, Web Push sender, and mobile-first **iOS / Web PWA** (`bridge/pwa/`).
- [`android/`](android/README.md) — Native Kotlin + Jetpack Compose Android client with QR pairing, pull-to-refresh resync, approval notifications, and in-app APK self-updater.
- [`.github/workflows/build-android.yml`](.github/workflows/build-android.yml) — GitHub Actions workflow that builds signed release APKs and publishes GitHub Releases (`antigravity-remote.apk` + `update-manifest.json`).

## Quickstart

### 1. Probe your Antigravity Desktop instance
Make sure **Antigravity Desktop** is running on your computer, then run the built-in probe:

```powershell
# Windows zero-dependency quick check:
.\bridge\scripts\probe.ps1
```

```bash
# macOS / Linux zero-dependency quick check:
./bridge/scripts/probe.sh

# Or full Node.js ConnectRPC schema probe on any OS (recommended):
cd bridge
npm install
npm run probe
```

`npm run probe` discovers the running Language Server PID, CSRF token, and port, tests `GetAllCascadeTrajectories` and `GetCascadeTrajectory`, and writes a **token-redacted** `bridge/probe-report.json`.

### 2. Start the Desktop Bridge
```bash
cd bridge
npm run build
npm run start:prod
# Or for development with tsx watch:
npm run dev
```

The bridge prints:
- Its detected Tailscale / LAN URL (default port `4780`)
- A scannable **QR code** containing your URL and generated bearer token

> **Recommended networking:** Install [Tailscale](https://tailscale.com) on both your desktop and Android phone so the connection is WireGuard-encrypted end-to-end with zero router port forwarding.

### 3. Connect from iOS / iPadOS / Web (Built-in PWA — Zero App Store Required)
The desktop bridge automatically serves a mobile-first PWA on port `4780`:
1. **Optional (Recommended for iOS Web Push + HTTPS):** Expose the bridge over HTTPS using [Tailscale Serve](https://tailscale.com/kb/1312/serve) (stays private inside your WireGuard tailnet):
   ```bash
   tailscale serve --bg 4780
   ```
   *(Prefer not to use Tailscale? Any HTTPS tunnel—such as `cloudflared tunnel --url http://localhost:4780`—works with zero VPN app on your phone; optionally set `BRIDGE_PWA_URL=https://...` so the printed link matches your tunnel URL.)*
2. Open the **`Web / iOS PWA`** link printed by the bridge (`https://<your-host>/#token=<token>`) in **iOS Safari**.
3. Tap **Share → Add to Home Screen** and open the icon—then tap the **Bell** icon in the top bar to enable iOS lock-screen push notifications for approvals and completed runs.

### 4. Install the Native Android App
- **Option A (GitHub Releases — fastest):** Download the signed `antigravity-remote.apk` directly from this repository's [**Releases**](../../releases/latest) page and install it on your phone. Future updates can be installed in-place via the top-bar **Update** icon inside the app.
- **Option B (Android Studio):** Open the `android/` directory in Android Studio and click **Run** to install on your phone.
- **Option C (Gradle CLI):** Run `gradle assembleDebug` (or `./gradlew assembleDebug`) inside `android/` and install `android/app/build/outputs/apk/debug/app-debug.apk`.

Open **Antigravity Remote** on Android, tap **Scan Pairing QR** (or paste your bridge URL + token), and start driving your desktop chats natively.
