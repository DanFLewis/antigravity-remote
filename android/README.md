# Native Android App (`android/`)

Native Kotlin + Jetpack Compose (Material 3) companion app for **Antigravity Remote**.

## Features
- **One-scan QR pairing** (ZXing embedded) + manual URL/token entry
- **Auto-resync on resume/unlock:** Reconnects WebSocket and fetches fresh REST snapshots automatically so sessions never freeze or require refreshing
- **Mobile-first chat UI:** Proper IME keyboard insets (`imePadding`), collapsible Thinking / Command / Diff / Tool cards, and a sticky **Approve / Deny** bar
- **Native notifications:** High-priority alerts when your desktop agent pauses for command/file approval or finishes a task

## Build & Install

### Option 1: Android Studio (Windows)
1. Open the `android/` directory in **Android Studio**.
2. Wait for Gradle sync to finish (JDK 17, Android SDK 35).
3. Connect your Android device (USB debugging or Wireless Debugging) and click **Run**.

### Option 2: GitHub Actions (No local Android SDK needed)
Push this repository to GitHub and trigger the **Build Android APK** workflow (`.github/workflows/build-android.yml`). Download `app-debug.apk` from the workflow artifacts and install it on your phone.

### Option 3: Command Line
```bash
cd android
gradle assembleDebug
# APK output: android/app/build/outputs/apk/debug/app-debug.apk
```
