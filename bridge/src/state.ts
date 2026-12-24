import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { ConnectRpcClient, isNotFoundError } from './connectrpc.js';
import { readLastSelectedAgentModel } from './discovery.js';
import {
  extractSlashCommands,
  extractSubagentSummaries,
  normalizeTrajectory,
  normalizeTrajectoryList,
  resolveCatalogModel,
  resolveOrchestratorCatalogModel,
} from './normalizer.js';
import type {
  BridgeEvent,
  BridgeStatus,
  ContextAttachment,
  ConversationStatus,
  ConversationSummary,
  MediaAttachment,
  ModelOption,
  NormalizedTrajectory,
  QueuedMessage,
  SubagentRunSummary,
} from './types.js';

export interface QueuedMessageInput {
  text: string;
  model?: string;
  orchestratorExecutorModel?: string;
  media?: MediaAttachment[];
  contextItems?: ContextAttachment[];
}

export interface StoredQueuedMessage {
  stepIndex: number;
  cascadeId: string;
  text: string;
  model?: string;
  orchestratorExecutorModel?: string;
  media: MediaAttachment[];
  contextItems: ContextAttachment[];
  attachments: string[];
  createdAt: string;
}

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
  private queuedByConversation = new Map<string, StoredQueuedMessage[]>();
  private flushingQueue = new Set<string>();
  private subagentsByParent = new Map<string, SubagentRunSummary[]>();
  private subagentById = new Map<string, SubagentRunSummary>();
  private catalogModels: ModelOption[] = [];
  private nextQueueSeq = 1_000_000;
  private lastEmittedStatusKey = '';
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

  setModelCatalog(models: ModelOption[]): void {
    this.catalogModels = models;
    for (const [cid, traj] of this.trajectories) {
      this.trajectories.set(cid, this.resolveTrajectoryModel(traj));
    }
  }

  private resolveTrajectoryModel(trajectory: NormalizedTrajectory): NormalizedTrajectory {
    if (trajectory.planExecute) {
      const resolvedOrch = resolveOrchestratorCatalogModel(
        this.catalogModels,
        trajectory.plannerHintModel ?? trajectory.activeModel,
        trajectory.activeModelLabel,
        readLastSelectedAgentModel()
      );
      if (resolvedOrch.id === trajectory.activeModel && resolvedOrch.label === trajectory.activeModelLabel) {
        return trajectory;
      }
      return {
        ...trajectory,
        activeModel: resolvedOrch.id,
        activeModelLabel: resolvedOrch.label,
      };
    }

    if (this.catalogModels.length === 0) return trajectory;
    const resolved = resolveCatalogModel(
      this.catalogModels,
      trajectory.activeModel,
      trajectory.activeModelLabel
    );
    if (resolved.id === trajectory.activeModel && resolved.label === trajectory.activeModelLabel) {
      return trajectory;
    }
    return {
      ...trajectory,
      activeModel: resolved.id,
      activeModelLabel: resolved.label,
    };
  }

  async getPreferredDesktopModel(catalogModels: ModelOption[]): Promise<string | undefined> {
    if (catalogModels.length > 0) {
      this.catalogModels = catalogModels;
    }
    const activeCatalog = this.catalogModels;
    if (this.conversations.length === 0) {
      await this.refreshConversations(false).catch(() => undefined);
    }

    const recent = [...this.conversations]
      .filter((c) => !c.archived)
      .sort(
        (a, b) =>
          (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0)
      );
    const interactiveRecent = recent.filter((c) => !/^you are (?:an?|the) /i.test(c.title));
    const orderedCandidates = interactiveRecent.length > 0 ? interactiveRecent : recent;

    let fetchedCount = 0;
    for (const conv of orderedCandidates.slice(0, 5)) {
      let traj = this.trajectories.get(conv.id);
      if (!traj && fetchedCount < 2) {
        fetchedCount++;
        traj = await this.refreshTrajectory(conv.id).catch(() => undefined);
      }
      if (!traj) continue;
      if (traj.planExecute) {
        const resolvedOrch = resolveOrchestratorCatalogModel(
          activeCatalog,
          traj.plannerHintModel ?? traj.activeModel,
          traj.activeModelLabel,
          readLastSelectedAgentModel()
        );
        if (resolvedOrch.id && (activeCatalog.length === 0 || activeCatalog.some((m) => m.id === resolvedOrch.id))) {
          return resolvedOrch.id;
        }
      }
      const resolved = resolveCatalogModel(activeCatalog, traj.activeModel, traj.activeModelLabel);
      if (resolved.id) {
        if (activeCatalog.length === 0 || activeCatalog.some((m) => m.id === resolved.id)) {
          return resolved.id;
        }
      }
    }
    const localAgentModel = readLastSelectedAgentModel();
    if (localAgentModel && (activeCatalog.length === 0 || activeCatalog.some((m) => m.id === localAgentModel))) {
      return localAgentModel;
    }
    return undefined;
  }

  watchConversation(id: string, refreshNow = true): void {
    this.watchedIds.add(id);
    if (refreshNow) {
      void this.refreshTrajectory(id).catch((err) => {
        if (isNotFoundError(err)) {
          this.watchedIds.delete(id);
        }
      });
    }
  }

  unwatchConversation(id: string): void {
    this.watchedIds.delete(id);
  }

  private emitStatusIfChanged(): void {
    const status = this.getStatus();
    const key = `${status.connected}|${status.lastError ?? ''}|${status.server?.pid ?? ''}|${status.server?.port ?? ''}`;
    if (key !== this.lastEmittedStatusKey) {
      this.lastEmittedStatusKey = key;
      this.pushEvent({ type: 'status', status });
    }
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

  getSubagentsForParent(parentId: string): SubagentRunSummary[] {
    return this.subagentsByParent.get(parentId) ?? [];
  }

  getAllWorkspaceRoots(): string[] {
    const roots = new Set<string>();
    for (const c of this.conversations) {
      if (c.workspace) {
        roots.add(c.workspace);
      }
    }
    return Array.from(roots);
  }

  private enrichTrajectoryWithSubagents(trajectory: NormalizedTrajectory): NormalizedTrajectory {
    const selfSub = this.subagentById.get(trajectory.id);
    const liveChildren = this.subagentsByParent.get(trajectory.id) ?? [];
    const inlineChildren = trajectory.subagents ?? [];

    const mergedMap = new Map<string, SubagentRunSummary>();
    for (const child of inlineChildren) {
      mergedMap.set(child.id, { ...child });
    }
    for (const live of liveChildren) {
      const existing = mergedMap.get(live.id);
      mergedMap.set(live.id, {
        ...live,
        prompt: existing?.prompt ?? live.prompt,
        role: live.role || existing?.role || 'Subagent',
        typeName: live.typeName || existing?.typeName || 'subagent',
      });
    }
    const mergedSubagents = Array.from(mergedMap.values()).sort((a, b) =>
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
    );

    const enrichedSteps = trajectory.steps.map((step) => {
      if (step.kind !== 'subagent' || !step.subagentId) return step;
      const live = mergedMap.get(step.subagentId) ?? this.subagentById.get(step.subagentId);
      if (!live) return step;
      return {
        ...step,
        subagentStatus: live.status,
        subagentStepCount: live.stepCount,
        subagentRole: step.subagentRole ?? live.role,
        subagentType: step.subagentType ?? live.typeName,
      };
    });

    const title =
      selfSub && /^Chat [0-9a-f]{8}$/i.test(trajectory.title)
        ? `${selfSub.role} (${selfSub.typeName})`
        : trajectory.title;

    return {
      ...trajectory,
      title,
      parentConversationId: trajectory.parentConversationId ?? selfSub?.parentId,
      subagentRole: trajectory.subagentRole ?? selfSub?.role,
      subagentType: trajectory.subagentType ?? selfSub?.typeName,
      ...(mergedSubagents.length > 0 ? { subagents: mergedSubagents } : {}),
      steps: enrichedSteps,
    };
  }

  getCachedTrajectory(id: string): NormalizedTrajectory | undefined {
    const cached = this.trajectories.get(id);
    return cached ? this.mergeQueuedMessages(cached) : undefined;
  }

  private formatAttachmentLabels(
    media: MediaAttachment[],
    contextItems: ContextAttachment[]
  ): string[] {
    const labels: string[] = [];
    for (const m of media) {
      labels.push(m.displayName || m.mimeType);
    }
    for (const c of contextItems) {
      const label =
        c.label ||
        (c.uri ? path.posix.basename(c.uri.replace(/\\/g, '/')) : undefined) ||
        c.type;
      if (label) labels.push(label);
    }
    return labels;
  }

  private mergeQueuedMessages(trajectory: NormalizedTrajectory): NormalizedTrajectory {
    const bridgeQueued = (this.queuedByConversation.get(trajectory.id) ?? []).map(
      (q): QueuedMessage => ({
        stepIndex: q.stepIndex,
        text: q.text,
        ...(q.attachments.length > 0 ? { attachments: q.attachments } : {}),
        timestamp: q.createdAt,
        status: 'QUEUED_BRIDGE',
      })
    );
    const nativeQueued = trajectory.queuedMessages ?? [];
    const combined = [...nativeQueued, ...bridgeQueued];
    if (combined.length === 0) {
      return trajectory;
    }
    return {
      ...trajectory,
      queuedMessages: combined,
    };
  }

  enqueueMessage(id: string, input: QueuedMessageInput): NormalizedTrajectory | undefined {
    const media = input.media ?? [];
    const contextItems = input.contextItems ?? [];
    const item: StoredQueuedMessage = {
      stepIndex: this.nextQueueSeq++,
      cascadeId: id,
      text: input.text,
      model: input.model,
      orchestratorExecutorModel: input.orchestratorExecutorModel,
      media,
      contextItems,
      attachments: this.formatAttachmentLabels(media, contextItems),
      createdAt: new Date().toISOString(),
    };
    const list = this.queuedByConversation.get(id) ?? [];
    list.push(item);
    this.queuedByConversation.set(id, list);

    const existing = this.trajectories.get(id);
    if (existing) {
      const merged = this.mergeQueuedMessages(existing);
      this.trajectoryHashes.set(id, JSON.stringify(merged));
      this.trajectories.set(id, merged);
      this.pushEvent({
        type: 'trajectory_updated',
        conversationId: id,
        trajectory: merged,
      });
      return merged;
    }
    return undefined;
  }

  removeQueuedMessage(id: string, stepIndex: number): StoredQueuedMessage | null {
    const list = this.queuedByConversation.get(id);
    if (!list || list.length === 0) return null;
    const idx = list.findIndex((q) => q.stepIndex === stepIndex);
    if (idx < 0) return null;
    const [removed] = list.splice(idx, 1);
    if (list.length === 0) {
      this.queuedByConversation.delete(id);
    } else {
      this.queuedByConversation.set(id, list);
    }

    const existing = this.trajectories.get(id);
    if (existing) {
      const base: NormalizedTrajectory = { ...existing, queuedMessages: undefined };
      const merged = this.mergeQueuedMessages(base);
      this.trajectoryHashes.set(id, JSON.stringify(merged));
      this.trajectories.set(id, merged);
      this.pushEvent({
        type: 'trajectory_updated',
        conversationId: id,
        trajectory: merged,
      });
    }
    return removed;
  }

  private async dispatchNextQueuedIfIdle(id: string): Promise<boolean> {
    if (this.flushingQueue.has(id)) return false;
    const list = this.queuedByConversation.get(id);
    if (!list || list.length === 0) return false;

    const next = list.shift()!;
    if (list.length === 0) {
      this.queuedByConversation.delete(id);
    } else {
      this.queuedByConversation.set(id, list);
    }

    this.flushingQueue.add(id);
    try {
      const availableSlashCommands = next.text.includes('/')
        ? extractSlashCommands(await this.rpc.getSlashCommands(id).catch(() => ({}))).infos
        : undefined;
      await this.rpc.sendUserCascadeMessage(id, next.text, {
        model: next.model,
        orchestratorExecutorModel: next.orchestratorExecutorModel,
        media: next.media,
        contextItems: next.contextItems,
        availableSlashCommands,
      });
      return true;
    } catch (err) {
      // Restore item to front of queue if dispatch fails transiently
      const current = this.queuedByConversation.get(id) ?? [];
      current.unshift(next);
      this.queuedByConversation.set(id, current);
      this.pushEvent({
        type: 'error',
        conversationId: id,
        message: err instanceof Error ? err.message : 'Failed to deliver queued message.',
      });
      return false;
    } finally {
      this.flushingQueue.delete(id);
    }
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
    this.lastEmittedStatusKey = `${status.connected}|${status.lastError ?? ''}|${status.server?.pid ?? ''}|${status.server?.port ?? ''}`;
    this.pushEvent({ type: 'status', status });
    if (status.connected) {
      await this.pollOnce();
    }
    return this.getStatus();
  }

  async refreshConversations(includeArchived = false): Promise<ConversationSummary[]> {
    const raw = await this.rpc.getAllCascadeTrajectories();
    const list = normalizeTrajectoryList(raw);
    const subagents = extractSubagentSummaries(raw);
    const nextByParent = new Map<string, SubagentRunSummary[]>();
    const nextById = new Map<string, SubagentRunSummary>();
    for (const sub of subagents) {
      nextById.set(sub.id, sub);
      if (sub.parentId) {
        const arr = nextByParent.get(sub.parentId) ?? [];
        arr.push(sub);
        nextByParent.set(sub.parentId, arr);
      }
    }
    this.subagentsByParent = nextByParent;
    this.subagentById = nextById;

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
    let raw = await this.rpc.getCascadeTrajectory(id);
    let summary = this.conversations.find((c) => c.id === id);
    let normalized = this.enrichTrajectoryWithSubagents(
      this.resolveTrajectoryModel(
        this.mergeQueuedMessages(normalizeTrajectory(id, raw, summary))
      )
    );

    if (
      normalized.status === 'idle' &&
      !normalized.pendingApproval &&
      (this.queuedByConversation.get(id)?.length ?? 0) > 0
    ) {
      const dispatched = await this.dispatchNextQueuedIfIdle(id);
      if (dispatched) {
        raw = await this.rpc.getCascadeTrajectory(id);
        summary = this.conversations.find((c) => c.id === id);
        normalized = this.enrichTrajectoryWithSubagents(
          this.resolveTrajectoryModel(
            this.mergeQueuedMessages(normalizeTrajectory(id, raw, summary))
          )
        );
      }
    }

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
    if (
      this.watchedIds.size > 0 ||
      this.queuedByConversation.size > 0 ||
      this.conversations.some(
        (c) => !c.archived && (c.status === 'running' || c.status === 'waiting_for_approval')
      )
    ) {
      return true;
    }
    for (const watchedId of this.watchedIds) {
      const children = this.subagentsByParent.get(watchedId) ?? [];
      if (children.some((s) => s.status === 'running' || s.status === 'waiting_for_approval')) {
        return true;
      }
    }
    return false;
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

    try {
      await this.refreshConversations();

      // Refresh watched conversations, queued conversations, and active running/waiting conversations
      const idsToRefresh = new Set<string>([
        ...this.watchedIds,
        ...this.queuedByConversation.keys(),
      ]);
      for (const conv of this.conversations) {
        if (!conv.archived && (conv.status === 'running' || conv.status === 'waiting_for_approval')) {
          idsToRefresh.add(conv.id);
        }
      }

      for (const id of idsToRefresh) {
        try {
          await this.refreshTrajectory(id);
        } catch (err) {
          if (isNotFoundError(err)) {
            // Drop vanished/subagent trajectories so polling does not loop on 404
            this.watchedIds.delete(id);
          }
          // Keep polling other conversations if one fails transiently
        }
      }
      this.emitStatusIfChanged();
    } catch {
      this.emitStatusIfChanged();
    } finally {
      this.polling = false;
    }
  }
}
