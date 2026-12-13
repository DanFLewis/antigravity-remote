import type {
  ConversationStatus,
  ConversationSummary,
  NormalizedStep,
  NormalizedTrajectory,
  PendingApproval,
} from './types.js';

type AnyRecord = Record<string, unknown>;

function asRecord(val: unknown): AnyRecord | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as AnyRecord) : null;
}

function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function mapStatus(rawStatus: unknown, hasPendingApproval: boolean): ConversationStatus {
  if (hasPendingApproval) return 'waiting_for_approval';
  const s = String(rawStatus ?? '').toUpperCase();
  if (s.includes('WAITING') || s.includes('PENDING_USER') || s.includes('INTERACTION')) {
    return 'waiting_for_approval';
  }
  if (s.includes('RUNNING') || s.includes('IN_PROGRESS') || s.includes('ACTIVE') || s.includes('GENERATING')) {
    return 'running';
  }
  if (s.includes('ERROR') || s.includes('FAIL')) {
    return 'error';
  }
  return 'idle';
}

function extractTextFromItems(items: unknown): string {
  if (!Array.isArray(items)) return '';
  return items
    .map((item) => {
      const rec = asRecord(item);
      if (!rec) return typeof item === 'string' ? item : '';
      return asString(rec.text) ?? asString(rec.content) ?? '';
    })
    .filter(Boolean)
    .join('\n');
}

function extractPendingApproval(step: AnyRecord, index: number): PendingApproval | undefined {
  const status = String(step.status ?? '').toUpperCase();
  const isWaiting =
    status.includes('WAITING') ||
    status.includes('PENDING') ||
    Boolean(step.requestedInteraction) ||
    Boolean(step.waitingForUser);

  if (!isWaiting) return undefined;

  const runCmd = asRecord(step.runCommand);
  if (runCmd) {
    const commandLine =
      asString(runCmd.commandLine) ??
      asString(runCmd.command) ??
      asString(runCmd.proposedCommandLine) ??
      '(command)';
    return {
      stepIndex: index,
      kind: 'command',
      title: 'Approve Command',
      description: asString(runCmd.cwd) ? `CWD: ${runCmd.cwd}` : 'Agent wants to run a shell command.',
      commandLine,
      rawInteraction: step.requestedInteraction ?? runCmd,
    };
  }

  const filePerm = asRecord(step.filePermission) ?? asRecord(step.codeAction);
  if (filePerm) {
    const filePath =
      asString(filePerm.absolutePath) ??
      asString(filePerm.filePath) ??
      asString(filePerm.targetFile);
    return {
      stepIndex: index,
      kind: 'file',
      title: 'Approve File Access',
      description: filePath ? `Target: ${filePath}` : 'Agent requests file permission.',
      filePath,
      rawInteraction: step.requestedInteraction ?? filePerm,
    };
  }

  const reqInteraction = asRecord(step.requestedInteraction);
  return {
    stepIndex: index,
    kind: 'tool',
    title: 'Approval Required',
    description:
      asString(reqInteraction?.message) ??
      asString(reqInteraction?.prompt) ??
      'Agent is waiting for your confirmation.',
    rawInteraction: reqInteraction ?? step,
  };
}

/**
 * Normalizes a single raw ConnectRPC trajectory step into a mobile-friendly card/message.
 */
export function normalizeStep(rawStep: unknown, index: number): NormalizedStep {
  const step = asRecord(rawStep) ?? {};
  const meta = asRecord(step.metadata);
  const timestamp = asString(meta?.createdAt) ?? asString(step.createdAt);
  const status = asString(step.status);
  const pendingApproval = extractPendingApproval(step, index);

  // 1. User message step
  const userInput = asRecord(step.userInput);
  if (userInput) {
    const content =
      asString(userInput.userResponse) ??
      asString(userInput.text) ??
      extractTextFromItems(userInput.items) ??
      '';
    return {
      index,
      kind: 'user',
      content: content || '(empty prompt)',
      status,
      timestamp,
    };
  }

  // 2. Assistant / Planner response step
  const planner = asRecord(step.plannerResponse);
  if (planner) {
    const response =
      asString(planner.modifiedResponse) ??
      asString(planner.response) ??
      asString(planner.text) ??
      '';
    const thinking = asString(planner.thinking);
    return {
      index,
      kind: response ? 'assistant' : 'thinking',
      content: response,
      thinking,
      status,
      timestamp,
      pendingApproval,
    };
  }

  // 3. Command execution step
  const runCmd = asRecord(step.runCommand);
  if (runCmd) {
    const commandLine =
      asString(runCmd.commandLine) ??
      asString(runCmd.command) ??
      asString(runCmd.proposedCommandLine) ??
      '';
    const combinedOutput = asRecord(runCmd.combinedOutput);
    const commandOutput =
      asString(combinedOutput?.full) ??
      asString(runCmd.output) ??
      asString(runCmd.stdout) ??
      '';
    return {
      index,
      kind: 'command',
      title: asString(runCmd.cwd) ? `Run command (${runCmd.cwd})` : 'Run command',
      content: commandLine,
      commandLine,
      commandOutput,
      status,
      timestamp,
      pendingApproval,
    };
  }

  // 4. File edit / diff step
  const codeAction = asRecord(step.codeAction) ?? asRecord(step.writeToFile) ?? asRecord(step.editFile);
  if (codeAction) {
    const actionSpec = asRecord(codeAction.actionSpec);
    const filePath =
      asString(codeAction.targetFile) ??
      asString(codeAction.filePath) ??
      asString(actionSpec?.targetFile) ??
      'Modified file';
    const diff =
      asString(codeAction.diff) ??
      asString(codeAction.unifiedDiff) ??
      asString(codeAction.description) ??
      '';
    return {
      index,
      kind: 'file_diff',
      title: filePath,
      filePath,
      diff,
      content: asString(codeAction.description) ?? `Edited ${filePath}`,
      status,
      timestamp,
      pendingApproval,
    };
  }

  // 5. Generic tool call fallback (viewFile, grepSearch, webSearch, mcpTool, etc.)
  const stepType = asString(step.type) ?? '';
  const knownToolKeys = [
    'viewFile',
    'grepSearch',
    'findByName',
    'listDir',
    'searchWeb',
    'readUrlContent',
    'mcpTool',
    'browserAction',
    'subagent',
  ];
  for (const key of knownToolKeys) {
    const toolObj = asRecord(step[key]);
    if (toolObj) {
      const summary =
        asString(toolObj.absolutePath) ??
        asString(toolObj.query) ??
        asString(toolObj.url) ??
        asString(toolObj.toolName) ??
        JSON.stringify(toolObj).slice(0, 240);
      return {
        index,
        kind: 'tool_call',
        title: key,
        content: summary,
        status,
        timestamp,
        pendingApproval,
      };
    }
  }

  // 6. Unknown step fallback — keep readable instead of dropping data
  const fallbackLabel = stepType.replace(/^CORTEX_STEP_TYPE_/, '') || 'Event';
  return {
    index,
    kind: pendingApproval ? 'tool_call' : 'unknown',
    title: fallbackLabel,
    content: JSON.stringify(step).slice(0, 300),
    status,
    timestamp,
    pendingApproval,
  };
}

/**
 * Normalizes GetAllCascadeTrajectories response into a sorted list of ConversationSummary items.
 */
export function normalizeTrajectoryList(raw: Record<string, unknown>): ConversationSummary[] {
  const summariesMap = asRecord(raw.trajectorySummaries);
  const results: ConversationSummary[] = [];

  if (summariesMap) {
    for (const [id, entry] of Object.entries(summariesMap)) {
      const rec = asRecord(entry) ?? {};
      const trajMeta = asRecord(rec.trajectoryMetadata);
      // Skip internal subagent child trajectories
      if (
        Boolean(asString(trajMeta?.parentConversationId)) ||
        (typeof trajMeta?.nestingDepth === 'number' && trajMeta.nestingDepth > 0)
      ) {
        continue;
      }

      const annotations = asRecord(rec.annotations);
      const archived = Boolean(annotations?.archived ?? rec.archived);
      const pinned = Boolean(annotations?.pinned ?? rec.pinned);

      const statusStr = String(rec.status ?? '');
      const hasPendingApproval =
        statusStr.toUpperCase().includes('WAITING') ||
        Boolean(rec.waitingForUser) ||
        Boolean(rec.hasPendingInteraction);
      const workspaces = Array.isArray(rec.workspaces) ? rec.workspaces : [];
      const firstWs = asRecord(workspaces[0]);
      const workspace =
        asString(firstWs?.workspaceFolderAbsoluteUri) ??
        asString(rec.workspaceUri) ??
        asString(rec.cwd);

      results.push({
        id,
        title:
          asString(annotations?.title) ??
          asString(rec.summary) ??
          asString(rec.title) ??
          `Chat ${id.slice(0, 8)}`,
        workspace,
        status: mapStatus(rec.status, hasPendingApproval),
        stepCount: typeof rec.stepCount === 'number' ? rec.stepCount : 0,
        updatedAt:
          asString(rec.lastModifiedTime) ??
          asString(rec.updatedAt) ??
          asString(rec.createdTime),
        hasPendingApproval,
        archived,
        pinned,
        lastMessagePreview: asString(rec.lastMessagePreview),
      });
    }
  } else if (Array.isArray(raw.trajectories)) {
    for (const entry of raw.trajectories) {
      const rec = asRecord(entry) ?? {};
      const id = asString(rec.cascadeId) ?? asString(rec.trajectoryId) ?? asString(rec.id);
      if (!id) continue;
      const annotations = asRecord(rec.annotations);
      results.push({
        id,
        title:
          asString(annotations?.title) ??
          asString(rec.summary) ??
          asString(rec.title) ??
          `Chat ${id.slice(0, 8)}`,
        status: mapStatus(rec.status, false),
        stepCount: typeof rec.stepCount === 'number' ? rec.stepCount : 0,
        updatedAt: asString(rec.lastModifiedTime) ?? asString(rec.updatedAt),
        hasPendingApproval: false,
        archived: Boolean(annotations?.archived ?? rec.archived),
        pinned: Boolean(annotations?.pinned ?? rec.pinned),
      });
    }
  }

  return results.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
  });
}

/**
 * Normalizes GetCascadeTrajectory response into a full NormalizedTrajectory.
 */
export function normalizeTrajectory(
  cascadeId: string,
  raw: Record<string, unknown>,
  fallbackSummary?: ConversationSummary
): NormalizedTrajectory {
  const trajectory = asRecord(raw.trajectory) ?? raw;
  const rawSteps = Array.isArray(trajectory.steps) ? trajectory.steps : [];

  const steps: NormalizedStep[] = [];
  let pendingApproval: PendingApproval | undefined;

  rawSteps.forEach((rawStep, idx) => {
    const normalized = normalizeStep(rawStep, idx);
    if (normalized.pendingApproval) {
      pendingApproval = normalized.pendingApproval;
    }
    // Filter out empty internal housekeeping steps unless they need approval
    if (normalized.kind !== 'unknown' || normalized.pendingApproval) {
      steps.push(normalized);
    }
  });

  const status = mapStatus(raw.status ?? trajectory.status ?? fallbackSummary?.status, Boolean(pendingApproval));

  return {
    id: cascadeId,
    title:
      asString(trajectory.summary) ??
      asString(raw.summary) ??
      fallbackSummary?.title ??
      `Chat ${cascadeId.slice(0, 8)}`,
    workspace: fallbackSummary?.workspace,
    status,
    updatedAt:
      asString(trajectory.lastModifiedTime) ??
      fallbackSummary?.updatedAt ??
      new Date().toISOString(),
    steps,
    pendingApproval,
    rawStepCount: rawSteps.length,
  };
}
