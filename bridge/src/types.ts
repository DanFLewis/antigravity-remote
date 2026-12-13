export type ConversationStatus = 'running' | 'waiting_for_approval' | 'idle' | 'error';

export type StepKind =
  | 'user'
  | 'assistant'
  | 'thinking'
  | 'tool_call'
  | 'command'
  | 'file_diff'
  | 'status'
  | 'unknown';

export interface PendingApproval {
  stepIndex: number;
  kind: 'permission' | 'command' | 'file' | 'tool' | 'question' | 'unknown';
  title: string;
  description: string;
  commandLine?: string;
  filePath?: string;
  rawInteraction?: unknown;
}

export interface NormalizedStep {
  index: number;
  kind: StepKind;
  title?: string;
  content: string;
  thinking?: string;
  commandLine?: string;
  commandOutput?: string;
  filePath?: string;
  diff?: string;
  diffAdditions?: number;
  diffDeletions?: number;
  status?: string;
  timestamp?: string;
  pendingApproval?: PendingApproval;
}

export interface ConversationSummary {
  id: string;
  title: string;
  workspace?: string;
  status: ConversationStatus;
  stepCount: number;
  updatedAt?: string;
  hasPendingApproval: boolean;
  archived?: boolean;
  pinned?: boolean;
  lastMessagePreview?: string;
}

export interface NormalizedTrajectory {
  id: string;
  trajectoryId?: string;
  title: string;
  workspace?: string;
  status: ConversationStatus;
  updatedAt?: string;
  steps: NormalizedStep[];
  pendingApproval?: PendingApproval;
  rawStepCount: number;
}

export interface DiscoveredServer {
  pid: number;
  processName: string;
  protocol: 'https' | 'http';
  host: string;
  port: number;
  csrfToken: string;
  servicePrefix: string;
  workspaceId?: string;
  discoveredAt: string;
}

export interface BridgeStatus {
  bridgeVersion: string;
  hostName: string;
  connected: boolean;
  server: Omit<DiscoveredServer, 'csrfToken'> & { hasCsrfToken: boolean } | null;
  lastError: string | null;
  seq: number;
  activeConversationCount: number;
}

export type BridgeEventType =
  | 'hello'
  | 'status'
  | 'conversations_updated'
  | 'trajectory_updated'
  | 'approval_required'
  | 'turn_completed'
  | 'error';

export interface BridgeEvent {
  seq: number;
  type: BridgeEventType;
  timestamp: string;
  conversationId?: string;
  status?: BridgeStatus;
  conversations?: ConversationSummary[];
  trajectory?: NormalizedTrajectory;
  approval?: PendingApproval;
  message?: string;
}

export interface PairingPayload {
  url: string;
  token: string;
  hostName: string;
}
