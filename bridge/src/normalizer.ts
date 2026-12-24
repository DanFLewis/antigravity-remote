import type {
  ConversationStatus,
  ConversationSummary,
  ModelOption,
  NormalizedStep,
  NormalizedTrajectory,
  PendingApproval,
  QueuedMessage,
  ReferencedFile,
  SlashCommandInfo,
  SlashCommandOption,
  SubagentRunSummary,
} from './types.js';

export function resolveCatalogModel(
  catalog: ModelOption[],
  modelId?: string,
  modelLabel?: string
): { id?: string; label?: string } {
  if (catalog.length === 0) {
    return { id: modelId, label: modelLabel };
  }
  if (modelId) {
    const byId = catalog.find((m) => m.id === modelId);
    if (byId) {
      return { id: byId.id, label: byId.label };
    }
  }
  if (modelLabel) {
    const target = modelLabel.trim().toLowerCase();
    const byLabel = catalog.find((m) => m.label.trim().toLowerCase() === target);
    if (byLabel) {
      return { id: byLabel.id, label: byLabel.label };
    }
  }
  return { id: modelId, label: modelLabel };
}

export function resolveOrchestratorCatalogModel(
  catalog: ModelOption[],
  plannerHintModel?: string,
  plannerHintLabel?: string,
  fallbackAgentModel?: string
): { id?: string; label?: string } {
  const hint = `${plannerHintModel ?? ''} ${plannerHintLabel ?? ''}`.toLowerCase();
  const findByLabelPart = (part: string): ModelOption | undefined =>
    catalog.find((m) => /orchestrator/i.test(m.label) && m.label.toLowerCase().includes(part));

  if (catalog.length > 0) {
    if (
      hint.includes('carbon') ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M667' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M427' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M437' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M438'
    ) {
      const m = findByLabelPart('carbon');
      if (m) return { id: m.id, label: m.label };
    }
    if (hint.includes('argon') || plannerHintModel === 'MODEL_PLACEHOLDER_M681') {
      const m = findByLabelPart('argon');
      if (m) return { id: m.id, label: m.label };
    }
    if (
      hint.includes('neon') ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M537' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M532' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M533' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M534' ||
      plannerHintModel === 'MODEL_PLACEHOLDER_M535'
    ) {
      const m = findByLabelPart('neon');
      if (m) return { id: m.id, label: m.label };
    }
    if (fallbackAgentModel) {
      const m = catalog.find((item) => item.id === fallbackAgentModel && /orchestrator/i.test(item.label));
      if (m) return { id: m.id, label: m.label };
    }
    const neonOrAny = findByLabelPart('neon') ?? catalog.find((m) => /orchestrator/i.test(m.label));
    if (neonOrAny) return { id: neonOrAny.id, label: neonOrAny.label };
  }

  return {
    id: fallbackAgentModel ?? 'MODEL_PLACEHOLDER_M537',
    label: 'Orchestrator (Neon)',
  };
}

type AnyRecord = Record<string, unknown>;

function asRecord(val: unknown): AnyRecord | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as AnyRecord) : null;
}

function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function asNumber(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function cleanFileUri(raw?: string): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw.trim();
  if (cleaned.startsWith('file:///')) {
    cleaned = cleaned.slice('file:///'.length);
    // Preserve POSIX leading slash if it isn't a Windows drive path like C:/
    if (!/^[A-Za-z]:/.test(cleaned) && !cleaned.startsWith('/')) {
      cleaned = `/${cleaned}`;
    }
  } else if (cleaned.startsWith('file://')) {
    cleaned = cleaned.slice('file://'.length);
  }
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // Keep raw if percent-encoding is malformed
  }
  return cleaned.replace(/\\/g, '/');
}

function basename(filePath?: string): string | undefined {
  if (!filePath) return undefined;
  const parts = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : filePath;
}

function formatUnifiedDiff(unifiedDiff: unknown): string {
  if (typeof unifiedDiff === 'string') return unifiedDiff;
  const rec = asRecord(unifiedDiff);
  if (!rec || !Array.isArray(rec.lines)) return '';

  const rawLines = rec.lines as Array<{ text?: unknown; type?: unknown }>;
  const isChanged = (line: { type?: unknown }): boolean => {
    const t = String(line.type ?? '').toUpperCase();
    return Boolean(t) && !t.endsWith('UNCHANGED');
  };

  const keep = new Array<boolean>(rawLines.length).fill(false);
  for (let i = 0; i < rawLines.length; i++) {
    if (!isChanged(rawLines[i])) continue;
    const start = Math.max(0, i - 2);
    const end = Math.min(rawLines.length - 1, i + 2);
    for (let j = start; j <= end; j++) {
      keep[j] = true;
    }
  }

  const out: string[] = [];
  let prevKept = -1;
  for (let i = 0; i < rawLines.length; i++) {
    if (!keep[i]) continue;
    if (prevKept !== -1 && i > prevKept + 1) {
      out.push('...');
    }
    const line = rawLines[i];
    const t = String(line.type ?? '').toUpperCase();
    const prefix =
      t.endsWith('INSERT') || t.endsWith('ADD') || t.endsWith('ADDED')
        ? '+ '
        : t.endsWith('DELETE') || t.endsWith('REMOVE') || t.endsWith('REMOVED')
          ? '- '
          : '  ';
    const text = String(line.text ?? '').replace(/\r$/, '');
    out.push(`${prefix}${text}`);
    prevKept = i;
    if (out.length >= 200) {
      out.push('... (diff truncated)');
      break;
    }
  }

  return out.join('\n');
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
      const subItem = asRecord(rec.item);
      const slashName = asString(asRecord(asRecord(subItem?.slashCommand)?.info)?.name);
      if (slashName) {
        return `/${slashName}`;
      }
      return asString(rec.text) ?? asString(rec.content) ?? '';
    })
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
}

export function extractSlashCommands(raw: Record<string, unknown>): {
  options: SlashCommandOption[];
  infos: SlashCommandInfo[];
} {
  const list = Array.isArray(raw.commands) ? raw.commands : [];
  const seen = new Set<string>();
  const systemEntries: Array<{ option: SlashCommandOption; info: SlashCommandInfo }> = [];
  const otherEntries: Array<{ option: SlashCommandOption; info: SlashCommandInfo }> = [];

  for (const rawCmd of list) {
    const cmd = asRecord(rawCmd);
    const infoRec = asRecord(cmd?.info);
    const name = asString(infoRec?.name) ?? asString(cmd?.title);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const rawType = asString(infoRec?.type);
    const category: SlashCommandOption['category'] =
      rawType === 'SLASH_COMMAND_TYPE_SYSTEM'
        ? 'system'
        : rawType === 'SLASH_COMMAND_TYPE_SKILL'
          ? 'skill'
          : 'workflow';

    const info: SlashCommandInfo = {
      name,
      ...(rawType ? { type: rawType } : {}),
      ...(asString(infoRec?.modelFacingText)
        ? { modelFacingText: asString(infoRec?.modelFacingText) }
        : {}),
      ...(asString(infoRec?.icon) ? { icon: asString(infoRec?.icon) } : {}),
      ...(asString(infoRec?.definitionPath)
        ? { definitionPath: asString(infoRec?.definitionPath) }
        : {}),
      ...(asString(infoRec?.logo) ? { logo: asString(infoRec?.logo) } : {}),
    };

    const option: SlashCommandOption = {
      name,
      title: asString(cmd?.title) ?? name,
      description: asString(cmd?.description) ?? '',
      category,
      ...(info.icon ? { icon: info.icon } : {}),
    };

    if (category === 'system') {
      systemEntries.push({ option, info });
    } else {
      otherEntries.push({ option, info });
    }
  }

  otherEntries.sort((a, b) => a.option.name.localeCompare(b.option.name));
  const combined = [...systemEntries, ...otherEntries];
  return {
    options: combined.map((e) => e.option),
    infos: combined.map((e) => e.info),
  };
}

function extractPendingApproval(step: AnyRecord, index: number): PendingApproval | undefined {
  const status = String(step.status ?? '').toUpperCase();
  const isWaiting =
    status.includes('WAITING') ||
    status.includes('PENDING_USER') ||
    status.includes('AWAITING_USER') ||
    Boolean(step.requestedInteraction) ||
    Boolean(step.waitingForUser);

  if (!isWaiting) return undefined;

  const reqInteraction = asRecord(step.requestedInteraction);
  const permReq = asRecord(reqInteraction?.permission);
  if (permReq) {
    const resource = asRecord(permReq.resource);
    const action = asString(resource?.action)?.toLowerCase() ?? '';
    const target = asString(resource?.target);
    const reason = asString(permReq.reason);
    const actionDescription = asString(permReq.actionDescription);
    const runCmd = asRecord(step.runCommand);

    const commandLine =
      action === 'command'
        ? target ?? asString(runCmd?.commandLine) ?? asString(runCmd?.proposedCommandLine)
        : undefined;
    const isFileAction =
      action.includes('file') ||
      action.includes('read') ||
      action.includes('write') ||
      action.includes('edit');
    const filePath = isFileAction ? (cleanFileUri(target) ?? target) : undefined;

    const title =
      action === 'command'
        ? 'Approve Command'
        : filePath
          ? 'Approve File Access'
          : actionDescription
            ? `Approve: ${actionDescription}`
            : 'Permission Required';

    const details: string[] = [];
    if (reason) {
      details.push(reason);
    } else if (actionDescription) {
      details.push(actionDescription);
    }
    const cwd = asString(runCmd?.cwd);
    if (cwd) {
      details.push(`CWD: ${cwd}`);
    } else if (!commandLine && target) {
      details.push(`Target: ${cleanFileUri(target) ?? target}`);
    }

    return {
      stepIndex: index,
      kind: 'permission',
      title,
      description: details.join('\n') || 'Agent is waiting for permission.',
      commandLine,
      filePath,
      rawInteraction: reqInteraction,
    };
  }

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
      cleanFileUri(
        asString(asRecord(asRecord(asRecord(filePerm.actionSpec)?.command)?.file)?.absoluteUri)
      ) ??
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

    const attachments: string[] = [];
    if (Array.isArray(userInput.media)) {
      for (const m of userInput.media) {
        const rec = asRecord(m);
        const label =
          asString(rec?.displayName) ??
          basename(cleanFileUri(asString(rec?.uri))) ??
          asString(rec?.mimeType);
        if (label) attachments.push(label);
      }
    }
    if (Array.isArray(userInput.items)) {
      for (const rawItem of userInput.items) {
        const item = asRecord(asRecord(rawItem)?.item);
        if (!item) continue;
        const fileUri =
          asString(asRecord(item.file)?.absoluteUri) ??
          asString(asRecord(item.fileLineRange)?.absoluteUri) ??
          asString(asRecord(item.directory)?.absoluteUri);
        const label =
          basename(cleanFileUri(fileUri)) ??
          asString(asRecord(item.textBlock)?.label) ??
          asString(asRecord(item.textBlock)?.displayLabel);
        if (label) attachments.push(label);
      }
    }

    const isQueued =
      status?.toUpperCase() === 'CORTEX_STEP_STATUS_QUEUED' ||
      Boolean(userInput.isQueuedMessage);

    return {
      index,
      kind: 'user',
      content: content || (attachments.length > 0 ? '' : '(empty prompt)'),
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(isQueued ? { isQueued: true } : {}),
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
    const taskDetails = asRecord(step.taskDetails);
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
      title: asString(taskDetails?.title) ?? (commandLine ? commandLine.slice(0, 80) : 'Run command'),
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
    const specCommand = asRecord(actionSpec?.command);
    const specFile = asRecord(specCommand?.file);
    const actionResult = asRecord(codeAction.actionResult);
    const resultEdit = asRecord(actionResult?.edit);
    const editDiff = asRecord(resultEdit?.diff);
    const diffStats = asRecord(codeAction.diffStats);

    const rawPath =
      asString(specFile?.absoluteUri) ??
      asString(resultEdit?.absoluteUri) ??
      asString(codeAction.targetFile) ??
      asString(codeAction.filePath) ??
      asString(actionSpec?.targetFile);
    const cleanedPath = cleanFileUri(rawPath) ?? rawPath;
    const shortName = basename(cleanedPath) ?? 'Modified file';

    const diff =
      asString(codeAction.diff) ??
      asString(codeAction.unifiedDiff) ??
      (formatUnifiedDiff(editDiff?.unifiedDiff) || undefined) ??
      asString(codeAction.description) ??
      '';

    return {
      index,
      kind: 'file_diff',
      title: shortName,
      filePath: cleanedPath ?? shortName,
      diff,
      diffAdditions: asNumber(diffStats?.additions),
      diffDeletions: asNumber(diffStats?.deletions),
      content: asString(codeAction.description) ?? `Edited ${shortName}`,
      status,
      timestamp,
      pendingApproval,
    };
  }

  // 5. Subagent launch step (invokeSubagent)
  const invokeSub = asRecord(step.invokeSubagent);
  if (invokeSub) {
    const subSpecs = Array.isArray(invokeSub.subagents) ? invokeSub.subagents : [];
    const subResults = Array.isArray(invokeSub.results) ? invokeSub.results : [];
    const firstSpec = asRecord(subSpecs[0]);
    const firstRes = asRecord(subResults[0]);
    const subagentId = asString(firstRes?.conversationId);
    const subagentRole = asString(firstSpec?.role);
    const subagentType = asString(firstSpec?.typeName);
    const subagentModel = asString(firstSpec?.modelOption);
    const initialPrompt = asString(firstSpec?.initialPrompt) ?? '';
    return {
      index,
      kind: 'subagent',
      title: subagentRole ?? subagentType ?? 'Subagent',
      content: initialPrompt,
      subagentId,
      subagentRole,
      subagentType,
      subagentModel,
      status,
      timestamp,
      pendingApproval,
    };
  }

  // 6. Generic tool call fallback (viewFile, grepSearch, webSearch, mcpTool, etc.)
  const stepType = asString(step.type) ?? '';
  const viewFile = asRecord(step.viewFile);
  if (viewFile) {
    const rawUri = asString(viewFile.absolutePathUri) ?? asString(viewFile.absolutePath);
    const cleanedPath = cleanFileUri(rawUri) ?? rawUri ?? 'File';
    const shortName = basename(cleanedPath) ?? cleanedPath;
    const startLine = asNumber(viewFile.startLine);
    const endLine = asNumber(viewFile.endLine);
    const range =
      startLine !== undefined && endLine !== undefined
        ? ` (L${startLine}–${endLine})`
        : endLine !== undefined
          ? ` (L1–${endLine})`
          : '';
    return {
      index,
      kind: 'tool_call',
      title: `Read ${shortName}`,
      content: `${cleanedPath}${range}`,
      filePath: cleanedPath !== 'File' ? cleanedPath : undefined,
      startLine,
      endLine,
      status,
      timestamp,
      pendingApproval,
    };
  }

  const toolLabels: Array<[string, string]> = [
    ['grepSearch', 'Search'],
    ['findByName', 'Find files'],
    ['listDir', 'List directory'],
    ['searchWeb', 'Web search'],
    ['readUrlContent', 'Read URL'],
    ['mcpTool', 'MCP tool'],
    ['browserAction', 'Browser'],
    ['subagent', 'Subagent'],
  ];
  for (const [key, label] of toolLabels) {
    const toolObj = asRecord(step[key]);
    if (toolObj) {
      const summary =
        cleanFileUri(asString(toolObj.absolutePathUri) ?? asString(toolObj.absolutePath)) ??
        asString(toolObj.query) ??
        asString(toolObj.url) ??
        asString(toolObj.toolName) ??
        asString(toolObj.pattern) ??
        JSON.stringify(toolObj).slice(0, 240);
      return {
        index,
        kind: 'tool_call',
        title: label,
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
      const planExecute = annotations?.planExecute === true ? true : undefined;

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
        planExecute,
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
 * Extracts child subagent trajectory summaries from GetAllCascadeTrajectories.
 */
export function extractSubagentSummaries(raw: Record<string, unknown>): SubagentRunSummary[] {
  const summariesMap = asRecord(raw.trajectorySummaries);
  if (!summariesMap) return [];

  const results: SubagentRunSummary[] = [];
  for (const [id, entry] of Object.entries(summariesMap)) {
    const rec = asRecord(entry) ?? {};
    const trajMeta = asRecord(rec.trajectoryMetadata);
    const parentId = asString(trajMeta?.parentConversationId);
    const nestingDepth = typeof trajMeta?.nestingDepth === 'number' ? trajMeta.nestingDepth : 0;
    if (!parentId && nestingDepth <= 0) continue;

    const annotations = asRecord(rec.annotations);
    const spec = asRecord(trajMeta?.subagentSpec);
    const typeName = asString(spec?.typeName) ?? 'subagent';
    const role =
      asString(spec?.role) ??
      asString(annotations?.title) ??
      asString(rec.summary) ??
      asString(rec.title) ??
      typeName;
    const statusStr = String(rec.status ?? '');
    const hasPendingApproval =
      statusStr.toUpperCase().includes('WAITING') ||
      Boolean(rec.waitingForUser) ||
      Boolean(rec.hasPendingInteraction);

    results.push({
      id,
      parentId: parentId ?? '',
      rootId: asString(trajMeta?.rootConversationId),
      role,
      typeName,
      modelOption: asString(spec?.modelOption),
      status: mapStatus(rec.status, hasPendingApproval),
      stepCount: typeof rec.stepCount === 'number' ? rec.stepCount : 0,
      updatedAt:
        asString(rec.lastModifiedTime) ??
        asString(rec.updatedAt) ??
        asString(rec.createdTime),
    });
  }

  return results.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

const FILE_KIND_PRIORITY: Record<ReferencedFile['kind'], number> = {
  edited: 4,
  artifact: 3,
  read: 2,
  linked: 1,
};

function parseFilePathAndLineFragment(rawHref: string): {
  filePath: string;
  startLine?: number;
  endLine?: number;
} | null {
  const hashIdx = rawHref.indexOf('#');
  const uriPart = hashIdx >= 0 ? rawHref.slice(0, hashIdx) : rawHref;
  const fragment = hashIdx >= 0 ? rawHref.slice(hashIdx + 1) : '';
  const cleaned = cleanFileUri(uriPart);
  if (!cleaned) return null;

  let startLine: number | undefined;
  let endLine: number | undefined;
  const lineMatch = fragment.match(/^L(\d+)(?:-L?(\d+))?$/i);
  if (lineMatch) {
    startLine = Number(lineMatch[1]);
    endLine = lineMatch[2] ? Number(lineMatch[2]) : startLine;
  }
  return { filePath: cleaned, startLine, endLine };
}

/**
 * Collects unique referenced files across edits, reads, and assistant file:// markdown links.
 */
export function extractReferencedFiles(steps: NormalizedStep[]): ReferencedFile[] {
  const byKey = new Map<string, ReferencedFile>();

  const upsert = (entry: ReferencedFile) => {
    const clean = entry.path.replace(/\\/g, '/').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...entry, path: clean, name: basename(clean) ?? clean });
      return;
    }
    const upgradeKind = FILE_KIND_PRIORITY[entry.kind] > FILE_KIND_PRIORITY[existing.kind];
    if (upgradeKind) {
      byKey.set(key, {
        path: clean,
        name: basename(clean) ?? clean,
        kind: entry.kind,
        startLine: entry.startLine ?? existing.startLine,
        endLine: entry.endLine ?? existing.endLine,
      });
    } else if (existing.startLine === undefined && entry.startLine !== undefined) {
      existing.startLine = entry.startLine;
      existing.endLine = entry.endLine;
    }
  };

  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.kind === 'file_diff' && step.filePath) {
      upsert({
        path: step.filePath,
        name: basename(step.filePath) ?? step.filePath,
        kind: 'edited',
      });
    } else if (step.kind === 'tool_call' && step.filePath) {
      upsert({
        path: step.filePath,
        name: basename(step.filePath) ?? step.filePath,
        kind: 'read',
        startLine: step.startLine,
        endLine: step.endLine,
      });
    } else if (step.kind === 'assistant' && step.content) {
      const linkRegex = /\[[^\]\n]+\]\((file:\/\/[^)\s]+)\)/gi;
      let match: RegExpExecArray | null;
      while ((match = linkRegex.exec(step.content)) !== null) {
        const parsed = parseFilePathAndLineFragment(match[1]);
        if (!parsed) continue;
        const isArtifact = parsed.filePath.toLowerCase().includes('/.gemini/antigravity/brain/');
        upsert({
          path: parsed.filePath,
          name: basename(parsed.filePath) ?? parsed.filePath,
          kind: isArtifact ? 'artifact' : 'linked',
          startLine: parsed.startLine,
          endLine: parsed.endLine,
        });
      }
    }
  }

  return Array.from(byKey.values()).slice(0, 80);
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
  const queuedMessages: QueuedMessage[] = [];
  const inlineSubagents: SubagentRunSummary[] = [];
  const seenSubIds = new Set<string>();
  let pendingApproval: PendingApproval | undefined;

  rawSteps.forEach((rawStep, idx) => {
    const normalized = normalizeStep(rawStep, idx);
    if (normalized.pendingApproval) {
      pendingApproval = normalized.pendingApproval;
    }

    const rawRec = asRecord(rawStep);
    const invokeSub = asRecord(rawRec?.invokeSubagent);
    if (invokeSub) {
      const subSpecs = Array.isArray(invokeSub.subagents) ? invokeSub.subagents : [];
      const subResults = Array.isArray(invokeSub.results) ? invokeSub.results : [];
      const pairCount = Math.max(subSpecs.length, subResults.length);
      for (let p = 0; p < pairCount; p++) {
        const spec = asRecord(subSpecs[p]);
        const res = asRecord(subResults[p]);
        const subId = asString(res?.conversationId);
        if (!subId || seenSubIds.has(subId)) continue;
        seenSubIds.add(subId);
        inlineSubagents.push({
          id: subId,
          parentId: cascadeId,
          role: asString(spec?.role) ?? asString(spec?.typeName) ?? 'Subagent',
          typeName: asString(spec?.typeName) ?? 'subagent',
          prompt: asString(spec?.initialPrompt),
          modelOption: asString(spec?.modelOption),
          status: 'idle',
          stepCount: 0,
          updatedAt: normalized.timestamp,
        });
      }
    }

    if (normalized.isQueued) {
      queuedMessages.push({
        stepIndex: idx,
        text: normalized.content === '(empty prompt)' ? '' : normalized.content,
        ...(normalized.attachments ? { attachments: normalized.attachments } : {}),
        ...(normalized.timestamp ? { timestamp: normalized.timestamp } : {}),
        ...(normalized.status ? { status: normalized.status } : {}),
      });
      return;
    }
    // Filter out empty internal housekeeping steps unless they need approval
    if (normalized.kind !== 'unknown' || normalized.pendingApproval) {
      steps.push(normalized);
    }
  });

  const status = mapStatus(raw.status ?? trajectory.status ?? fallbackSummary?.status, Boolean(pendingApproval));

  let genModel: string | undefined;
  let genModelLabel: string | undefined;
  let lastGenStepIndex = -1;
  const genMeta = Array.isArray(trajectory.generatorMetadata)
    ? trajectory.generatorMetadata
    : [];
  for (let i = genMeta.length - 1; i >= 0; i--) {
    const metaRec = asRecord(genMeta[i]);
    const chatModel = asRecord(metaRec?.chatModel);
    if (!chatModel) continue;
    const customMeta = asRecord(chatModel.customMetadata);
    genModel =
      asString(chatModel.model) ??
      asString(customMeta?.model_enum) ??
      asString(chatModel.responseModel);
    genModelLabel = asString(chatModel.modelDisplayName);
    if (Array.isArray(metaRec?.stepIndices)) {
      for (const sIdx of metaRec.stepIndices) {
        if (typeof sIdx === 'number' && sIdx > lastGenStepIndex) {
          lastGenStepIndex = sIdx;
        }
      }
    }
    if (genModel || genModelLabel) break;
  }

  let userRequestedModel: string | undefined;
  let lastUserStepIndex = -1;
  let hasPlanExecuteConfig = false;
  let plannerHintModel: string | undefined;
  let executorModelCandidate: string | undefined;
  for (let i = rawSteps.length - 1; i >= 0; i--) {
    const s = asRecord(rawSteps[i]);
    if (!s || String(s.type ?? '').toUpperCase() !== 'CORTEX_STEP_TYPE_USER_INPUT') continue;
    const userInput = asRecord(s.userInput);
    const plannerCfg = asRecord(asRecord(userInput?.lastUserConfig)?.plannerConfig);
    const reqModelObj = asRecord(plannerCfg?.requestedModel);
    const planModelObj = asRecord(plannerCfg?.planModel);
    const execCfg = asRecord(plannerCfg?.planExecuteConfig);
    const execModel = asString(execCfg?.executionModel);
    if (execModel && !executorModelCandidate) {
      executorModelCandidate = execModel;
      hasPlanExecuteConfig = true;
    }
    const candidate =
      asString(reqModelObj?.model) ??
      asString(plannerCfg?.requestedModel) ??
      asString(planModelObj?.model) ??
      asString(plannerCfg?.planModel);
    if (candidate) {
      if (!userRequestedModel) {
        userRequestedModel = candidate;
        lastUserStepIndex = i;
      }
      if (!plannerHintModel && candidate !== execModel) {
        plannerHintModel = candidate;
      }
    }
    if (userRequestedModel && plannerHintModel && hasPlanExecuteConfig) {
      break;
    }
  }

  // If plannerHintModel fell back to Hydrogen executor or wasn't found in USER_INPUT, check earlier generatorMetadata for non-executor planner model
  if (!plannerHintModel || plannerHintModel === executorModelCandidate) {
    for (let i = genMeta.length - 1; i >= 0; i--) {
      const chatModel = asRecord(asRecord(genMeta[i])?.chatModel);
      if (!chatModel) continue;
      const mId = asString(chatModel.model) ?? asString(asRecord(chatModel.customMetadata)?.model_enum);
      const mLabel = asString(chatModel.modelDisplayName) ?? '';
      if (mId && mId !== executorModelCandidate && !/hydrogen/i.test(mLabel)) {
        plannerHintModel = mId;
        break;
      }
    }
  }

  const planExecute = Boolean(fallbackSummary?.planExecute) || hasPlanExecuteConfig;
  const activeModel =
    lastUserStepIndex > lastGenStepIndex && userRequestedModel
      ? userRequestedModel
      : genModel ?? userRequestedModel;
  const activeModelLabel =
    lastUserStepIndex > lastGenStepIndex && userRequestedModel && userRequestedModel !== genModel
      ? undefined
      : genModelLabel;

  const trajMeta = asRecord(trajectory.metadata) ?? asRecord(trajectory.trajectoryMetadata) ?? asRecord(raw.trajectoryMetadata);
  const subagentSpec = asRecord(trajMeta?.subagentSpec);
  const parentConversationId = asString(trajMeta?.parentConversationId);
  const subagentRole = asString(subagentSpec?.role);
  const subagentType = asString(subagentSpec?.typeName);
  const referencedFiles = extractReferencedFiles(steps);

  return {
    id: cascadeId,
    trajectoryId: asString(trajectory.trajectoryId) ?? asString(raw.trajectoryId),
    title:
      asString(trajectory.summary) ??
      asString(raw.summary) ??
      fallbackSummary?.title ??
      (subagentRole ? `${subagentRole} (${subagentType ?? 'subagent'})` : `Chat ${cascadeId.slice(0, 8)}`),
    workspace: fallbackSummary?.workspace,
    activeModel,
    activeModelLabel,
    ...(planExecute ? { planExecute: true } : {}),
    ...(plannerHintModel ? { plannerHintModel } : {}),
    ...(parentConversationId ? { parentConversationId } : {}),
    ...(subagentRole ? { subagentRole } : {}),
    ...(subagentType ? { subagentType } : {}),
    ...(inlineSubagents.length > 0 ? { subagents: inlineSubagents.reverse() } : {}),
    ...(referencedFiles.length > 0 ? { referencedFiles } : {}),
    status,
    updatedAt:
      asString(trajectory.lastModifiedTime) ??
      fallbackSummary?.updatedAt ??
      new Date().toISOString(),
    steps,
    ...(queuedMessages.length > 0 ? { queuedMessages } : {}),
    pendingApproval,
    rawStepCount: rawSteps.length,
  };
}
