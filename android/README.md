# Native Android App (`android/`)

Native Kotlin + Jetpack Compose (Material 3) companion app for **Antigravity Remote**.

## Features
- **One-scan QR pairing** (ZXing embedded) + manual URL/token entry
- **Auto-resync on resume/unlock:** Reconnects WebSocket and fetches fresh REST snapshots automatically so sessions never freeze or require refreshing
- **Mobile-first chat UI:** Proper IME keyboard insets (`imePadding`), collapsible Thinking / Command / Diff / Tool cards, and a sticky **Approve / Deny** bar
- **Native notifications:** High-priority alerts when your desktop agent pauses for command/file approval or finishes a task
- **In-app self-updater:** Checks the Windows bridge (`GET /api/update` or `POST /api/update/sync` to fetch the latest GitHub Release), verifies SHA-256 while downloading, and launches Android's package installer in-place.

## Build & Install

### Option 1: GitHub Actions (Signed Release — enables in-app self-updates)
Every push to `main` touching `android/` runs `.github/workflows/build-android.yml`, signs `antigravity-remote.apk` with the persistent repository keystore, increments `versionCode`, and publishes a GitHub Release (`antigravity-remote.apk` + `update-manifest.json`). Once installed once, all future updates install in-place from the top-bar update icon inside the app.

### Option 2: Android Studio (Windows)
1. Open the `android/` directory in **Android Studio**.
2. Wait for Gradle sync to finish (JDK 17, Android SDK 35).
3. Connect your Android device (USB debugging or Wireless Debugging) and click **Run**.

### Option 3: Command Line
```bash
cd android
gradle assembleDebug
# APK output: android/app/build/outputs/apk/debug/app-debug.apk
```
