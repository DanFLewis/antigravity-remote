import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DiscoveredServer } from './types.js';

const execFileAsync = promisify(execFile);

export interface CandidateProcess {
  pid: number;
  name: string;
  commandLine: string;
  csrfToken: string | null;
  workspaceId?: string;
  ports: number[];
}

export interface ProbeAttempt {
  pid: number;
  processName: string;
  protocol: 'https' | 'http';
  port: number;
  servicePrefix: string;
  method: string;
  ok: boolean;
  httpStatus?: number;
  error?: string;
}

const DEFAULT_SERVICE_PREFIXES = [
  'exa.language_server_pb.LanguageServerService',
];

const PROBE_METHODS = [
  'GetAllCascadeTrajectories',
  'Heartbeat',
  'RetrieveUserQuotaSummary',
  'GetUnleashData',
];

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

function parseCsrfToken(commandLine: string): string | null {
  const match = commandLine.match(/--csrf_token(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/i);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

function parseWorkspaceId(commandLine: string): string | undefined {
  const match = commandLine.match(/--workspace_id(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/i);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

export interface DaemonFileCandidate {
  fileName: string;
  pid: number;
  httpPort?: number;
  httpsPort?: number;
  csrfToken: string;
  lsVersion?: string;
  mtimeMs: number;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

function asValidPort(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * Enumerates Antigravity 2.x daemon discovery JSON files (e.g. hub_<port>.json).
 */
export function listDaemonFileCandidates(): DaemonFileCandidate[] {
  const daemonDir = process.env.LS_DAEMON_DIR || path.join(os.homedir(), '.gemini', 'antigravity', 'daemon');
  let entries: string[];
  try {
    entries = fs.readdirSync(daemonDir);
  } catch {
    return [];
  }

  const parsed: DaemonFileCandidate[] = [];
  for (const fileName of entries) {
    if (!fileName.endsWith('.json')) continue;
    const fullPath = path.join(daemonDir, fileName);
    try {
      const stat = fs.statSync(fullPath);
      const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<string, unknown>;
      const csrfToken = typeof raw.csrfToken === 'string' ? raw.csrfToken.trim() : '';
      const httpPort = asValidPort(raw.httpPort);
      const httpsPort = asValidPort(raw.httpsPort);
      if (!csrfToken || (!httpPort && !httpsPort)) continue;

      parsed.push({
        fileName,
        pid: typeof raw.pid === 'number' ? raw.pid : 0,
        httpPort,
        httpsPort,
        csrfToken,
        lsVersion: typeof raw.lsVersion === 'string' && raw.lsVersion.length > 0 ? raw.lsVersion : undefined,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // Ignore unreadable or malformed daemon files
    }
  }

  parsed.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const alive = parsed.filter((entry) => entry.pid > 0 && isPidAlive(entry.pid));
  return alive.length > 0 ? alive : parsed.slice(0, 3);
}

/**
 * Enumerates candidate Antigravity Language Server processes and their listening loopback ports on Windows.
 */
export async function listWindowsCandidates(): Promise<CandidateProcess[]> {
  if (process.platform !== 'win32') {
    throw new Error(
      `Windows process discovery requires win32 (current platform: ${process.platform}). ` +
        'Set LS_PORT and LS_CSRF_TOKEN environment variables to override manually.'
    );
  }

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$procs = Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -match 'language_server|agy|antigravity') -and
  ($_.CommandLine -match '--csrf_token|--extension_server_port|--lsp_port|--server_port|--hub|--subclient_type|--https_server_port|--http_server_port')
}
$result = @()
foreach ($p in $procs) {
  $conns = Get-NetTCPConnection -OwningProcess $p.ProcessId -State Listen |
    Select-Object -ExpandProperty LocalPort -Unique
  $result += [PSCustomObject]@{
    pid = [int]$p.ProcessId
    name = [string]$p.Name
    commandLine = [string]$p.CommandLine
    ports = @($conns | Where-Object { $_ -ne $null } | ForEach-Object { [int]$_ })
  }
}
if ($result.Count -eq 0) {
  '[]'
} else {
  $result | ConvertTo-Json -Depth 4 -Compress
}
`;

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }
  );

  const trimmed = stdout.trim();
  if (!trimmed) return [];

  const parsed = JSON.parse(trimmed);
  const items: Array<{ pid: number; name: string; commandLine: string; ports: number[] | number }> =
    Array.isArray(parsed) ? parsed : [parsed];

  return items
    .map((item) => {
      const rawPorts = Array.isArray(item.ports)
        ? item.ports
        : typeof item.ports === 'number'
          ? [item.ports]
          : [];
      return {
        pid: item.pid,
        name: item.name,
        commandLine: item.commandLine || '',
        csrfToken: parseCsrfToken(item.commandLine || ''),
        workspaceId: parseWorkspaceId(item.commandLine || ''),
        ports: rawPorts.filter((p) => Number.isInteger(p) && p > 0),
      };
    })
    .filter((c) => c.ports.length > 0);
}

async function getListeningPortsMap(pids: number[]): Promise<Map<number, number[]>> {
  const portMap = new Map<number, number[]>();
  const addPort = (pid: number, port: number) => {
    if (!Number.isInteger(pid) || !Number.isInteger(port) || port <= 0) return;
    const existing = portMap.get(pid) ?? [];
    if (!existing.includes(port)) {
      existing.push(port);
      portMap.set(pid, existing);
    }
  };

  if (pids.length === 0) return portMap;

  // Try lsof first (available on macOS and most Linux distributions)
  try {
    const { stdout } = await execFileAsync(
      'lsof',
      ['-nP', '-a', '-p', pids.join(','), '-iTCP', '-sTCP:LISTEN', '-F', 'pn'],
      { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }
    );
    let currentPid = 0;
    for (const line of stdout.split(/\r?\n/)) {
      if (line.startsWith('p')) {
        currentPid = Number(line.slice(1));
      } else if (line.startsWith('n') && currentPid > 0) {
        const match = line.match(/:(\d+)$/);
        if (match) {
          addPort(currentPid, Number(match[1]));
        }
      }
    }
    if (portMap.size > 0) {
      return portMap;
    }
  } catch {
    // Fall back to ss below when lsof is unavailable or finds no ports
  }

  // Fallback for minimal Linux installs where ss is present without lsof
  try {
    const targetSet = new Set(pids);
    const { stdout } = await execFileAsync('ss', ['-tlnp'], {
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    for (const line of stdout.split(/\r?\n/)) {
      const portMatch = line.match(/(?:127\.0\.0\.1|\[::1\]|0\.0\.0\.0|\[::\]|\*):(\d+)\b/);
      if (!portMatch) continue;
      const port = Number(portMatch[1]);
      for (const pidMatch of line.matchAll(/pid=(\d+)/g)) {
        const pid = Number(pidMatch[1]);
        if (targetSet.has(pid)) {
          addPort(pid, port);
        }
      }
    }
  } catch {
    // Ignore missing ss
  }

  return portMap;
}

/**
 * Enumerates candidate Antigravity Language Server processes and listening ports on macOS and Linux.
 */
export async function listPosixCandidates(): Promise<CandidateProcess[]> {
  let stdout = '';
  try {
    const res = await execFileAsync('ps', ['-eo', 'pid=,comm=,args='], {
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    stdout = res.stdout;
  } catch {
    return [];
  }

  const nameRe = /language_server|agy|antigravity/i;
  const flagRe =
    /--csrf_token|--extension_server_port|--lsp_port|--server_port|--hub|--subclient_type|--https_server_port|--http_server_port/i;

  const matched: Array<{ pid: number; name: string; commandLine: string }> = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const name = m[2];
    const commandLine = m[3] ?? '';
    if (!Number.isInteger(pid) || pid <= 0) continue;
    if (!(nameRe.test(name) || nameRe.test(commandLine))) continue;
    if (!flagRe.test(commandLine)) continue;
    matched.push({ pid, name, commandLine });
  }

  if (matched.length === 0) return [];

  const portMap = await getListeningPortsMap(matched.map((p) => p.pid));
  return matched
    .map((item) => ({
      pid: item.pid,
      name: item.name,
      commandLine: item.commandLine,
      csrfToken: parseCsrfToken(item.commandLine),
      workspaceId: parseWorkspaceId(item.commandLine),
      ports: portMap.get(item.pid) ?? [],
    }))
    .filter((c) => c.ports.length > 0);
}

/**
 * Enumerates candidate Antigravity Language Server processes and their listening loopback ports on the current OS.
 */
export async function listPlatformCandidates(): Promise<CandidateProcess[]> {
  if (process.platform === 'win32') {
    try {
      return await listWindowsCandidates();
    } catch {
      return [];
    }
  }
  return listPosixCandidates();
}

/**
 * Low-level ConnectRPC JSON POST call supporting both local self-signed HTTPS and HTTP.
 */
export function postConnectRpc<T = unknown>(options: {
  protocol: 'https' | 'http';
  host: string;
  port: number;
  servicePrefix: string;
  method: string;
  csrfToken: string;
  body?: unknown;
  timeoutMs?: number;
}): Promise<{ statusCode: number; data: T }> {
  const {
    protocol,
    host,
    port,
    servicePrefix,
    method,
    csrfToken,
    body = {},
    timeoutMs = 5_000,
  } = options;

  const payload = JSON.stringify(body);
  const path = `/${servicePrefix}/${method}`;

  return new Promise((resolve, reject) => {
    const transport = protocol === 'https' ? https : http;
    const req = transport.request(
      {
        hostname: host,
        port,
        path,
        method: 'POST',
        agent: protocol === 'https' ? insecureHttpsAgent : undefined,
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken,
          'x-codeium-csrf-token': csrfToken,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          const statusCode = res.statusCode ?? 0;
          if (!raw) {
            resolve({ statusCode, data: {} as T });
            return;
          }
          try {
            resolve({ statusCode, data: JSON.parse(raw) as T });
          } catch {
            reject(
              new Error(
                `Non-JSON response (HTTP ${statusCode}) from ${protocol}://${host}:${port}${path}: ${raw.slice(0, 200)}`
              )
            );
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`ConnectRPC timeout after ${timeoutMs}ms on ${protocol}://${host}:${port}${path}`));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function probeEndpoint(options: {
  pid: number;
  processName: string;
  protocol: 'https' | 'http';
  host: string;
  port: number;
  csrfToken: string;
  workspaceId?: string;
  servicePrefixes: string[];
  attempts: ProbeAttempt[];
  timeoutMs?: number;
}): Promise<DiscoveredServer | null> {
  const {
    pid,
    processName,
    protocol,
    host,
    port,
    csrfToken,
    workspaceId,
    servicePrefixes,
    attempts,
    timeoutMs = 2_000,
  } = options;

  for (const servicePrefix of servicePrefixes) {
    for (const method of PROBE_METHODS) {
      try {
        const res = await postConnectRpc({
          protocol,
          host,
          port,
          servicePrefix,
          method,
          csrfToken,
          timeoutMs,
        });
        const ok = res.statusCode >= 200 && res.statusCode < 300;
        attempts.push({
          pid,
          processName,
          protocol,
          port,
          servicePrefix,
          method,
          ok,
          httpStatus: res.statusCode,
        });
        if (ok) {
          return {
            pid,
            processName,
            protocol,
            host,
            port,
            csrfToken,
            servicePrefix,
            workspaceId,
            discoveredAt: new Date().toISOString(),
          };
        }
        if (res.statusCode === 401 || res.statusCode === 403) {
          break;
        }
      } catch (err) {
        attempts.push({
          pid,
          processName,
          protocol,
          port,
          servicePrefix,
          method,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
        break;
      }
    }
  }

  return null;
}

function parseHostPort(address: string): { host: string; port: number } | null {
  const trimmed = address.trim().replace(/^https?:\/\//i, '');
  const idx = trimmed.lastIndexOf(':');
  if (idx <= 0) return null;
  const host = trimmed.slice(0, idx).replace(/^\[|\]$/g, '');
  const port = Number(trimmed.slice(idx + 1));
  if (!host || !Number.isInteger(port) || port <= 0) return null;
  return { host, port };
}

/**
 * Discovers the active Antigravity Language Server on localhost.
 * Respects manual overrides via LS_PORT, LS_CSRF_TOKEN, LS_PROTOCOL, and LS_SERVICE_PREFIX.
 */
export async function discoverAntigravityServer(): Promise<{
  server: DiscoveredServer | null;
  candidates: CandidateProcess[];
  attempts: ProbeAttempt[];
}> {
  const attempts: ProbeAttempt[] = [];
  const candidates: CandidateProcess[] = [];
  const servicePrefixes = process.env.LS_SERVICE_PREFIX
    ? [process.env.LS_SERVICE_PREFIX, ...DEFAULT_SERVICE_PREFIXES]
    : DEFAULT_SERVICE_PREFIXES;

  const protocols: Array<'https' | 'http'> =
    process.env.LS_PROTOCOL === 'http'
      ? ['http']
      : process.env.LS_PROTOCOL === 'https'
        ? ['https']
        : ['https', 'http'];

  // 1. Check explicit manual override first
  const envPort = process.env.LS_PORT ? Number(process.env.LS_PORT) : null;
  const envToken = process.env.LS_CSRF_TOKEN ?? null;
  if (envPort && envToken) {
    for (const protocol of protocols) {
      const server = await probeEndpoint({
        pid: 0,
        processName: 'manual-env',
        protocol,
        host: '127.0.0.1',
        port: envPort,
        csrfToken: envToken,
        servicePrefixes,
        attempts,
        timeoutMs: 2_500,
      });
      if (server) {
        return { server, candidates, attempts };
      }
    }
  }

  // 2. Antigravity 2.x daemon files (~/.gemini/antigravity/daemon/*.json)
  const daemonEntries = listDaemonFileCandidates();
  for (const entry of daemonEntries) {
    const ports = [entry.httpPort, entry.httpsPort].filter((p): p is number => Boolean(p));
    candidates.push({
      pid: entry.pid,
      name: `daemon:${entry.fileName}`,
      commandLine: '',
      csrfToken: entry.csrfToken,
      ports,
    });
  }

  for (const entry of daemonEntries) {
    const pairs: Array<{ protocol: 'http' | 'https'; port: number }> = [];
    if (process.env.LS_PROTOCOL === 'https') {
      if (entry.httpsPort) pairs.push({ protocol: 'https', port: entry.httpsPort });
    } else if (process.env.LS_PROTOCOL === 'http') {
      if (entry.httpPort) pairs.push({ protocol: 'http', port: entry.httpPort });
    } else {
      if (entry.httpPort) pairs.push({ protocol: 'http', port: entry.httpPort });
      if (entry.httpsPort) pairs.push({ protocol: 'https', port: entry.httpsPort });
    }

    const processName = entry.lsVersion
      ? `language_server (v${entry.lsVersion})`
      : 'language_server (daemon)';

    for (const { protocol, port } of pairs) {
      const server = await probeEndpoint({
        pid: entry.pid,
        processName,
        protocol,
        host: '127.0.0.1',
        port,
        csrfToken: entry.csrfToken,
        servicePrefixes,
        attempts,
      });
      if (server) {
        return { server, candidates, attempts };
      }
    }
  }

  // 3. Auto-discover via OS process + TCP socket scan (legacy CLI --csrf_token builds)
  const osCandidates = await listPlatformCandidates();
  candidates.push(...osCandidates);
  const withToken = osCandidates.filter((c) => Boolean(c.csrfToken));

  for (const candidate of withToken) {
    const csrfToken = candidate.csrfToken!;
    for (const port of candidate.ports) {
      for (const protocol of protocols) {
        const server = await probeEndpoint({
          pid: candidate.pid,
          processName: candidate.name,
          protocol,
          host: '127.0.0.1',
          port,
          csrfToken,
          workspaceId: candidate.workspaceId,
          servicePrefixes,
          attempts,
        });
        if (server) {
          return { server, candidates, attempts };
        }
      }
    }
  }

  // 4. Agent shell env fallback (ANTIGRAVITY_LS_ADDRESS + ANTIGRAVITY_CSRF_TOKEN)
  const envAddress = process.env.ANTIGRAVITY_LS_ADDRESS;
  const agyCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (envAddress && agyCsrf) {
    const parsedAddr = parseHostPort(envAddress);
    if (parsedAddr) {
      const envProtocols: Array<'http' | 'https'> =
        process.env.LS_PROTOCOL === 'https'
          ? ['https']
          : process.env.LS_PROTOCOL === 'http'
            ? ['http']
            : ['http', 'https'];
      for (const protocol of envProtocols) {
        const server = await probeEndpoint({
          pid: 0,
          processName: 'antigravity-env',
          protocol,
          host: parsedAddr.host,
          port: parsedAddr.port,
          csrfToken: agyCsrf,
          servicePrefixes,
          attempts,
        });
        if (server) {
          return { server, candidates, attempts };
        }
      }
    }
  }

  return { server: null, candidates, attempts };
}

/**
 * Reads the user's last selected agent model from Antigravity's local state file if present.
 */
export function readLastSelectedAgentModel(): string | undefined {
  const statePath = path.join(os.homedir(), '.gemini', 'antigravity', 'antigravity_state.pbtxt');
  try {
    const content = fs.readFileSync(statePath, 'utf8');
    const match = content.match(/^\s*last_selected_agent_model:\s*(MODEL_[A-Z0-9_]+)/m);
    return match?.[1];
  } catch {
    return undefined;
  }
}
