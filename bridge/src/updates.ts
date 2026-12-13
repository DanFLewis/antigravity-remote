import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPDATES_DIR = path.resolve(__dirname, '..', 'updates');
const MANIFEST_PATH = path.join(UPDATES_DIR, 'update-manifest.json');
const APK_PATH = path.join(UPDATES_DIR, 'antigravity-remote.apk');

export interface UpdateManifestFile {
  versionCode: number;
  versionName: string;
  apkFileName?: string;
  sha256?: string;
  publishedAt?: string;
  notes?: string;
}

export interface UpdateInfo {
  available: boolean;
  versionCode: number;
  versionName: string;
  sha256: string;
  sizeBytes: number;
  notes: string;
  publishedAt: string;
  syncError?: string;
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function ensureUpdatesDir(): void {
  if (!fs.existsSync(UPDATES_DIR)) {
    fs.mkdirSync(UPDATES_DIR, { recursive: true });
  }
}

/**
 * Reads staged APK + update-manifest.json from bridge/updates/.
 */
export async function getLocalUpdateInfo(): Promise<UpdateInfo> {
  if (!fs.existsSync(APK_PATH) || !fs.existsSync(MANIFEST_PATH)) {
    return {
      available: false,
      versionCode: 0,
      versionName: '',
      sha256: '',
      sizeBytes: 0,
      notes: '',
      publishedAt: '',
    };
  }

  const stat = fs.statSync(APK_PATH);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as UpdateManifestFile;
  const sha256 = manifest.sha256 || (await sha256File(APK_PATH));

  return {
    available: true,
    versionCode: Number(manifest.versionCode) || 0,
    versionName: String(manifest.versionName ?? ''),
    sha256,
    sizeBytes: stat.size,
    notes: String(manifest.notes ?? ''),
    publishedAt: String(manifest.publishedAt ?? stat.mtime.toISOString()),
  };
}

/**
 * Pulls the latest signed APK + update-manifest.json from GitHub Releases into bridge/updates/
 * using the desktop's GitHub CLI (`gh`). Safe to call even if `gh` isn't installed.
 */
export async function syncUpdateFromGitHub(): Promise<UpdateInfo> {
  ensureUpdatesDir();

  const repoOverride = process.env.GITHUB_REPO?.trim();
  const args = [
    'release',
    'download',
    '--clobber',
    '--pattern',
    'antigravity-remote.apk',
    '--pattern',
    'update-manifest.json',
    '--dir',
    UPDATES_DIR,
  ];
  if (repoOverride) {
    args.push('--repo', repoOverride);
  }

  let syncError: string | undefined;
  try {
    await execFileAsync('gh', args, {
      cwd: path.resolve(__dirname, '..', '..'),
      timeout: 60_000,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    syncError = `GitHub sync skipped: ${msg.split('\n')[0]}`;
  }

  const info = await getLocalUpdateInfo();
  return syncError ? { ...info, syncError } : info;
}

/**
 * Streams the staged APK binary to the Android client with exact Content-Length for progress UI.
 */
export async function streamUpdateApk(res: http.ServerResponse): Promise<void> {
  if (!fs.existsSync(APK_PATH)) {
    const payload = JSON.stringify({ error: 'No staged APK available in bridge/updates/.' });
    res.writeHead(404, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
    return;
  }

  const stat = fs.statSync(APK_PATH);
  const info = await getLocalUpdateInfo();

  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': stat.size,
    'Content-Disposition': 'attachment; filename="antigravity-remote.apk"',
    'Cache-Control': 'no-store',
    ...(info.sha256 ? { 'X-APK-SHA256': info.sha256 } : {}),
  });

  const stream = fs.createReadStream(APK_PATH);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500);
    }
    res.end();
  });
  stream.pipe(res);
}
