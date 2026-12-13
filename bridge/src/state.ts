import { EventEmitter } from 'node:events';
import os from 'node:os';
import { ConnectRpcClient } from './connectrpc.js';
import { normalizeTrajectory, normalizeTrajectoryList } from './normalizer.js';
import type {
  BridgeEvent,
  BridgeStatus,
  ConversationStatus,
  ConversationSummary,
  NormalizedTrajectory,
} from './types.js';

const MAX_EVENT_BUFFER = 250;
const BRIDGE_VERSION = '0.1.0';

export class BridgeStateManager extends EventEmitter {
  private seq = 0;
  private eventBuffer: BridgeEvent[] = [];
  private conversations: ConversationSummary[] = [];
  private trajectories = new Map<string, NormalizedTrajectory>();
  private trajectoryHashes = new Map<string, string>();
  private conversationsHash = '';
  private watchedIds = new Set<string>();
  private previousStatuses = new Map<string, ConversationStatus>();
  private previousApprovalKeys = new Map<string, string>();
  private pollTimer: NodeJS.Timeout | null = null;
  private polling = false;

  constructor(private readonly rpc: ConnectRpcClient) {
    super();
  }

  start(): void {
    void this.pollOnce();
    this.scheduleNextPoll();
  }

  stop(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  watchConversation(id: string): void {
    this.watchedIds.add(id);
    void this.refreshTrajectory(id);
  }

  unwatchConversation(id: string): void {
    this.watchedIds.delete(id);
  }

  getStatus(): BridgeStatus {
    const server = this.rpc.getServer();
    return {
      bridgeVersion: BRIDGE_VERSION,
      hostName: os.hostname(),
      connected: Boolean(server),
      server: server
        ? {
            pid: server.pid,
            processName: server.processName,
            protocol: server.protocol,
            host: server.host,
            port: server.port,
            servicePrefix: server.servicePrefix,
            workspaceId: server.workspaceId,
            discoveredAt: server.discoveredAt,
            hasCsrfToken: Boolean(server.csrfToken),
          }
        : null,
      lastError: this.rpc.getLastError(),
      seq: this.seq,
      activeConversationCount: this.conversations.filter((c) => !c.archived).length,
    };
  }

  getConversations(includeArchived = false): ConversationSummary[] {
    return includeArchived
      ? this.conversations
      : this.conversations.filter((c) => !c.archived);
  }

  getCachedTrajectory(id: string): NormalizedTrajectory | undefined {
    return this.trajectories.get(id);
  }

  getEventsSince(sinceSeq: number): BridgeEvent[] | null {
    if (sinceSeq >= this.seq) return [];
    const oldest = this.eventBuffer[0]?.seq;
    if (oldest === undefined || sinceSeq < oldest - 1) {
      // Gap too large: caller should request a clean snapshot
      return null;
    }
    return this.eventBuffer.filter((ev) => ev.seq > sinceSeq);
  }

  async forceRediscover(): Promise<BridgeStatus> {
    await this.rpc.rediscover();
    const status = this.getStatus();
    this.pushEvent({ type: 'status', status });
    if (status.connected) {
      await this.pollOnce();
    }
    return this.getStatus();
  }

  async refreshConversations(includeArchived = false): Promise<ConversationSummary[]> {
    const raw = await this.rpc.getAllCascadeTrajectories();
    const list = normalizeTrajectoryList(raw);
    const hash = JSON.stringify(list);
    if (hash !== this.conversationsHash) {
      this.conversationsHash = hash;
      this.conversations = list;
      this.pushEvent({
        type: 'conversations_updated',
        conversations: list,
      });
    }
    return this.getConversations(includeArchived);
  }

  async refreshTrajectory(id: string): Promise<NormalizedTrajectory> {
    const raw = await this.rpc.getCascadeTrajectory(id);
    const summary = this.conversations.find((c) => c.id === id);
    const normalized = normalizeTrajectory(id, raw, summary);
    const hash = JSON.stringify(normalized);

    const prevStatus = this.previousStatuses.get(id);
    const prevApprovalKey = this.previousApprovalKeys.get(id);
    const nextApprovalKey = normalized.pendingApproval
      ? `${normalized.pendingApproval.stepIndex}:${normalized.pendingApproval.kind}`
      : '';

    this.previousStatuses.set(id, normalized.status);
    this.previousApprovalKeys.set(id, nextApprovalKey);

    if (hash !== this.trajectoryHashes.get(id)) {
      this.trajectoryHashes.set(id, hash);
      this.trajectories.set(id, normalized);
      this.pushEvent({
        type: 'trajectory_updated',
        conversationId: id,
        trajectory: normalized,
      });
    }

    if (normalized.pendingApproval && nextApprovalKey !== prevApprovalKey) {
      this.pushEvent({
        type: 'approval_required',
        conversationId: id,
        approval: normalized.pendingApproval,
        message: `${normalized.title}: ${normalized.pendingApproval.title}`,
      });
    } else if (prevStatus === 'running' && normalized.status === 'idle') {
      this.pushEvent({
        type: 'turn_completed',
        conversationId: id,
        message: `${normalized.title} finished.`,
      });
    }

    return normalized;
  }

  private pushEvent(partial: Omit<BridgeEvent, 'seq' | 'timestamp'>): BridgeEvent {
    const event: BridgeEvent = {
      ...partial,
      seq: ++this.seq,
      timestamp: new Date().toISOString(),
    };
    this.eventBuffer.push(event);
    if (this.eventBuffer.length > MAX_EVENT_BUFFER) {
      this.eventBuffer.shift();
    }
    this.emit('event', event);
    return event;
  }

  private hasActiveSessions(): boolean {
    return (
      this.watchedIds.size > 0 ||
      this.conversations.some(
        (c) => !c.archived && (c.status === 'running' || c.status === 'waiting_for_approval')
      )
    );
  }

  private scheduleNextPoll(): void {
    const delayMs = this.hasActiveSessions() ? 900 : 3_000;
    this.pollTimer = setTimeout(async () => {
      await this.pollOnce();
      this.scheduleNextPoll();
    }, delayMs);
  }

  private async pollOnce(): Promise<void> {
    if (this.polling) return;
    this.polling = true;

    const wasConnected = Boolean(this.rpc.getServer());
    try {
      await this.refreshConversations();
      if (!wasConnected) {
        this.pushEvent({ type: 'status', status: this.getStatus() });
      }

      // Refresh watched conversations + any active non-archived running/waiting conversations
      const idsToRefresh = new Set<string>(this.watchedIds);
      for (const conv of this.conversations) {
        if (!conv.archived && (conv.status === 'running' || conv.status === 'waiting_for_approval')) {
          idsToRefresh.add(conv.id);
        }
      }

      for (const id of idsToRefresh) {
        try {
          await this.refreshTrajectory(id);
        } catch {
          // Keep polling other conversations if one fails transiently
        }
      }
    } catch {
      if (wasConnected) {
        this.pushEvent({ type: 'status', status: this.getStatus() });
      }
    } finally {
      this.polling = false;
    }
  }
}
