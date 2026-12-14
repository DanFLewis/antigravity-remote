import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAntigravityServer, postConnectRpc } from './discovery.js';
import type {
  ContextAttachment,
  DiscoveredServer,
  MediaAttachment,
  OrchestratorSettings,
  SlashCommandInfo,
} from './types.js';

export function buildUserMessageItems(
  text: string,
  contextItems: ContextAttachment[] = [],
  availableSlashCommands?: SlashCommandInfo[]
): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [];

  for (const ctx of contextItems) {
    if (ctx.type === 'file' && ctx.uri) {
      if (typeof ctx.startLine === 'number' && typeof ctx.endLine === 'number') {
        items.push({
          item: {
            fileLineRange: {
              absoluteUri: ctx.uri,
              startLine: ctx.startLine,
              endLine: ctx.endLine,
            },
          },
        });
      } else {
        items.push({ item: { file: { absoluteUri: ctx.uri } } });
      }
    } else if (ctx.type === 'directory' && ctx.uri) {
      items.push({ item: { directory: { absoluteUri: ctx.uri } } });
    } else if (ctx.content || ctx.uri) {
      items.push({
        item: {
          textBlock: {
            content: ctx.content ?? `Reference: ${ctx.uri ?? ctx.label ?? ''}`,
            label: ctx.label,
          },
        },
      });
    }
  }

  if (text) {
    const commandMap = new Map<string, SlashCommandInfo>();
    for (const cmd of availableSlashCommands ?? []) {
      if (cmd.name) {
        commandMap.set(cmd.name.toLowerCase(), cmd);
      }
    }

    let matchedSlash = false;
    let pushedTrailingText = false;
    if (commandMap.size > 0) {
      const regex = /(^|\s)\/([a-zA-Z0-9_-]+)(?=\s|$)/g;
      let cursor = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text)) !== null) {
        const leadingWs = match[1] ?? '';
        const cmdName = match[2] ?? '';
        const matchedInfo = commandMap.get(cmdName.toLowerCase());
        if (!matchedInfo) continue;

        const slashStart = match.index + leadingWs.length;
        if (slashStart > cursor) {
          items.push({ text: text.slice(cursor, slashStart) });
        }
        items.push({
          item: {
            slashCommand: {
              info: matchedInfo,
            },
          },
        });
        matchedSlash = true;
        pushedTrailingText = false;
        cursor = slashStart + 1 + cmdName.length;
      }

      if (matchedSlash) {
        if (cursor < text.length) {
          items.push({ text: text.slice(cursor) });
          pushedTrailingText = true;
        }
        if (!pushedTrailingText) {
          // Match Antigravity Desktop payload for bare slash commands (e.g. "/compact" + " ")
          items.push({ text: ' ' });
        }
      } else {
        items.push({ text });
      }
    } else {
      items.push({ text });
    }
  }

  return items;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ORCHESTRATOR_CACHE_PATH = path.resolve(__dirname, '..', '.bridge-orchestrator.json');

export class ConnectRpcError extends Error {
  constructor(
    public readonly method: string,
    public readonly statusCode: number,
    public readonly responseText: string
  ) {
    super(`ConnectRPC ${method} failed (HTTP ${statusCode}): ${responseText}`);
    this.name = 'ConnectRpcError';
  }
}

export function isNotFoundError(err: unknown): boolean {
  if (err instanceof ConnectRpcError) {
    return err.statusCode === 404 || /not_found/i.test(err.responseText);
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /\(HTTP 404\)|not_found/i.test(msg);
}

/**
 * Self-healing ConnectRPC client for Antigravity's local LanguageServerService.
 * Automatically re-discovers the Windows Language Server if it restarts on a new port/token.
 */
export class ConnectRpcClient {
  private server: DiscoveredServer | null = null;
  private lastError: string | null = null;
  private discoveryInFlight: Promise<DiscoveredServer | null> | null = null;

  getServer(): DiscoveredServer | null {
    return this.server;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  async rediscover(): Promise<DiscoveredServer | null> {
    if (this.discoveryInFlight) {
      return this.discoveryInFlight;
    }

    this.discoveryInFlight = (async () => {
      try {
        const result = await discoverAntigravityServer();
        this.server = result.server;
        this.lastError = result.server
          ? null
          : 'No active Antigravity Language Server found. Make sure Antigravity Desktop is open.';
        return result.server;
      } catch (err) {
        this.server = null;
        this.lastError = err instanceof Error ? err.message : String(err);
        return null;
      } finally {
        this.discoveryInFlight = null;
      }
    })();

    return this.discoveryInFlight;
  }

  async ensureConnected(): Promise<DiscoveredServer> {
    if (this.server) return this.server;
    const discovered = await this.rediscover();
    if (!discovered) {
      throw new Error(this.lastError ?? 'Antigravity Language Server not connected');
    }
    return discovered;
  }

  async call<T = Record<string, unknown>>(
    method: string,
    body: Record<string, unknown> = {},
    timeoutMs = 15_000
  ): Promise<T> {
    let server = await this.ensureConnected();

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await postConnectRpc<T>({
          protocol: server.protocol,
          host: server.host,
          port: server.port,
          servicePrefix: server.servicePrefix,
          method,
          csrfToken: server.csrfToken,
          body,
          timeoutMs,
        });

        if (res.statusCode >= 200 && res.statusCode < 300) {
          this.lastError = null;
          return res.data;
        }

        // Auth/port mismatch -> LS likely restarted on a new port/token
        if ((res.statusCode === 401 || res.statusCode === 403) && attempt === 0) {
          this.server = null;
          server = await this.ensureConnected();
          continue;
        }

        const errText = JSON.stringify(res.data).slice(0, 400);
        throw new ConnectRpcError(method, res.statusCode, errText);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isTransportErr =
          /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|socket hang up/i.test(message);
        if (isTransportErr && attempt === 0) {
          this.server = null;
          server = await this.ensureConnected();
          continue;
        }
        const isAppClientErr =
          err instanceof ConnectRpcError &&
          err.statusCode >= 400 &&
          err.statusCode < 500 &&
          err.statusCode !== 401 &&
          err.statusCode !== 403;
        if (isAppClientErr) {
          // Application-level 4xx (e.g. 404 trajectory not found) means LS itself is healthy.
          this.lastError = null;
        } else {
          this.lastError = message;
        }
        throw err;
      }
    }

    throw new Error(`ConnectRPC ${method} failed after retry`);
  }

  getAllCascadeTrajectories(): Promise<Record<string, unknown>> {
    return this.call('GetAllCascadeTrajectories', {});
  }

  getCascadeTrajectory(cascadeId: string): Promise<Record<string, unknown>> {
    return this.call('GetCascadeTrajectory', { cascadeId });
  }

  startCascade(workspaceUri?: string): Promise<Record<string, unknown>> {
    const payload: Record<string, unknown> = {
      source: 'CORTEX_TRAJECTORY_SOURCE_INTERACTIVE_CASCADE',
    };
    if (workspaceUri) {
      payload.workspaceUris = [workspaceUri];
    }
    return this.call('StartCascade', payload);
  }

  getCascadeModelConfigData(): Promise<Record<string, unknown>> {
    return this.call('GetCascadeModelConfigData', {});
  }

  getUserStatus(): Promise<Record<string, unknown>> {
    return this.call('GetUserStatus', {});
  }

  retrieveUserQuotaSummary(): Promise<Record<string, unknown>> {
    return this.call('RetrieveUserQuotaSummary', {});
  }

  async getOrchestratorSettings(): Promise<OrchestratorSettings> {
    let fromCache: OrchestratorSettings = {};
    try {
      if (fs.existsSync(ORCHESTRATOR_CACHE_PATH)) {
        const parsed = JSON.parse(
          fs.readFileSync(ORCHESTRATOR_CACHE_PATH, 'utf8')
        ) as OrchestratorSettings;
        fromCache = {
          orchestratorModel: parsed.orchestratorModel || undefined,
          orchestratorExecutorModel: parsed.orchestratorExecutorModel || undefined,
        };
      }
    } catch {
      // Ignore corrupt cache file
    }

    try {
      const cfg = await this.call<Record<string, unknown>>('JetboxReadUserConfig', {});
      const userConfig =
        cfg.userConfig && typeof cfg.userConfig === 'object'
          ? (cfg.userConfig as Record<string, unknown>)
          : cfg;
      const userSettings =
        userConfig.userSettings && typeof userConfig.userSettings === 'object'
          ? (userConfig.userSettings as Record<string, unknown>)
          : {};
      return {
        orchestratorModel:
          typeof userSettings.orchestratorModel === 'string' && userSettings.orchestratorModel
            ? userSettings.orchestratorModel
            : fromCache.orchestratorModel,
        orchestratorExecutorModel:
          typeof userSettings.orchestratorExecutorModel === 'string' &&
          userSettings.orchestratorExecutorModel
            ? userSettings.orchestratorExecutorModel
            : fromCache.orchestratorExecutorModel,
      };
    } catch {
      return fromCache;
    }
  }

  async updateOrchestratorSettings(
    update: OrchestratorSettings
  ): Promise<OrchestratorSettings> {
    const current = await this.getOrchestratorSettings();
    const next: OrchestratorSettings = {
      orchestratorModel:
        update.orchestratorModel !== undefined
          ? update.orchestratorModel || undefined
          : current.orchestratorModel,
      orchestratorExecutorModel:
        update.orchestratorExecutorModel !== undefined
          ? update.orchestratorExecutorModel || undefined
          : current.orchestratorExecutorModel,
    };

    try {
      fs.writeFileSync(ORCHESTRATOR_CACHE_PATH, JSON.stringify(next, null, 2), { mode: 0o600 });
    } catch {
      // Ignore filesystem write issues
    }

    try {
      const raw = await this.call<Record<string, unknown>>('JetboxReadUserConfig', {});
      const existingUserConfig =
        raw.userConfig && typeof raw.userConfig === 'object'
          ? { ...(raw.userConfig as Record<string, unknown>) }
          : {};
      const existingSettings =
        existingUserConfig.userSettings && typeof existingUserConfig.userSettings === 'object'
          ? { ...(existingUserConfig.userSettings as Record<string, unknown>) }
          : {};

      if (next.orchestratorModel) {
        existingSettings.orchestratorModel = next.orchestratorModel;
      } else {
        delete existingSettings.orchestratorModel;
      }
      if (next.orchestratorExecutorModel) {
        existingSettings.orchestratorExecutorModel = next.orchestratorExecutorModel;
      } else {
        delete existingSettings.orchestratorExecutorModel;
      }

      await this.call('JetboxWriteState', {
        userConfig: {
          ...existingUserConfig,
          userSettings: existingSettings,
        },
      });
    } catch {
      // Cache fallback still persists across bridge restarts
    }

    return next;
  }

  getPermissionSettings(): Promise<Record<string, unknown>> {
    return this.call('GetPermissionSettings', {});
  }

  updatePermissionSettings(
    preset: string,
    artifactReviewMode?: string
  ): Promise<Record<string, unknown>> {
    const payload: Record<string, unknown> = { preset };
    if (artifactReviewMode) {
      payload.artifactReviewMode = artifactReviewMode;
    }
    return this.call('UpdatePermissionSettings', payload);
  }

  getAllSkills(): Promise<Record<string, unknown>> {
    return this.call('GetAllSkills', {});
  }

  getAllRules(): Promise<Record<string, unknown>> {
    return this.call('GetAllRules', {});
  }

  getAllWorkflows(): Promise<Record<string, unknown>> {
    return this.call('GetAllWorkflows', {});
  }

  getSlashCommands(cascadeId: string): Promise<Record<string, unknown>> {
    return this.call('GetSlashCommands', { cascadeId });
  }

  sendUserCascadeMessage(
    cascadeId: string,
    text: string,
    options?: {
      model?: string;
      orchestratorExecutorModel?: string;
      deliveryStrategy?: 'when_idle' | 'next_invocation';
      media?: MediaAttachment[];
      contextItems?: ContextAttachment[];
      availableSlashCommands?: SlashCommandInfo[];
      extraConfig?: Record<string, unknown>;
    }
  ): Promise<Record<string, unknown>> {
    const items = buildUserMessageItems(
      text,
      options?.contextItems ?? [],
      options?.availableSlashCommands
    );

    const payload: Record<string, unknown> = {
      cascadeId,
      items,
      ...(options?.extraConfig ?? {}),
    };

    if (options?.deliveryStrategy === 'when_idle') {
      payload.deliveryStrategy = 'MESSAGE_DELIVERY_STRATEGY_WHEN_IDLE';
    } else if (options?.deliveryStrategy === 'next_invocation') {
      payload.deliveryStrategy = 'MESSAGE_DELIVERY_STRATEGY_NEXT_INVOCATION';
    }

    if (options?.media && options.media.length > 0) {
      payload.media = options.media.map((m) => ({
        mimeType: m.mimeType,
        inlineData: m.inlineData,
        ...(m.displayName ? { displayName: m.displayName } : {}),
        ...(m.uri ? { uri: m.uri } : {}),
      }));
    }

    if (options?.model || options?.orchestratorExecutorModel) {
      const plannerConfig: Record<string, unknown> = {};
      if (options.model) {
        plannerConfig.requestedModel = { model: options.model };
      }
      if (options.orchestratorExecutorModel) {
        plannerConfig.planExecuteConfig = {
          executionModel: options.orchestratorExecutorModel,
        };
      }
      payload.cascadeConfig = { plannerConfig };
    }

    return this.call('SendUserCascadeMessage', payload, 30_000);
  }

  deleteQueuedUserInputStep(cascadeId: string, stepIndex: number): Promise<Record<string, unknown>> {
    return this.call('DeleteQueuedUserInputStep', { cascadeId, stepIndex });
  }

  handleCascadeUserInteraction(params: {
    cascadeId: string;
    trajectoryId?: string;
    stepIndex: number;
    approved: boolean;
    kind?: string;
    commandLine?: string;
    responseText?: string;
  }): Promise<Record<string, unknown>> {
    const { cascadeId, trajectoryId, stepIndex, approved, kind, commandLine, responseText } =
      params;

    const interaction: Record<string, unknown> = {
      trajectoryId: trajectoryId ?? cascadeId,
      stepIndex,
    };

    if (kind === 'permission') {
      interaction.permission = {
        allow: approved,
        scope: 'PERMISSION_SCOPE_ONCE',
      };
    } else if (kind === 'file') {
      interaction.filePermission = { allow: approved };
    } else if (responseText !== undefined) {
      interaction.freeform = { response: responseText };
    } else {
      interaction.runCommand = commandLine
        ? { confirm: approved, proposedCommandLine: commandLine }
        : { confirm: approved };
    }

    return this.call('HandleCascadeUserInteraction', {
      cascadeId,
      interaction,
    });
  }

  cancelCascadeInvocation(cascadeId: string): Promise<Record<string, unknown>> {
    return this.call('CancelCascadeInvocation', { cascadeId });
  }
}
