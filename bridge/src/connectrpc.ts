import { discoverAntigravityServer, postConnectRpc } from './discovery.js';
import type { DiscoveredServer } from './types.js';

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
        throw new Error(`ConnectRPC ${method} failed (HTTP ${res.statusCode}): ${errText}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isTransportErr =
          /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|socket hang up/i.test(message);
        if (isTransportErr && attempt === 0) {
          this.server = null;
          server = await this.ensureConnected();
          continue;
        }
        this.lastError = message;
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
    const payload: Record<string, unknown> = {};
    if (workspaceUri) {
      payload.workspaceUris = [workspaceUri];
    }
    return this.call('StartCascade', payload);
  }

  sendUserCascadeMessage(
    cascadeId: string,
    text: string,
    extraConfig?: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    // Standard ConnectRPC JSON shape for SendUserCascadeMessage.
    // If your desktop build expects different field nesting, run `npm run probe` and adjust here.
    const payload: Record<string, unknown> = {
      cascadeId,
      items: [{ text }],
      ...(extraConfig ?? {}),
    };
    return this.call('SendUserCascadeMessage', payload, 30_000);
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
