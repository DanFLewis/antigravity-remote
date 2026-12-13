# Antigravity Remote (Windows ConnectRPC Bridge + Native Android App)

A mobile-first native Android companion app and lightweight Windows bridge daemon that connects directly to your running **Windows Antigravity Desktop** Language Server over **ConnectRPC**—giving you two-way sync with your live desktop GUI chats without the mobile browser layout issues or locked/frozen web sessions.

## Architecture

```text
[Native Android App — Kotlin + Jetpack Compose]
        │  WebSocket (live updates) + REST (full state resync on unlock/resume)
        │  Bearer token auth (QR pairing) over Tailscale or LAN
        ▼
[Windows Bridge Daemon — Node.js / TypeScript]
        │  Auto-discovers LS PID, --csrf_token, and listening port via CIM/TCP
        │  Self-heals on LS restarts, caches trajectory state, fires alerts
        ▼
[Antigravity Windows Language Server (localhost)]  ◄──►  [Antigravity Windows GUI]
```

### Why this avoids frozen/locked sessions
- **Stateful desktop bridge:** The bridge maintains the active trajectory cache and a monotonic event sequence (`seq`). If Android kills the background socket or you switch Wi-Fi ↔ 5G, the Android app reconnects and cleanly resyncs the latest snapshot instead of getting stuck on a stale stream.
- **Auto-healing LS discovery:** If Windows `language_server*.exe` restarts on a new ephemeral port or CSRF token, the bridge automatically re-discovers it.
- **Mobile-first native UI:** Jetpack Compose UI with proper keyboard insets (`imePadding`), collapsible thinking/tool/diff cards, sticky **Approve / Deny** bars, and native Android notifications.

## Repository Layout

- [`bridge/`](bridge/README.md) — Windows Node.js/TypeScript ConnectRPC auto-discovery, built-in schema probe, and HTTP/WebSocket bridge daemon.
- [`android/`](android/README.md) — Native Kotlin + Jetpack Compose Android client with QR pairing, pull-to-refresh resync, and approval notifications.
- [`.github/workflows/build-android.yml`](.github/workflows/build-android.yml) — Optional GitHub Actions workflow to compile a downloadable debug `.apk` automatically.

## Quickstart

### 1. Probe your Windows Antigravity Desktop instance
Make sure **Antigravity** is running on your Windows PC, then run the built-in probe:

```powershell
# Zero-dependency PowerShell quick check:
.\bridge\scripts\probe.ps1

# Or full Node.js ConnectRPC schema probe (recommended):
cd bridge
npm install
npm run probe
```

`npm run probe` discovers the running Language Server PID, CSRF token, and port, tests `GetAllCascadeTrajectories` and `GetCascadeTrajectory`, and writes a **token-redacted** `bridge/probe-report.json`. If your Antigravity build uses slightly different RPC field names, inspect (or share) `probe-report.json` to tune `bridge/src/normalizer.ts`.

### 2. Start the Windows Bridge
```powershell
cd bridge
npm run dev
```

The bridge prints:
- Its detected Tailscale / LAN URL (default port `4780`)
- A scannable **QR code** containing your URL and generated bearer token

> **Recommended networking:** Install [Tailscale](https://tailscale.com) on both your Windows PC and Android phone so the connection is WireGuard-encrypted end-to-end with zero router port forwarding.

### 3. Build & Install the Android App
- **Option A (Android Studio):** Open the `android/` directory in Android Studio and click **Run** to install on your phone.
- **Option B (GitHub Actions — no local Android SDK needed):** Push this repo to GitHub and download the built `app-debug.apk` from the **Build Android APK** workflow artifact.
- **Option C (Gradle CLI):** Run `./gradlew assembleDebug` inside `android/` and install `android/app/build/outputs/apk/debug/app-debug.apk`.

Open **Antigravity Remote** on Android, tap **Scan Pairing QR** (or paste your bridge URL + token), and start driving your desktop chats natively.
