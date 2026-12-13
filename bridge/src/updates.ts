import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_GITHUB_REPO = 'DanFLewis/antigravity-remote';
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

async function resolveGitHubRepo(): Promise<string> {
  const override = process.env.GITHUB_REPO?.trim();
  if (override) return override;

  try {
    const { stdout } = await execFileAsync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: REPO_ROOT,
      timeout: 5_000,
    });
    const remote = stdout.trim();
    const match = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
    if (match?.[1]) {
      return match[1];
    }
  } catch {
    // Fall back to default repo
  }

  return DEFAULT_GITHUB_REPO;
}

async function syncViaHttps(repo: string): Promise<void> {
  const baseUrl = `https://github.com/${repo}/releases/latest/download`;
  const headers = { 'User-Agent': 'antigravity-remote-bridge' };

  const manifestRes = await fetch(`${baseUrl}/update-manifest.json`, {
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
    headers,
  });
  if (!manifestRes.ok) {
    throw new Error(`HTTP ${manifestRes.status} fetching update-manifest.json`);
  }

  const manifest = (await manifestRes.json()) as UpdateManifestFile;
  const expectedSha = manifest.sha256?.trim().toLowerCase();

  if (fs.existsSync(APK_PATH) && fs.existsSync(MANIFEST_PATH) && expectedSha) {
    try {
      const currentManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as UpdateManifestFile;
      if (
        Number(currentManifest.versionCode) === Number(manifest.versionCode) &&
        currentManifest.sha256?.trim().toLowerCase() === expectedSha
      ) {
        const localSha = (await sha256File(APK_PATH)).toLowerCase();
        if (localSha === expectedSha) {
          return;
        }
      }
    } catch {
      // Re-download if local cache check fails
    }
  }

  const apkRes = await fetch(`${baseUrl}/antigravity-remote.apk`, {
    redirect: 'follow',
    signal: AbortSignal.timeout(60_000),
    headers,
  });
  if (!apkRes.ok) {
    throw new Error(`HTTP ${apkRes.status} fetching antigravity-remote.apk`);
  }

  const apkBuffer = Buffer.from(await apkRes.arrayBuffer());
  const tmpPath = `${APK_PATH}.tmp`;
  fs.writeFileSync(tmpPath, apkBuffer);

  try {
    if (expectedSha) {
      const actualSha = (await sha256File(tmpPath)).toLowerCase();
      if (actualSha !== expectedSha) {
        throw new Error(`APK SHA-256 mismatch (expected ${expectedSha}, got ${actualSha})`);
      }
    }
    fs.renameSync(tmpPath, APK_PATH);
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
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
 * Pulls the latest signed APK + update-manifest.json from GitHub Releases into bridge/updates/.
 * Uses direct HTTPS first (zero-dependency on public repos) and falls back to `gh` CLI (useful for private forks).
 */
export async function syncUpdateFromGitHub(): Promise<UpdateInfo> {
  ensureUpdatesDir();

  const repo = await resolveGitHubRepo();
  let syncError: string | undefined;

  try {
    await syncViaHttps(repo);
  } catch (httpsErr) {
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
      '--repo',
      repo,
    ];
    try {
      await execFileAsync('gh', args, {
        cwd: REPO_ROOT,
        timeout: 60_000,
      });
    } catch (ghErr) {
      const httpsMsg = httpsErr instanceof Error ? httpsErr.message : String(httpsErr);
      const ghMsg = ghErr instanceof Error ? ghErr.message : String(ghErr);
      syncError = `GitHub sync skipped: ${httpsMsg.split('\n')[0]} (gh fallback: ${ghMsg.split('\n')[0]})`;
    }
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
