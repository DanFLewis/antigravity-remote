import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-terminal';
import { WebSocketServer, WebSocket } from 'ws';
import { ConnectRpcClient } from './connectrpc.js';
import { BridgeStateManager } from './state.js';
import { getLocalUpdateInfo, streamUpdateApk, syncUpdateFromGitHub } from './updates.js';
import type { BridgeEvent, PairingPayload } from './types.js';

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

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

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
    const convMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)(?:\/([^/]+))?$/);
    if (convMatch) {
      const cascadeId = decodeURIComponent(convMatch[1]);
      const action = convMatch[2];

      if (req.method === 'GET' && !action) {
        state.watchConversation(cascadeId);
        const trajectory = await state.refreshTrajectory(cascadeId);
        sendJson(res, 200, { seq: state.getStatus().seq, trajectory });
        return;
      }

      if (req.method === 'POST' && action === 'messages') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          sendJson(res, 400, { error: 'Message text is required.' });
          return;
        }
        state.watchConversation(cascadeId);
        await rpc.sendUserCascadeMessage(cascadeId, text);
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
    console.error('[bridge] request error:', req.method, url.pathname, message);
    sendJson(res, 502, { error: message });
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

// Broadcast state events to connected Android clients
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
  const pairing: PairingPayload = {
    url: baseUrl,
    token,
    hostName: os.hostname(),
  };

  console.log('\n=======================================================');
  console.log(' Antigravity Remote Bridge (Windows ConnectRPC Daemon)');
  console.log('=======================================================');
  console.log(`Listening on:  http://${HOST}:${PORT}`);
  if (addrs.tailscale) {
    console.log(`Tailscale URL: http://${addrs.tailscale}:${PORT}  (Recommended)`);
  }
  if (addrs.lan.length > 0) {
    console.log(`LAN URL(s):    ${addrs.lan.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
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
