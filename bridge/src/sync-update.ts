import { syncUpdateFromGitHub } from './updates.js';

async function main() {
  console.log('Syncing latest Android APK release from GitHub...');
  const info = await syncUpdateFromGitHub();
  if (info.syncError) {
    console.warn(`[WARN] ${info.syncError}`);
  }
  if (info.available) {
    console.log(
      `[OK] Staged v${info.versionName} (code ${info.versionCode}), ${(info.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
    );
  } else {
    console.log('[INFO] No APK staged in bridge/updates/ yet.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
