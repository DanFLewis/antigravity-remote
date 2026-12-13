# Native Android App (`android/`)

Native Kotlin + Jetpack Compose (Material 3) companion app for **Antigravity Remote**.

## Features
- **One-scan QR pairing** (ZXing embedded) + manual URL/token entry
- **Auto-resync on resume/unlock:** Reconnects WebSocket and fetches fresh REST snapshots automatically so sessions never freeze or require refreshing
- **Mobile-first chat UI:** Markdown rendering, proper IME keyboard insets (`imePadding`), grouped Thinking / Command / Read / Edited collapsible traces, full context attachments (`+`), model/permission controls, and a sticky **Approve / Deny** bar
- **Native notifications:** High-priority alerts when your desktop agent pauses for command/file approval or finishes a task
- **In-app self-updater:** Checks the desktop bridge (`GET /api/update` or `POST /api/update/sync` to fetch the latest GitHub Release), verifies SHA-256 while downloading, and launches Android's package installer in-place.

## Build & Install

### Option 1: GitHub Releases (Signed Release — enables in-app self-updates)
Download `antigravity-remote.apk` directly from the repository's [**Releases**](../releases/latest) page. Every push to `main` touching `android/` runs `.github/workflows/build-android.yml`, signs `antigravity-remote.apk` with the repository keystore, increments `versionCode`, and publishes a new GitHub Release. Once installed once, future updates install in-place from the top-bar update icon inside the app.

### Option 2: Android Studio (Windows, macOS, or Linux)
1. Open the `android/` directory in **Android Studio**.
2. Wait for Gradle sync to finish (JDK 17, Android SDK 35).
3. Connect your Android device (USB debugging or Wireless Debugging) and click **Run**.

### Option 3: Command Line
```bash
cd android
gradle assembleDebug
# APK output: android/app/build/outputs/apk/debug/app-debug.apk
```
