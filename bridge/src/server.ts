import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import qrcode from 'qrcode-terminal';
import { WebSocketServer, WebSocket } from 'ws';
import { ConnectRpcClient, ConnectRpcError } from './connectrpc.js';
import { WebPushManager, type PushSubscriptionRecord } from './push.js';
import { extractSlashCommands } from './normalizer.js';
import { BridgeStateManager } from './state.js';
import { getLocalUpdateInfo, streamUpdateApk, syncUpdateFromGitHub } from './updates.js';
import type {
  BridgeEvent,
  ContextAttachment,
  ContextCatalog,
  ContextCatalogEntry,
  FileContentResponse,
  MediaAttachment,
  ModelOption,
  OrchestratorSettings,
  OrchestratorSettingsState,
  PairingPayload,
  PermissionPresetOption,
  PermissionSettingsState,
  QuotaBucket,
  QuotaGroup,
  SlashCommandInfo,
  UsageCredits,
  UsageSummary,
} from './types.js';

function parseFileRequestPath(rawInput: string): {
  localPath: string;
  highlightStart?: number;
  highlightEnd?: number;
} {
  const trimmed = rawInput.trim();
  const hashIdx = trimmed.indexOf('#');
  const mainPart = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const fragment = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : '';
  let highlightStart: number | undefined;
  let highlightEnd: number | undefined;
  const lineMatch = fragment.match(/^L(\d+)(?:-L?(\d+))?$/i);
  if (lineMatch) {
    highlightStart = Number(lineMatch[1]);
    highlightEnd = lineMatch[2] ? Number(lineMatch[2]) : highlightStart;
  }
  const localPath = fileUriToLocalPath(mainPart) ?? path.normalize(mainPart);
  return { localPath, highlightStart, highlightEnd };
}

function isSensitiveFilePath(realPath: string): boolean {
  const norm = realPath.replace(/\\/g, '/').toLowerCase();
  const base = path.posix.basename(norm);
  if (
    base === '.bridge-secret.json' ||
    base === '.bridge-push.json' ||
    base === '.bridge-orchestrator.json' ||
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.keystore') ||
    base.endsWith('.jks') ||
    base.endsWith('.pem') ||
    base.endsWith('.key') ||
    base.endsWith('.p12') ||
    base.startsWith('id_rsa') ||
    base.startsWith('id_ed25519') ||
    norm.endsWith('/.git/config')
  ) {
    return true;
  }
  return false;
}

function detectLanguageByExt(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.tsx':
      return 'typescript';
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.kt':
    case '.kts':
      return 'kotlin';
    case '.java':
      return 'java';
    case '.py':
      return 'python';
    case '.json':
      return 'json';
    case '.md':
    case '.markdown':
      return 'markdown';
    case '.css':
      return 'css';
    case '.html':
    case '.htm':
      return 'html';
    case '.xml':
      return 'xml';
    case '.yml':
    case '.yaml':
      return 'yaml';
    case '.sh':
      return 'bash';
    case '.ps1':
      return 'powershell';
    case '.sql':
      return 'sql';
    case '.cpp':
    case '.cc':
    case '.cxx':
    case '.hpp':
    case '.h':
    case '.c':
      return 'cpp';
    case '.rs':
      return 'rust';
    case '.go':
      return 'go';
    case '.toml':
      return 'toml';
    case '.gradle':
      return 'gradle';
    default:
      return 'text';
  }
}

function getImageMimeByExt(fileName: string): string | null {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.svg':
      return 'image/svg+xml';
    default:
      return null;
  }
}

async function resolveAvailableSlashCommands(
  client: ConnectRpcClient,
  cascadeId: string,
  text: string
): Promise<SlashCommandInfo[] | undefined> {
  if (!text.includes('/')) return undefined;
  const raw = await client.getSlashCommands(cascadeId).catch(() => ({}));
  const { infos } = extractSlashCommands(raw);
  return infos.length > 0 ? infos : undefined;
}

const PERMISSION_PRESETS: PermissionPresetOption[] = [
  {
    id: 'AGENT_PERMISSION_PRESET_REQUEST_REVIEW',
    label: 'Request Review',
    description: 'Ask before running commands or accessing non-workspace files.',
  },
  {
    id: 'AGENT_PERMISSION_PRESET_DEFAULT',
    label: 'Default',
    description: 'Balanced review with standard safe read/sandbox defaults.',
  },
  {
    id: 'AGENT_PERMISSION_PRESET_VETTED',
    label: 'Vetted',
    description: 'Auto-approve vetted/allowlisted tools and sandboxed commands.',
  },
  {
    id: 'AGENT_PERMISSION_PRESET_TURBO',
    label: 'Turbo',
    description: 'Auto-proceed most commands and edits except blocked actions.',
  },
  {
    id: 'AGENT_PERMISSION_PRESET_AUTO',
    label: 'Auto',
    description: 'Full auto-execution mode.',
  },
];

const IGNORED_SCAN_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.gradle',
  '.idea',
  '.next',
  'target',
  'out',
]);

function fileUriToLocalPath(rawUri?: string): string | undefined {
  if (!rawUri) return undefined;
  let cleaned = rawUri.trim();
  if (cleaned.startsWith('file:///')) {
    cleaned = cleaned.slice('file:///'.length);
    if (!/^[A-Za-z]:/.test(cleaned) && !cleaned.startsWith('/')) {
      cleaned = `/${cleaned}`;
    }
  } else if (cleaned.startsWith('file://')) {
    cleaned = cleaned.slice('file://'.length);
  }
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // Keep raw
  }
  return path.normalize(cleaned);
}

function scanWorkspaceContext(
  rootDir: string,
  query: string
): { files: ContextCatalogEntry[]; directories: ContextCatalogEntry[] } {
  const files: ContextCatalogEntry[] = [];
  const directories: ContextCatalogEntry[] = [];
  if (!fs.existsSync(rootDir)) {
    return { files, directories };
  }

  const needle = query.trim().toLowerCase();
  const queue: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];
  let visitedDirs = 0;
  const deadlineMs = Date.now() + (needle ? 1200 : 350);

  while (
    queue.length > 0 &&
    visitedDirs < (needle ? 5000 : 1500) &&
    Date.now() < deadlineMs &&
    (files.length < 40 || directories.length < 25)
  ) {
    const current = queue.shift()!;
    visitedDirs++;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      if (IGNORED_SCAN_DIRS.has(entry.name)) continue;

      const fullPath = path.join(current.dir, entry.name);
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const matches = !needle || rel.toLowerCase().includes(needle);

      if (entry.isDirectory()) {
        if (matches && directories.length < 25) {
          directories.push({
            type: 'directory',
            label: entry.name,
            subtitle: rel,
            uri: pathToFileURL(fullPath).href,
          });
        }
        if (current.depth < 4) {
          queue.push({ dir: fullPath, depth: current.depth + 1 });
        }
      } else if (entry.isFile() && matches && files.length < 40) {
        files.push({
          type: 'file',
          label: entry.name,
          subtitle: rel,
          uri: pathToFileURL(fullPath).href,
        });
      }
    }
  }

  return { files, directories };
}

function extractModelCatalog(raw: Record<string, unknown>): {
  models: ModelOption[];
  supportedMimeTypes: string[];
} {
  const configs = Array.isArray(raw.clientModelConfigs)
    ? (raw.clientModelConfigs as Array<Record<string, unknown>>)
    : [];
  const mimeSet = new Set<string>();
  const models: ModelOption[] = [];

  for (const cfg of configs) {
    const modelOrAlias =
      cfg.modelOrAlias && typeof cfg.modelOrAlias === 'object'
        ? (cfg.modelOrAlias as Record<string, unknown>)
        : {};
    const id = typeof modelOrAlias.model === 'string' ? modelOrAlias.model : '';
    const label = typeof cfg.label === 'string' ? cfg.label : id;
    if (!id) continue;

    const mimeMap =
      cfg.supportedMimeTypes && typeof cfg.supportedMimeTypes === 'object'
        ? (cfg.supportedMimeTypes as Record<string, unknown>)
        : {};
    const supportedMimeTypes = Object.keys(mimeMap).filter((k) => Boolean(mimeMap[k]));
    for (const m of supportedMimeTypes) mimeSet.add(m);

    const quota =
      cfg.quotaInfo && typeof cfg.quotaInfo === 'object'
        ? (cfg.quotaInfo as Record<string, unknown>)
        : {};

    models.push({
      id,
      label,
      supportsImages: Boolean(cfg.supportsImages),
      supportedMimeTypes,
      remainingFraction:
        typeof quota.remainingFraction === 'number' ? quota.remainingFraction : undefined,
      resetTime: typeof quota.resetTime === 'string' ? quota.resetTime : undefined,
      tagTitle: typeof cfg.tagTitle === 'string' ? cfg.tagTitle : undefined,
      tagDescription: typeof cfg.tagDescription === 'string' ? cfg.tagDescription : undefined,
    });
  }

  return { models, supportedMimeTypes: Array.from(mimeSet).sort() };
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function extractUsageSummary(
  quotaRaw: Record<string, unknown> | null,
  userStatusRaw: Record<string, unknown> | null,
  modelsRaw: Record<string, unknown> | null
): UsageSummary {
  const quotaContainer =
    quotaRaw?.response && typeof quotaRaw.response === 'object'
      ? (quotaRaw.response as Record<string, unknown>)
      : (quotaRaw ?? {});

  const rawGroups = Array.isArray(quotaContainer.groups)
    ? (quotaContainer.groups as Array<Record<string, unknown>>)
    : [];

  const groups: QuotaGroup[] = [];
  for (const g of rawGroups) {
    const rawBuckets = Array.isArray(g.buckets)
      ? (g.buckets as Array<Record<string, unknown>>)
      : [];
    const buckets: QuotaBucket[] = [];
    for (const b of rawBuckets) {
      const frac = asOptionalNumber(b.remainingFraction);
      if (frac === undefined) continue;
      buckets.push({
        id: typeof b.bucketId === 'string' ? b.bucketId : String(b.displayName ?? 'quota'),
        displayName:
          typeof b.displayName === 'string' ? b.displayName : String(b.window ?? 'Limit'),
        description: typeof b.description === 'string' ? b.description : undefined,
        window: typeof b.window === 'string' ? b.window : 'quota',
        remainingFraction: Math.max(0, Math.min(1, frac)),
        resetTime: typeof b.resetTime === 'string' ? b.resetTime : undefined,
      });
    }
    if (g.displayName && buckets.length > 0) {
      groups.push({
        displayName: String(g.displayName),
        description: typeof g.description === 'string' ? g.description : undefined,
        buckets,
      });
    }
  }

  const us =
    userStatusRaw?.userStatus && typeof userStatusRaw.userStatus === 'object'
      ? (userStatusRaw.userStatus as Record<string, unknown>)
      : {};
  const planStatus =
    us.planStatus && typeof us.planStatus === 'object'
      ? (us.planStatus as Record<string, unknown>)
      : {};
  const planInfo =
    planStatus.planInfo && typeof planStatus.planInfo === 'object'
      ? (planStatus.planInfo as Record<string, unknown>)
      : {};

  const planName = typeof planInfo.planName === 'string' ? planInfo.planName : undefined;
  const credits: UsageCredits = {
    planName,
    availablePromptCredits: asOptionalNumber(planStatus.availablePromptCredits),
    monthlyPromptCredits: asOptionalNumber(planInfo.monthlyPromptCredits),
    availableFlowCredits: asOptionalNumber(planStatus.availableFlowCredits),
    monthlyFlowCredits: asOptionalNumber(planInfo.monthlyFlowCredits),
  };

  const hasCredits =
    credits.availablePromptCredits !== undefined ||
    credits.availableFlowCredits !== undefined ||
    credits.monthlyPromptCredits !== undefined;

  const modelSource =
    modelsRaw ??
    (us.cascadeModelConfigData && typeof us.cascadeModelConfigData === 'object'
      ? (us.cascadeModelConfigData as Record<string, unknown>)
      : null);
  const models = modelSource
    ? extractModelCatalog(modelSource).models.filter((m) => m.remainingFraction !== undefined)
    : [];

  return {
    fetchedAt: new Date().toISOString(),
    planName,
    credits: hasCredits ? credits : undefined,
    groups,
    models,
    description:
      typeof quotaContainer.description === 'string' ? quotaContainer.description : undefined,
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = path.resolve(__dirname, '..', '.bridge-secret.json');

const PORT = Number(process.env.BRIDGE_PORT ?? 4780);
const HOST = process.env.BRIDGE_HOST ?? '0.0.0.0';

function loadOrCreateToken(): string {
  if (process.env.BRIDGE_TOKEN) {
    return process.env.BRIDGE_TOKEN;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8')) as { token?: string };
      if (parsed.token && parsed.token.length >= 16) {
        return parsed.token;
      }
    }
  } catch {
    // Regenerate below
  }
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(SECRET_FILE, JSON.stringify({ token, createdAt: new Date().toISOString() }, null, 2), {
    mode: 0o600,
  });
  return token;
}

function detectReachableAddresses(): { preferred: string; tailscale?: string; lan: string[] } {
  const ifaces = os.networkInterfaces();
  let tailscale: string | undefined;
  const lan: string[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      // Tailscale uses CGNAT 100.64.0.0/10
      const parts = entry.address.split('.').map(Number);
      const isTailscaleRange = parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
      if (isTailscaleRange || /tailscale/i.test(name)) {
        tailscale = entry.address;
      } else {
        lan.push(entry.address);
      }
    }
  }

  const preferred = process.env.BRIDGE_PUBLIC_HOST ?? tailscale ?? lan[0] ?? '127.0.0.1';
  return { preferred, tailscale, lan };
}

function isDeprecatedRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\bdeprecated\b/i.test(msg);
}

const DEPRECATED_QUEUE_DELETE_MESSAGE =
  'This message is queued inside Antigravity Desktop, whose delete API is deprecated in this version. Remove or edit it on Desktop instead.';

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  };
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...corsHeaders(),
  });
  res.end(payload);
}

async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 2 * 1024 * 1024
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error(`Request body exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit.`);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function isAuthorized(req: http.IncomingMessage, url: URL, expectedToken: string): boolean {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const provided = authHeader.slice('Bearer '.length).trim();
    if (provided === expectedToken) return true;
  }
  const queryToken = url.searchParams.get('token');
  return queryToken === expectedToken;
}

const token = loadOrCreateToken();
const rpc = new ConnectRpcClient();
const state = new BridgeStateManager(rpc);
const push = new WebPushManager();

const PWA_DIR = path.resolve(__dirname, '..', 'pwa');
const PWA_ASSETS: Record<
  string,
  { file: string; contentType: string; extraHeaders?: Record<string, string> }
> = {
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/markdown.js': { file: 'markdown.js', contentType: 'text/javascript; charset=utf-8' },
  '/manifest.webmanifest': {
    file: 'manifest.webmanifest',
    contentType: 'application/manifest+json; charset=utf-8',
  },
  '/sw.js': {
    file: 'sw.js',
    contentType: 'text/javascript; charset=utf-8',
    extraHeaders: { 'Service-Worker-Allowed': '/' },
  },
  '/icon.svg': { file: 'icon.svg', contentType: 'image/svg+xml' },
  '/icon-192.png': { file: 'icon-192.png', contentType: 'image/png' },
  '/icon-512.png': { file: 'icon-512.png', contentType: 'image/png' },
  '/apple-touch-icon.png': { file: 'apple-touch-icon.png', contentType: 'image/png' },
};

function servePwaAsset(pathname: string, res: http.ServerResponse): boolean {
  const entry = PWA_ASSETS[pathname];
  if (!entry) return false;
  const fullPath = path.join(PWA_DIR, entry.file);
  if (!fs.existsSync(fullPath)) return false;

  const data = fs.readFileSync(fullPath);
  res.writeHead(200, {
    'Content-Type': entry.contentType,
    'Content-Length': data.length,
    'Cache-Control': entry.contentType.startsWith('image/') ? 'public, max-age=3600' : 'no-cache',
    ...(entry.extraHeaders ?? {}),
  });
  res.end(data);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  // Static PWA shell assets (no conversation/sensitive data; all API/WS routes stay Bearer-protected)
  if ((req.method === 'GET' || req.method === 'HEAD') && servePwaAsset(url.pathname, res)) {
    return;
  }

  // Basic health probe (unauthenticated, returns no sensitive data)
  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true, hostName: os.hostname() });
    return;
  }

  if (!isAuthorized(req, url, token)) {
    sendJson(res, 401, { error: 'Unauthorized: invalid or missing bearer token.' });
    return;
  }

  try {
    // GET /api/status
    if (req.method === 'GET' && url.pathname === '/api/status') {
      sendJson(res, 200, state.getStatus());
      return;
    }

    // POST /api/rediscover
    if (req.method === 'POST' && url.pathname === '/api/rediscover') {
      const updated = await state.forceRediscover();
      sendJson(res, 200, updated);
      return;
    }

    // GET /api/update (check staged APK version info)
    if (req.method === 'GET' && url.pathname === '/api/update') {
      const info = await getLocalUpdateInfo();
      sendJson(res, 200, info);
      return;
    }

    // POST /api/update/sync (pull latest signed GitHub Release APK onto Windows bridge)
    if (req.method === 'POST' && url.pathname === '/api/update/sync') {
      const info = await syncUpdateFromGitHub();
      sendJson(res, 200, info);
      return;
    }

    // GET /api/update/apk (stream staged APK binary to Android client)
    if (req.method === 'GET' && url.pathname === '/api/update/apk') {
      await streamUpdateApk(res);
      return;
    }

    // Web Push endpoints (iOS Home Screen PWA + desktop/Android browsers)
    if (req.method === 'GET' && url.pathname === '/api/push/vapid-key') {
      sendJson(res, 200, push.getPublicInfo());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const body = await readJsonBody(req);
      const keys =
        body.keys && typeof body.keys === 'object'
          ? (body.keys as Record<string, unknown>)
          : {};
      const sub: PushSubscriptionRecord = {
        endpoint: typeof body.endpoint === 'string' ? body.endpoint : '',
        expirationTime:
          typeof body.expirationTime === 'number' || body.expirationTime === null
            ? body.expirationTime
            : null,
        keys: {
          p256dh: typeof keys.p256dh === 'string' ? keys.p256dh : '',
          auth: typeof keys.auth === 'string' ? keys.auth : '',
        },
        userAgent: typeof body.userAgent === 'string' ? body.userAgent : undefined,
      };
      try {
        sendJson(res, 200, push.subscribe(sub));
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/push/unsubscribe') {
      const body = await readJsonBody(req);
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
      sendJson(res, 200, push.unsubscribe(endpoint));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/push/test') {
      const result = await push.notifyAll({
        title: 'Antigravity Remote',
        body: `Push alerts connected to ${os.hostname()}.`,
        tag: 'test-push',
      });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    // GET /api/models
    if (req.method === 'GET' && url.pathname === '/api/models') {
      const rawModels = await rpc.getCascadeModelConfigData();
      const { models } = extractModelCatalog(rawModels);
      state.setModelCatalog(models);
      let defaultModel = await state.getPreferredDesktopModel(models).catch(() => undefined);
      if (!defaultModel) {
        try {
          const userStatus = await rpc.getUserStatus();
          const us = (userStatus.userStatus ?? {}) as Record<string, unknown>;
          const cfgData = (us.cascadeModelConfigData ?? {}) as Record<string, unknown>;
          const def = (cfgData.defaultOverrideModelConfig ?? {}) as Record<string, unknown>;
          const moa = (def.modelOrAlias ?? {}) as Record<string, unknown>;
          if (typeof moa.model === 'string') defaultModel = moa.model;
        } catch {
          // Optional default model hint
        }
      }
      sendJson(res, 200, { models, defaultModel });
      return;
    }

    // GET /api/usage
    if (req.method === 'GET' && url.pathname === '/api/usage') {
      const [quotaRes, statusRes, modelsRes] = await Promise.allSettled([
        rpc.retrieveUserQuotaSummary(),
        rpc.getUserStatus(),
        rpc.getCascadeModelConfigData(),
      ]);
      const quotaRaw = quotaRes.status === 'fulfilled' ? quotaRes.value : null;
      const statusRaw = statusRes.status === 'fulfilled' ? statusRes.value : null;
      const modelsRaw = modelsRes.status === 'fulfilled' ? modelsRes.value : null;
      if (!quotaRaw && !statusRaw && !modelsRaw) {
        throw new Error('Failed to fetch usage summary from Language Server.');
      }
      sendJson(res, 200, extractUsageSummary(quotaRaw, statusRaw, modelsRaw));
      return;
    }

    // GET /api/orchestrator & POST /api/orchestrator
    if (req.method === 'GET' && url.pathname === '/api/orchestrator') {
      const [rawModelsRes, settingsRes] = await Promise.allSettled([
        rpc.getCascadeModelConfigData(),
        rpc.getOrchestratorSettings(),
      ]);
      const models =
        rawModelsRes.status === 'fulfilled' ? extractModelCatalog(rawModelsRes.value).models : [];
      const presets = models.filter((m) => /orchestrator/i.test(m.label));
      const settings: OrchestratorSettings =
        settingsRes.status === 'fulfilled' ? settingsRes.value : {};
      const payload: OrchestratorSettingsState = { settings, presets, models };
      sendJson(res, 200, payload);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/orchestrator') {
      const body = await readJsonBody(req);
      const orchestratorModel =
        typeof body.orchestratorModel === 'string'
          ? body.orchestratorModel.trim()
          : body.orchestratorModel === null
            ? ''
            : undefined;
      const orchestratorExecutorModel =
        typeof body.orchestratorExecutorModel === 'string'
          ? body.orchestratorExecutorModel.trim()
          : body.orchestratorExecutorModel === null
            ? ''
            : undefined;

      const updated = await rpc.updateOrchestratorSettings({
        orchestratorModel,
        orchestratorExecutorModel,
      });
      const rawModels = await rpc.getCascadeModelConfigData().catch(() => ({}));
      const models = extractModelCatalog(rawModels as Record<string, unknown>).models;
      const presets = models.filter((m) => /orchestrator/i.test(m.label));
      const payload: OrchestratorSettingsState = { settings: updated, presets, models };
      sendJson(res, 200, payload);
      return;
    }

    // GET /api/permissions
    if (req.method === 'GET' && url.pathname === '/api/permissions') {
      const rawPerms = await rpc.getPermissionSettings();
      const payload: PermissionSettingsState = {
        globalPreset:
          typeof rawPerms.globalPreset === 'string'
            ? rawPerms.globalPreset
            : 'AGENT_PERMISSION_PRESET_DEFAULT',
        globalArtifactReviewMode:
          typeof rawPerms.globalArtifactReviewMode === 'string'
            ? rawPerms.globalArtifactReviewMode
            : undefined,
        presets: PERMISSION_PRESETS,
      };
      sendJson(res, 200, payload);
      return;
    }

    // POST /api/permissions
    if (req.method === 'POST' && url.pathname === '/api/permissions') {
      const body = await readJsonBody(req);
      const preset = typeof body.preset === 'string' ? body.preset.trim() : '';
      const artifactReviewMode =
        typeof body.artifactReviewMode === 'string' ? body.artifactReviewMode.trim() : undefined;
      const validIds = new Set(PERMISSION_PRESETS.map((p) => p.id));
      if (!validIds.has(preset)) {
        sendJson(res, 400, { error: `Invalid permission preset: ${preset}` });
        return;
      }
      await rpc.updatePermissionSettings(preset, artifactReviewMode);
      const updated = await rpc.getPermissionSettings();
      const payload: PermissionSettingsState = {
        globalPreset:
          typeof updated.globalPreset === 'string' ? updated.globalPreset : preset,
        globalArtifactReviewMode:
          typeof updated.globalArtifactReviewMode === 'string'
            ? updated.globalArtifactReviewMode
            : artifactReviewMode,
        presets: PERMISSION_PRESETS,
      };
      sendJson(res, 200, payload);
      return;
    }

    // GET /api/context
    if (req.method === 'GET' && url.pathname === '/api/context') {
      const conversationId = url.searchParams.get('conversationId') ?? undefined;
      const query = url.searchParams.get('q') ?? '';
      const needle = query.trim().toLowerCase();

      const conv = conversationId
        ? state.getConversations(true).find((c) => c.id === conversationId)
        : undefined;
      const wsFromConv = fileUriToLocalPath(conv?.workspace);
      const workspaceRoot =
        wsFromConv && fs.existsSync(wsFromConv) ? wsFromConv : process.cwd();

      const { files, directories } = scanWorkspaceContext(workspaceRoot, query);

      let supportedMimeTypes: string[] = [];
      try {
        const rawModels = await rpc.getCascadeModelConfigData();
        supportedMimeTypes = extractModelCatalog(rawModels).supportedMimeTypes;
      } catch {
        // Fallback to empty
      }

      const skills: ContextCatalogEntry[] = [];
      try {
        const rawSkills = await rpc.getAllSkills();
        const list = Array.isArray(rawSkills.skills)
          ? (rawSkills.skills as Array<Record<string, unknown>>)
          : [];
        for (const s of list) {
          const name = typeof s.name === 'string' ? s.name : '';
          const desc = typeof s.description === 'string' ? s.description : '';
          const skillPath = typeof s.path === 'string' ? s.path : undefined;
          if (!name) continue;
          if (needle && !name.toLowerCase().includes(needle) && !desc.toLowerCase().includes(needle)) {
            continue;
          }
          skills.push({
            type: 'skill',
            label: name,
            subtitle: desc.slice(0, 120),
            uri: skillPath ? pathToFileURL(skillPath).href : undefined,
            content:
              typeof s.content === 'string' && s.content.length > 0
                ? s.content.slice(0, 16_000)
                : `Use skill "${name}": ${desc}`,
          });
        }
      } catch {
        // Optional
      }

      const rules: ContextCatalogEntry[] = [];
      try {
        const rawRules = await rpc.getAllRules();
        const list = Array.isArray(rawRules.memories)
          ? (rawRules.memories as Array<Record<string, unknown>>)
          : [];
        for (const r of list) {
          const title = typeof r.title === 'string' ? r.title : '';
          const scope =
            r.scope && typeof r.scope === 'object'
              ? (r.scope as Record<string, unknown>)
              : {};
          const projScope =
            scope.projectScope && typeof scope.projectScope === 'object'
              ? (scope.projectScope as Record<string, unknown>)
              : {};
          const desc = typeof projScope.description === 'string' ? projScope.description : '';
          const absUri =
            typeof projScope.absoluteFilePath === 'string'
              ? projScope.absoluteFilePath
              : undefined;
          if (!title) continue;
          if (needle && !title.toLowerCase().includes(needle) && !desc.toLowerCase().includes(needle)) {
            continue;
          }
          rules.push({
            type: 'rule',
            label: title,
            subtitle: desc.slice(0, 120),
            uri: absUri,
            content: `Apply rule "${title}": ${desc}`,
          });
        }
      } catch {
        // Optional
      }

      const workflows: ContextCatalogEntry[] = [];
      try {
        const rawWorkflows = await rpc.getAllWorkflows();
        const list = Array.isArray(rawWorkflows.workflows)
          ? (rawWorkflows.workflows as Array<Record<string, unknown>>)
          : [];
        for (const w of list) {
          const name = typeof w.name === 'string' ? w.name : '';
          const desc = typeof w.description === 'string' ? w.description : '';
          if (!name) continue;
          if (needle && !name.toLowerCase().includes(needle)) continue;
          workflows.push({
            type: 'workflow',
            label: name,
            subtitle: desc.slice(0, 120),
            content: typeof w.content === 'string' ? w.content.slice(0, 16_000) : name,
          });
        }
      } catch {
        // Optional
      }

      const conversations: ContextCatalogEntry[] = state
        .getConversations(false)
        .filter((c) => c.id !== conversationId)
        .filter((c) => !needle || c.title.toLowerCase().includes(needle))
        .slice(0, 20)
        .map((c) => ({
          type: 'conversation',
          label: c.title,
          subtitle: `${c.stepCount} steps • ${c.status}`,
          content: `Referenced conversation "${c.title}" (ID: ${c.id})`,
        }));

      const catalog: ContextCatalog = {
        workspaceRoot,
        supportedMimeTypes,
        files,
        directories,
        skills: skills.slice(0, 25),
        rules: rules.slice(0, 25),
        workflows: workflows.slice(0, 25),
        conversations,
      };
      sendJson(res, 200, catalog);
      return;
    }

    // GET /api/slash-commands
    if (req.method === 'GET' && url.pathname === '/api/slash-commands') {
      const requestedId = url.searchParams.get('conversationId')?.trim() || undefined;
      const query = (url.searchParams.get('q') ?? '').trim().toLowerCase();

      let targetCascadeId = requestedId;
      if (!targetCascadeId) {
        let convs = state.getConversations(false);
        if (convs.length === 0) {
          convs = await state.refreshConversations(false).catch(() => []);
        }
        const sorted = [...convs].sort(
          (a, b) => (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0)
        );
        targetCascadeId = sorted[0]?.id;
      }

      if (!targetCascadeId) {
        sendJson(res, 200, { commands: [] });
        return;
      }

      const raw = await rpc.getSlashCommands(targetCascadeId).catch(() => ({}));
      let commands = extractSlashCommands(raw).options;
      if (query) {
        commands = commands.filter(
          (c) =>
            c.name.toLowerCase().includes(query) ||
            c.title.toLowerCase().includes(query) ||
            c.description.toLowerCase().includes(query)
        );
      }
      sendJson(res, 200, { commands });
      return;
    }

    // GET /api/files/read
    if (req.method === 'GET' && url.pathname === '/api/files/read') {
      const rawPath = url.searchParams.get('path')?.trim() ?? '';
      if (!rawPath) {
        sendJson(res, 400, { error: 'Query parameter "path" is required.' });
        return;
      }
      const conversationId = url.searchParams.get('conversationId')?.trim() || undefined;
      const startLineParam = Number(url.searchParams.get('startLine') ?? '');
      const endLineParam = Number(url.searchParams.get('endLine') ?? '');
      const maxLinesRaw = Number(url.searchParams.get('maxLines') ?? '400');
      const maxLines = Math.max(1, Math.min(1000, Number.isFinite(maxLinesRaw) ? Math.floor(maxLinesRaw) : 400));

      const parsed = parseFileRequestPath(rawPath);
      const resolvedPath = path.resolve(parsed.localPath);
      if (!fs.existsSync(resolvedPath)) {
        sendJson(res, 404, { error: `File not found: ${path.basename(resolvedPath)}` });
        return;
      }

      const realPath = fs.realpathSync(resolvedPath);
      const stat = fs.statSync(realPath);
      if (!stat.isFile()) {
        sendJson(res, 400, { error: 'Requested path is not a regular file.' });
        return;
      }

      const candidateRoots: string[] = [
        process.cwd(),
        path.join(os.homedir(), '.gemini', 'antigravity', 'brain'),
        path.join(os.homedir(), '.gemini', 'config'),
        path.join(os.homedir(), '.gemini', 'antigravity', 'builtin'),
      ];
      if (conversationId) {
        const conv = state.getConversations(true).find((c) => c.id === conversationId);
        const convWs = fileUriToLocalPath(conv?.workspace);
        if (convWs) candidateRoots.push(convWs);
      }
      for (const wsUri of state.getAllWorkspaceRoots()) {
        const local = fileUriToLocalPath(wsUri);
        if (local) candidateRoots.push(local);
      }

      const normalizeForCheck = (p: string): string => {
        const slashes = p.replace(/\\/g, '/').replace(/\/+$/, '');
        return process.platform === 'win32' ? slashes.toLowerCase() : slashes;
      };
      const targetCheck = normalizeForCheck(realPath);
      const isAllowed = candidateRoots.some((root) => {
        try {
          const rootReal = normalizeForCheck(fs.realpathSync(root));
          return targetCheck === rootReal || targetCheck.startsWith(`${rootReal}/`);
        } catch {
          return false;
        }
      });

      if (!isAllowed) {
        sendJson(res, 403, {
          error: 'Access denied: file is outside allowed Antigravity workspace/artifact directories.',
        });
        return;
      }
      if (isSensitiveFilePath(realPath)) {
        sendJson(res, 403, {
          error: 'Access denied: sensitive file cannot be viewed remotely.',
        });
        return;
      }

      const fileName = path.basename(realPath);
      const imgMime = getImageMimeByExt(fileName);
      if (imgMime) {
        if (stat.size > 4 * 1024 * 1024) {
          sendJson(res, 415, { error: 'Image exceeds 4 MB remote viewer limit.' });
          return;
        }
        const buf = fs.readFileSync(realPath);
        const payload: FileContentResponse = {
          path: realPath.replace(/\\/g, '/'),
          name: fileName,
          language: 'image',
          isMarkdown: false,
          isImage: true,
          imageDataUrl: `data:${imgMime};base64,${buf.toString('base64')}`,
          totalLines: 0,
          startLine: 0,
          endLine: 0,
          truncated: false,
          sizeBytes: stat.size,
        };
        sendJson(res, 200, payload);
        return;
      }

      if (stat.size > 2 * 1024 * 1024) {
        sendJson(res, 415, { error: 'File exceeds 2 MB remote text viewer limit.' });
        return;
      }

      const rawBuf = fs.readFileSync(realPath);
      const sampleLen = Math.min(rawBuf.length, 4096);
      for (let i = 0; i < sampleLen; i++) {
        if (rawBuf[i] === 0) {
          sendJson(res, 415, { error: 'Binary file cannot be displayed as text.' });
          return;
        }
      }

      const fullText = rawBuf.toString('utf8');
      const allLines = fullText.replace(/\r\n/g, '\n').split('\n');
      const totalLines = allLines.length;

      let startLine = 1;
      if (Number.isFinite(startLineParam) && startLineParam >= 1) {
        startLine = Math.min(totalLines, Math.floor(startLineParam));
      } else if (parsed.highlightStart !== undefined && parsed.highlightStart > maxLines) {
        startLine = Math.max(1, Math.min(totalLines, parsed.highlightStart - 30));
      }

      let endLine = Math.min(totalLines, startLine + maxLines - 1);
      if (Number.isFinite(endLineParam) && endLineParam >= startLine) {
        endLine = Math.min(totalLines, Math.min(Math.floor(endLineParam), startLine + maxLines - 1));
      }

      const slice = allLines.slice(startLine - 1, endLine).join('\n');
      const language = detectLanguageByExt(fileName);
      const payload: FileContentResponse = {
        path: realPath.replace(/\\/g, '/'),
        name: fileName,
        language,
        isMarkdown: language === 'markdown',
        isImage: false,
        content: slice,
        totalLines,
        startLine,
        endLine,
        ...(parsed.highlightStart !== undefined ? { highlightStart: parsed.highlightStart } : {}),
        ...(parsed.highlightEnd !== undefined ? { highlightEnd: parsed.highlightEnd } : {}),
        truncated: endLine < totalLines || startLine > 1,
        sizeBytes: stat.size,
      };
      sendJson(res, 200, payload);
      return;
    }

    // GET /api/conversations
    if (req.method === 'GET' && url.pathname === '/api/conversations') {
      const includeArchived = url.searchParams.get('includeArchived') === 'true';
      const conversations = await state.refreshConversations(includeArchived);
      sendJson(res, 200, { seq: state.getStatus().seq, conversations });
      return;
    }

    // POST /api/conversations (start new)
    if (req.method === 'POST' && url.pathname === '/api/conversations') {
      const body = await readJsonBody(req);
      const workspaceUri = typeof body.workspaceUri === 'string' ? body.workspaceUri : undefined;
      const created = await rpc.startCascade(workspaceUri);
      const cascadeId =
        (typeof created.cascadeId === 'string' && created.cascadeId) ||
        (typeof created.trajectoryId === 'string' && created.trajectoryId) ||
        '';
      await state.refreshConversations();
      sendJson(res, 200, { id: cascadeId, raw: created });
      return;
    }

    // Conversation-scoped routes: /api/conversations/:id[/:action]
    const convMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)(?:\/(.+))?$/);
    if (convMatch) {
      const cascadeId = decodeURIComponent(convMatch[1]);
      const action = convMatch[2];

      if (req.method === 'GET' && !action) {
        const trajectory = await state.refreshTrajectory(cascadeId);
        state.watchConversation(cascadeId, false);
        sendJson(res, 200, { seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'GET' && action === 'subagents') {
        const live = state.getSubagentsForParent(cascadeId);
        const cached = state.getCachedTrajectory(cascadeId)?.subagents ?? [];
        const map = new Map<string, (typeof cached)[number]>();
        for (const s of cached) map.set(s.id, s);
        for (const s of live) map.set(s.id, { ...s, prompt: map.get(s.id)?.prompt ?? s.prompt });
        sendJson(res, 200, { subagents: Array.from(map.values()) });
        return;
      }

      if (req.method === 'POST' && action === 'messages') {
        const body = await readJsonBody(req, 25 * 1024 * 1024);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
        const requestedStrategy =
          body.deliveryStrategy === 'when_idle' || body.deliveryStrategy === 'next_invocation'
            ? body.deliveryStrategy
            : undefined;
        const explicitExecutor =
          typeof body.orchestratorExecutorModel === 'string' &&
          body.orchestratorExecutorModel.trim()
            ? body.orchestratorExecutorModel.trim()
            : undefined;
        const rawMedia = Array.isArray(body.media) ? body.media : [];
        const rawContext = Array.isArray(body.contextItems) ? body.contextItems : [];

        const media: MediaAttachment[] = rawMedia
          .filter(
            (m): m is Record<string, unknown> =>
              Boolean(m) &&
              typeof m === 'object' &&
              typeof (m as Record<string, unknown>).mimeType === 'string' &&
              typeof (m as Record<string, unknown>).inlineData === 'string'
          )
          .map((m) => ({
            mimeType: String(m.mimeType),
            inlineData: String(m.inlineData),
            displayName: typeof m.displayName === 'string' ? m.displayName : undefined,
            uri: typeof m.uri === 'string' ? m.uri : undefined,
          }));

        const contextItems: ContextAttachment[] = rawContext
          .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
          .map((c) => ({
            type: (typeof c.type === 'string' ? c.type : 'textBlock') as ContextAttachment['type'],
            uri: typeof c.uri === 'string' ? c.uri : undefined,
            label: typeof c.label === 'string' ? c.label : undefined,
            content: typeof c.content === 'string' ? c.content : undefined,
            startLine: typeof c.startLine === 'number' ? c.startLine : undefined,
            endLine: typeof c.endLine === 'number' ? c.endLine : undefined,
          }));

        if (!text && media.length === 0 && contextItems.length === 0) {
          sendJson(res, 400, { error: 'Message text or at least one attachment is required.' });
          return;
        }
        state.watchConversation(cascadeId);
        let currentStatus = state.getCachedTrajectory(cascadeId)?.status;
        if (!currentStatus) {
          const refreshed = await state.refreshTrajectory(cascadeId).catch(() => undefined);
          currentStatus = refreshed?.status ?? state.getConversations(true).find((c) => c.id === cascadeId)?.status;
        }
        const isBusy = currentStatus === 'running' || currentStatus === 'waiting_for_approval';

        let orchestratorExecutorModel = explicitExecutor;
        if (!orchestratorExecutorModel) {
          const orchSettings = await rpc.getOrchestratorSettings().catch(() => ({} as OrchestratorSettings));
          orchestratorExecutorModel = orchSettings.orchestratorExecutorModel;
        }

        if (requestedStrategy === 'when_idle' || (requestedStrategy !== 'next_invocation' && isBusy)) {
          const queuedTraj =
            state.enqueueMessage(cascadeId, {
              text,
              model,
              orchestratorExecutorModel,
              media,
              contextItems,
            }) ?? (await state.refreshTrajectory(cascadeId));
          sendJson(res, 200, { ok: true, queued: true, seq: state.getStatus().seq, trajectory: queuedTraj });
          return;
        }

        const availableSlashCommands = await resolveAvailableSlashCommands(rpc, cascadeId, text);
        await rpc.sendUserCascadeMessage(cascadeId, text, {
          model,
          orchestratorExecutorModel,
          deliveryStrategy: requestedStrategy,
          media,
          contextItems,
          availableSlashCommands,
        });
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'POST' && action === 'queue/delete') {
        const body = await readJsonBody(req);
        const stepIndex = typeof body.stepIndex === 'number' ? body.stepIndex : -1;
        if (stepIndex < 0) {
          sendJson(res, 400, { error: 'Valid stepIndex is required.' });
          return;
        }
        const removed = state.removeQueuedMessage(cascadeId, stepIndex);
        if (!removed) {
          if (stepIndex >= 1_000_000) {
            const trajectory = await state.refreshTrajectory(cascadeId);
            sendJson(res, 200, {
              ok: true,
              alreadyGone: true,
              seq: state.getStatus().seq,
              trajectory,
            });
            return;
          }
          try {
            await rpc.deleteQueuedUserInputStep(cascadeId, stepIndex);
          } catch (err) {
            if (isDeprecatedRpcError(err)) {
              sendJson(res, 409, { error: DEPRECATED_QUEUE_DELETE_MESSAGE });
              return;
            }
            throw err;
          }
        }
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'POST' && action === 'queue/send-now') {
        const body = await readJsonBody(req);
        const stepIndex = typeof body.stepIndex === 'number' ? body.stepIndex : -1;
        const model =
          typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
        if (stepIndex < 0) {
          sendJson(res, 400, { error: 'Valid stepIndex is required.' });
          return;
        }

        const removed = state.removeQueuedMessage(cascadeId, stepIndex);
        if (removed) {
          const textOverride = typeof body.text === 'string' ? body.text.trim() : '';
          const outgoingText = textOverride || removed.text;
          const availableSlashCommands = await resolveAvailableSlashCommands(
            rpc,
            cascadeId,
            outgoingText
          );
          await rpc.sendUserCascadeMessage(cascadeId, outgoingText, {
            model: model ?? removed.model,
            orchestratorExecutorModel: removed.orchestratorExecutorModel,
            deliveryStrategy: 'next_invocation',
            media: removed.media,
            contextItems: removed.contextItems,
            availableSlashCommands,
          });
          const trajectory = await state.refreshTrajectory(cascadeId);
          sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
          return;
        }

        const rawTraj = await rpc.getCascadeTrajectory(cascadeId);
        const trajObj =
          rawTraj.trajectory && typeof rawTraj.trajectory === 'object'
            ? (rawTraj.trajectory as Record<string, unknown>)
            : rawTraj;
        const rawSteps = Array.isArray(trajObj.steps) ? trajObj.steps : [];
        const step = rawSteps[stepIndex] as Record<string, unknown> | undefined;
        const userInput =
          step?.userInput && typeof step.userInput === 'object'
            ? (step.userInput as Record<string, unknown>)
            : null;

        let text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text && userInput) {
          if (typeof userInput.userResponse === 'string') {
            text = userInput.userResponse;
          } else if (typeof userInput.text === 'string') {
            text = userInput.text;
          } else if (Array.isArray(userInput.items)) {
            text = userInput.items
              .map((it) => {
                const rec = it && typeof it === 'object' ? (it as Record<string, unknown>) : null;
                return typeof rec?.text === 'string' ? rec.text : '';
              })
              .filter(Boolean)
              .join('\n');
          }
        }

        if (stepIndex >= 1_000_000) {
          const textOverride = typeof body.text === 'string' ? body.text.trim() : '';
          if (textOverride) {
            const availableSlashCommands = await resolveAvailableSlashCommands(
              rpc,
              cascadeId,
              textOverride
            );
            await rpc.sendUserCascadeMessage(cascadeId, textOverride, {
              model,
              deliveryStrategy: 'next_invocation',
              availableSlashCommands,
            });
          }
          const trajectory = await state.refreshTrajectory(cascadeId);
          sendJson(res, 200, {
            ok: true,
            alreadyGone: true,
            seq: state.getStatus().seq,
            trajectory,
          });
          return;
        }

        try {
          await rpc.deleteQueuedUserInputStep(cascadeId, stepIndex);
        } catch (err) {
          if (isDeprecatedRpcError(err)) {
            sendJson(res, 409, { error: DEPRECATED_QUEUE_DELETE_MESSAGE });
            return;
          }
          throw err;
        }
        if (text) {
          const availableSlashCommands = await resolveAvailableSlashCommands(rpc, cascadeId, text);
          await rpc.sendUserCascadeMessage(cascadeId, text, {
            model,
            deliveryStrategy: 'next_invocation',
            availableSlashCommands,
          });
        }
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'POST' && action === 'approve') {
        const body = await readJsonBody(req);
        const stepIndex = typeof body.stepIndex === 'number' ? body.stepIndex : -1;
        const approved = Boolean(body.approved);
        const kind = typeof body.kind === 'string' ? body.kind : undefined;
        const responseText = typeof body.responseText === 'string' ? body.responseText : undefined;
        if (stepIndex < 0) {
          sendJson(res, 400, { error: 'Valid stepIndex is required.' });
          return;
        }
        const currentTraj =
          state.getCachedTrajectory(cascadeId) ?? (await state.refreshTrajectory(cascadeId));
        const resolvedKind = currentTraj.pendingApproval?.kind ?? kind;
        await rpc.handleCascadeUserInteraction({
          cascadeId,
          trajectoryId: currentTraj.trajectoryId,
          stepIndex,
          approved,
          kind: resolvedKind,
          commandLine: currentTraj.pendingApproval?.commandLine,
          responseText,
        });
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'POST' && action === 'cancel') {
        await rpc.cancelCascadeInvocation(cascadeId);
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { ok: true, seq: state.getStatus().seq, trajectory });
        return;
      }
    }

    sendJson(res, 404, { error: `Route not found: ${req.method} ${url.pathname}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const httpStatus =
      err instanceof ConnectRpcError && err.statusCode >= 400 && err.statusCode < 500
        ? err.statusCode
        : 502;
    console.error('[bridge] request error:', req.method, url.pathname, message);
    sendJson(res, httpStatus, { error: message });
  }
});

// WebSocket server for real-time updates + clean reconnect resync
type ClientSocket = WebSocket & {
  isAlive?: boolean;
  watchedId?: string;
  includeArchived?: boolean;
};

const wss = new WebSocketServer({ noServer: true });
const clients = new Set<ClientSocket>();

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname !== '/ws' || !isAuthorized(req, url, token)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, url);
  });
});

wss.on('connection', (rawWs: WebSocket, _req: http.IncomingMessage, url: URL) => {
  const ws = rawWs as ClientSocket;
  ws.isAlive = true;
  ws.includeArchived = url.searchParams.get('includeArchived') === 'true';
  clients.add(ws);

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('ping', () => {
    ws.isAlive = true;
  });

  ws.on('error', () => {
    // Handled by close
  });

  // Initial hello with status + full conversation list (guarantees fresh UI on every reconnect)
  const hello: BridgeEvent = {
    seq: state.getStatus().seq,
    type: 'hello',
    timestamp: new Date().toISOString(),
    status: state.getStatus(),
    conversations: state.getConversations(ws.includeArchived),
  };
  ws.send(JSON.stringify(hello));

  // Replay missed state-sync events only when resuming from a positive seq; never replay stale alerts
  const sinceParam = url.searchParams.get('sinceSeq');
  const sinceSeq = sinceParam ? Number(sinceParam) : 0;
  if (Number.isFinite(sinceSeq) && sinceSeq > 0) {
    const missed = state.getEventsSince(sinceSeq);
    if (missed) {
      for (const ev of missed) {
        if (
          ev.type === 'conversations_updated' ||
          ev.type === 'approval_required' ||
          ev.type === 'turn_completed'
        ) {
          continue;
        }
        ws.send(JSON.stringify(ev));
      }
    }
  }

  ws.on('message', (data) => {
    ws.isAlive = true;
    try {
      const msg = JSON.parse(data.toString()) as { type?: string; conversationId?: string };
      if (msg.type === 'watch' && msg.conversationId) {
        if (ws.watchedId && ws.watchedId !== msg.conversationId) {
          state.unwatchConversation(ws.watchedId);
        }
        ws.watchedId = msg.conversationId;
        state.watchConversation(msg.conversationId);
        const cached = state.getCachedTrajectory(msg.conversationId);
        if (cached) {
          ws.send(
            JSON.stringify({
              seq: state.getStatus().seq,
              type: 'trajectory_updated',
              timestamp: new Date().toISOString(),
              conversationId: msg.conversationId,
              trajectory: cached,
            } satisfies BridgeEvent)
          );
        }
      } else if (msg.type === 'unwatch') {
        if (ws.watchedId) {
          state.unwatchConversation(ws.watchedId);
          ws.watchedId = undefined;
        }
      } else if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
      }
    } catch {
      // Ignore malformed client messages
    }
  });

  ws.on('close', () => {
    if (ws.watchedId) {
      state.unwatchConversation(ws.watchedId);
    }
    clients.delete(ws);
  });
});

// Broadcast state events to connected Android/PWA clients + Web Push subscribers
state.on('event', (event: BridgeEvent) => {
  const encoded = event.type === 'conversations_updated' ? null : JSON.stringify(event);
  for (const client of clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (event.type === 'conversations_updated') {
      client.send(
        JSON.stringify({
          ...event,
          conversations: state.getConversations(Boolean(client.includeArchived)),
        })
      );
    } else if (encoded) {
      client.send(encoded);
    }
  }

  if (event.type === 'approval_required') {
    void push
      .notifyAll({
        title: 'Approval Needed',
        body: event.message ?? 'Your desktop agent is waiting for approval.',
        tag: `approval-${event.conversationId ?? 'global'}`,
        conversationId: event.conversationId,
        urgent: true,
      })
      .catch(() => undefined);
  } else if (event.type === 'turn_completed') {
    void push
      .notifyAll({
        title: 'Agent Finished',
        body: event.message ?? 'Your desktop agent finished its turn.',
        tag: `done-${event.conversationId ?? 'global'}`,
        conversationId: event.conversationId,
      })
      .catch(() => undefined);
  }
});

// Heartbeat to drop stale mobile sockets quickly
const heartbeatInterval = setInterval(() => {
  for (const client of clients) {
    if (client.isAlive === false) {
      client.terminate();
      clients.delete(client);
      continue;
    }
    client.isAlive = false;
    client.ping();
  }
}, 30_000);

server.listen(PORT, HOST, () => {
  const addrs = detectReachableAddresses();
  const baseUrl = `http://${addrs.preferred}:${PORT}`;
  const pwaBaseUrl = (process.env.BRIDGE_PWA_URL?.trim() || baseUrl).replace(/\/+$/, '');
  const pairing: PairingPayload = {
    url: baseUrl,
    token,
    hostName: os.hostname(),
  };

  console.log('\n=======================================================');
  console.log(` Antigravity Remote Bridge (ConnectRPC Daemon - ${process.platform})`);
  console.log('=======================================================');
  console.log(`Listening on:  http://${HOST}:${PORT}`);
  if (addrs.tailscale) {
    console.log(`Tailscale URL: http://${addrs.tailscale}:${PORT}  (Recommended)`);
  }
  if (addrs.lan.length > 0) {
    console.log(`LAN URL(s):    ${addrs.lan.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
  console.log(`Web / iOS PWA: ${pwaBaseUrl}/#token=${token}`);
  console.log(
    `Tip (iOS Push): Run "tailscale serve --bg ${PORT}" or "cloudflared tunnel --url http://localhost:${PORT}" for HTTPS, then Safari -> Share -> Add to Home Screen.`
  );
  console.log(`Auth Token:    ${token}`);
  console.log('\nScan this QR code in the Antigravity Remote Android app:\n');
  qrcode.generate(JSON.stringify(pairing), { small: true });
  console.log('\nStarting Antigravity Language Server auto-discovery...\n');

  state.start();
});

process.on('SIGINT', () => {
  clearInterval(heartbeatInterval);
  state.stop();
  server.close(() => process.exit(0));
});
