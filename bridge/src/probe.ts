import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAntigravityServer, postConnectRpc } from './discovery.js';
import { normalizeTrajectory, normalizeTrajectoryList } from './normalizer.js';
import type { ConversationSummary, NormalizedTrajectory } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORT_FILE = path.resolve(__dirname, '..', 'probe-report.json');

function redactCommandLine(cmd: string): string {
  return cmd.replace(/(--csrf_token(?:=|\s+))(?:"[^"]+"|'[^']+'|[^\s"']+)/gi, '$1<REDACTED>');
}

function summarizeKeys(obj: unknown, depth = 0): unknown {
  if (depth > 3 || obj === null || obj === undefined) return typeof obj;
  if (Array.isArray(obj)) {
    return obj.length === 0 ? [] : [summarizeKeys(obj[0], depth + 1), `(${obj.length} items)`];
  }
  if (typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>).slice(0, 25)) {
      out[k] = summarizeKeys(v, depth + 1);
    }
    return out;
  }
  return typeof obj;
}

async function main() {
  console.log(`=== Antigravity ConnectRPC Probe (${process.platform}) ===\n`);

  const discovery = await discoverAntigravityServer();

  console.log(`Candidate processes found: ${discovery.candidates.length}`);
  for (const c of discovery.candidates) {
    console.log(
      `  - PID ${c.pid} (${c.name}) | token=${c.csrfToken ? 'YES' : 'NO'} | ports=[${c.ports.join(', ')}]`
    );
  }

  if (!discovery.server) {
    console.error('\n[FAIL] Could not connect to an active Antigravity Language Server.');
    console.error('Make sure Antigravity Desktop is open, or set LS_PORT & LS_CSRF_TOKEN manually.');
    fs.writeFileSync(
      REPORT_FILE,
      JSON.stringify(
        {
          ok: false,
          platform: process.platform,
          candidates: discovery.candidates.map((c) => ({
            ...c,
            csrfToken: c.csrfToken ? '<REDACTED>' : null,
            commandLine: redactCommandLine(c.commandLine),
          })),
          attempts: discovery.attempts,
        },
        null,
        2
      )
    );
    console.log(`\nSaved diagnostic report to: ${REPORT_FILE}`);
    process.exit(1);
  }

  const srv = discovery.server;
  console.log(
    `\n[OK] Connected to ${srv.processName} (PID ${srv.pid}) at ${srv.protocol}://${srv.host}:${srv.port}/${srv.servicePrefix}`
  );

  let rawList: Record<string, unknown> | null = null;
  let normalizedList: ConversationSummary[] = [];
  let sampleTrajectoryRaw: Record<string, unknown> | null = null;
  let sampleTrajectoryNormalized: NormalizedTrajectory | null = null;

  try {
    const listRes = await postConnectRpc<Record<string, unknown>>({
      protocol: srv.protocol,
      host: srv.host,
      port: srv.port,
      servicePrefix: srv.servicePrefix,
      method: 'GetAllCascadeTrajectories',
      csrfToken: srv.csrfToken,
      body: {},
    });
    rawList = listRes.data;
    normalizedList = normalizeTrajectoryList(rawList);
    console.log(`\n[OK] GetAllCascadeTrajectories -> HTTP ${listRes.statusCode}`);
    console.log(`     Normalized conversations: ${normalizedList.length}`);
    for (const conv of normalizedList.slice(0, 5)) {
      console.log(`     • [${conv.status}] ${conv.title} (${conv.stepCount} steps) id=${conv.id}`);
    }

    if (normalizedList.length > 0) {
      const latest = normalizedList[0];
      const trajRes = await postConnectRpc<Record<string, unknown>>({
        protocol: srv.protocol,
        host: srv.host,
        port: srv.port,
        servicePrefix: srv.servicePrefix,
        method: 'GetCascadeTrajectory',
        csrfToken: srv.csrfToken,
        body: { cascadeId: latest.id },
      });
      sampleTrajectoryRaw = trajRes.data;
      sampleTrajectoryNormalized = normalizeTrajectory(latest.id, sampleTrajectoryRaw, latest);
      console.log(`\n[OK] GetCascadeTrajectory(${latest.id}) -> HTTP ${trajRes.statusCode}`);
      console.log(
        `     Raw steps: ${sampleTrajectoryNormalized.rawStepCount} | Normalized cards: ${sampleTrajectoryNormalized.steps.length}`
      );
      console.log(
        `     Pending approval: ${sampleTrajectoryNormalized.pendingApproval ? sampleTrajectoryNormalized.pendingApproval.title : 'none'}`
      );
    }
  } catch (err) {
    console.error('\n[WARN] Connected to LS, but trajectory RPC call failed:', err);
  }

  const report = {
    ok: true,
    timestamp: new Date().toISOString(),
    server: {
      ...srv,
      csrfToken: '<REDACTED>',
    },
    candidates: discovery.candidates.map((c) => ({
      pid: c.pid,
      name: c.name,
      ports: c.ports,
      hasCsrfToken: Boolean(c.csrfToken),
      commandLine: redactCommandLine(c.commandLine),
    })),
    rawListSchema: rawList ? summarizeKeys(rawList) : null,
    normalizedListSample: normalizedList.slice(0, 5),
    sampleTrajectorySchema: sampleTrajectoryRaw ? summarizeKeys(sampleTrajectoryRaw) : null,
    sampleTrajectoryNormalized: sampleTrajectoryNormalized
      ? {
          ...sampleTrajectoryNormalized,
          steps: sampleTrajectoryNormalized.steps.slice(-5),
        }
      : null,
  };

  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));
  console.log(`\nSaved redacted schema report to: ${REPORT_FILE}`);
  console.log('Next step: run `npm run dev` to start the bridge and pair your Android app.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
