import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import https from 'node:https';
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
  ($_.CommandLine -match '--csrf_token|--extension_server_port|--lsp_port|--server_port|--hub')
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
  const servicePrefixes = process.env.LS_SERVICE_PREFIX
    ? [process.env.LS_SERVICE_PREFIX, ...DEFAULT_SERVICE_PREFIXES]
    : DEFAULT_SERVICE_PREFIXES;

  // 1. Check explicit manual override first
  const envPort = process.env.LS_PORT ? Number(process.env.LS_PORT) : null;
  const envToken = process.env.LS_CSRF_TOKEN ?? null;
  if (envPort && envToken) {
    const protocols: Array<'https' | 'http'> =
      process.env.LS_PROTOCOL === 'http'
        ? ['http']
        : process.env.LS_PROTOCOL === 'https'
          ? ['https']
          : ['https', 'http'];

    for (const protocol of protocols) {
      for (const servicePrefix of servicePrefixes) {
        for (const method of PROBE_METHODS) {
          try {
            const res = await postConnectRpc({
              protocol,
              host: '127.0.0.1',
              port: envPort,
              servicePrefix,
              method,
              csrfToken: envToken,
              timeoutMs: 2_500,
            });
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            attempts.push({
              pid: 0,
              processName: 'manual-env',
              protocol,
              port: envPort,
              servicePrefix,
              method,
              ok,
              httpStatus: res.statusCode,
            });
            if (ok) {
              return {
                server: {
                  pid: 0,
                  processName: 'manual-env',
                  protocol,
                  host: '127.0.0.1',
                  port: envPort,
                  csrfToken: envToken,
                  servicePrefix,
                  discoveredAt: new Date().toISOString(),
                },
                candidates: [],
                attempts,
              };
            }
          } catch (err) {
            attempts.push({
              pid: 0,
              processName: 'manual-env',
              protocol,
              port: envPort,
              servicePrefix,
              method,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    }
  }

  // 2. Auto-discover on Windows via CIM + TCP connections
  const candidates = await listWindowsCandidates();
  const withToken = candidates.filter((c) => Boolean(c.csrfToken));

  for (const candidate of withToken) {
    const csrfToken = candidate.csrfToken!;
    for (const port of candidate.ports) {
      for (const protocol of ['https', 'http'] as const) {
        for (const servicePrefix of servicePrefixes) {
          // Try GetAllCascadeTrajectories first so we prefer the Cascade-capable LS port
          for (const method of PROBE_METHODS) {
            try {
              const res = await postConnectRpc({
                protocol,
                host: '127.0.0.1',
                port,
                servicePrefix,
                method,
                csrfToken,
                timeoutMs: 2_000,
              });
              const ok = res.statusCode >= 200 && res.statusCode < 300;
              attempts.push({
                pid: candidate.pid,
                processName: candidate.name,
                protocol,
                port,
                servicePrefix,
                method,
                ok,
                httpStatus: res.statusCode,
              });
              if (ok) {
                return {
                  server: {
                    pid: candidate.pid,
                    processName: candidate.name,
                    protocol,
                    host: '127.0.0.1',
                    port,
                    csrfToken,
                    servicePrefix,
                    workspaceId: candidate.workspaceId,
                    discoveredAt: new Date().toISOString(),
                  },
                  candidates,
                  attempts,
                };
              }
              // 404 on first method means wrong port or wrong service prefix, try next method only if 404/unimplemented
              if (res.statusCode === 401 || res.statusCode === 403) {
                break;
              }
            } catch (err) {
              attempts.push({
                pid: candidate.pid,
                processName: candidate.name,
                protocol,
                port,
                servicePrefix,
                method,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
              // Connection error on this protocol/port: no point testing other methods on the same protocol/port
              break;
            }
          }
        }
      }
    }
  }

  return { server: null, candidates, attempts };
}
