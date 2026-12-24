export type ConversationStatus = 'running' | 'waiting_for_approval' | 'idle' | 'error';

export type StepKind =
  | 'user'
  | 'assistant'
  | 'thinking'
  | 'tool_call'
  | 'command'
  | 'file_diff'
  | 'subagent'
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
  startLine?: number;
  endLine?: number;
  diff?: string;
  diffAdditions?: number;
  diffDeletions?: number;
  subagentId?: string;
  subagentRole?: string;
  subagentType?: string;
  subagentModel?: string;
  subagentStatus?: ConversationStatus;
  subagentStepCount?: number;
  attachments?: string[];
  status?: string;
  timestamp?: string;
  isQueued?: boolean;
  pendingApproval?: PendingApproval;
}

export interface QueuedMessage {
  stepIndex: number;
  text: string;
  attachments?: string[];
  timestamp?: string;
  status?: string;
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
  planExecute?: boolean;
  lastMessagePreview?: string;
}

export interface SubagentRunSummary {
  id: string;
  parentId: string;
  rootId?: string;
  role: string;
  typeName: string;
  prompt?: string;
  modelOption?: string;
  status: ConversationStatus;
  stepCount: number;
  updatedAt?: string;
}

export interface ReferencedFile {
  path: string;
  name: string;
  kind: 'edited' | 'read' | 'linked' | 'artifact';
  startLine?: number;
  endLine?: number;
}

export interface FileContentResponse {
  path: string;
  name: string;
  language: string;
  isMarkdown: boolean;
  isImage: boolean;
  content?: string;
  imageDataUrl?: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  highlightStart?: number;
  highlightEnd?: number;
  truncated: boolean;
  sizeBytes: number;
}

export interface NormalizedTrajectory {
  id: string;
  trajectoryId?: string;
  title: string;
  workspace?: string;
  activeModel?: string;
  activeModelLabel?: string;
  planExecute?: boolean;
  plannerHintModel?: string;
  parentConversationId?: string;
  subagentRole?: string;
  subagentType?: string;
  subagents?: SubagentRunSummary[];
  referencedFiles?: ReferencedFile[];
  status: ConversationStatus;
  updatedAt?: string;
  steps: NormalizedStep[];
  queuedMessages?: QueuedMessage[];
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

export interface MediaAttachment {
  mimeType: string;
  inlineData: string;
  displayName?: string;
  uri?: string;
}

export interface ContextAttachment {
  type: 'file' | 'directory' | 'textBlock' | 'rule' | 'skill' | 'workflow' | 'conversation';
  uri?: string;
  label?: string;
  content?: string;
  startLine?: number;
  endLine?: number;
}

export interface ModelOption {
  id: string;
  label: string;
  supportsImages: boolean;
  supportedMimeTypes: string[];
  remainingFraction?: number;
  resetTime?: string;
  tagTitle?: string;
  tagDescription?: string;
}

export interface PermissionPresetOption {
  id: string;
  label: string;
  description: string;
}

export interface PermissionSettingsState {
  globalPreset: string;
  globalArtifactReviewMode?: string;
  presets: PermissionPresetOption[];
}

export interface ContextCatalogEntry {
  type: ContextAttachment['type'];
  label: string;
  subtitle?: string;
  uri?: string;
  content?: string;
}

export interface ContextCatalog {
  workspaceRoot?: string;
  supportedMimeTypes: string[];
  files: ContextCatalogEntry[];
  directories: ContextCatalogEntry[];
  skills: ContextCatalogEntry[];
  rules: ContextCatalogEntry[];
  workflows: ContextCatalogEntry[];
  conversations: ContextCatalogEntry[];
}

export interface QuotaBucket {
  id: string;
  displayName: string;
  description?: string;
  window: string;
  remainingFraction: number;
  resetTime?: string;
}

export interface QuotaGroup {
  displayName: string;
  description?: string;
  buckets: QuotaBucket[];
}

export interface UsageCredits {
  planName?: string;
  availablePromptCredits?: number;
  monthlyPromptCredits?: number;
  availableFlowCredits?: number;
  monthlyFlowCredits?: number;
}

export interface UsageSummary {
  fetchedAt: string;
  planName?: string;
  credits?: UsageCredits;
  groups: QuotaGroup[];
  models: ModelOption[];
  description?: string;
}

export interface OrchestratorSettings {
  orchestratorModel?: string;
  orchestratorExecutorModel?: string;
  defaultModel?: string;
}

export interface OrchestratorSettingsState {
  settings: OrchestratorSettings;
  presets: ModelOption[];
  models: ModelOption[];
}

export interface SlashCommandInfo {
  name: string;
  type?: string;
  modelFacingText?: string;
  icon?: string;
  definitionPath?: string;
  logo?: string;
}

export interface SlashCommandOption {
  name: string;
  title: string;
  description: string;
  category: 'system' | 'skill' | 'workflow';
  icon?: string;
}
