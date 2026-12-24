import { escapeHtml, renderMarkdown } from './markdown.js';

const STORAGE_KEY = 'antigravity_remote_pwa_v1';

// SVG icon helpers (clean inline vectors, zero external dependencies)
const ICONS = {
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  refresh: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`,
  plus: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  send: `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>`,
  stop: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
  shield: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  bell: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
  bellOff: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  logout: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  chevron: `<svg class="trace-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  spark: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z"/></svg>`,
  usage: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>`,
  tune: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
  close: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
};

const state = {
  baseUrl: window.location.origin,
  token: '',
  connected: false,
  showDisconnectBanner: false,
  lastError: null,
  status: null,
  seq: 0,
  includeArchived: false,
  conversations: [],
  activeChatId: null,
  trajectory: null,
  models: [],
  defaultModel: null,
  selectedModel: null,
  permissions: null,
  usageSummary: null,
  orchestratorState: null,
  showOrchestratorPanel: false,
  pickingOrchestratorRole: null, // 'orchestrator' | 'executor' | null
  pushSupported: 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext,
  pushSubscribed: false,
  pushEndpoint: null,
  draftText: '',
  pendingMedia: [],
  pendingContext: [],
  sending: false,
  approving: false,
  approvalResponse: '',
  openGroups: new Set(),
  expandedSteps: new Set(),
  modal: null, // 'permissions' | 'models' | 'context' | 'push' | 'disconnect' | null
  contextTab: 'files',
  contextQuery: '',
  contextCatalog: null,
  contextLoading: false,
  snippetLabel: '',
  snippetContent: '',
  slashCommands: [],
  slashMenuOpen: false,
  slashHighlightIdx: 0,
  chatStack: [],
  fileViewer: null, // { loading, error, data, rawMode, path }
};

let ws = null;
let wsGen = 0;
let reconnectTimer = null;
let disconnectBannerTimer = null;
let swRegistration = null;
let contextSearchTimer = null;

const appEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');

function showToast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2800);
}

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (typeof saved.token === 'string') state.token = saved.token;
    if (typeof saved.baseUrl === 'string' && saved.baseUrl.trim()) {
      state.baseUrl = saved.baseUrl.replace(/\/+$/, '');
    }
    if (typeof saved.includeArchived === 'boolean') {
      state.includeArchived = saved.includeArchived;
    }
  } catch {
    // Ignore storage errors
  }

  // Check URL hash (#token=...) or query (?token=..., ?chat=...)
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const tokenFromHash = hashParams.get('token');
  const tokenFromQuery = url.searchParams.get('token');
  const chatFromQuery = url.searchParams.get('chat');

  if (tokenFromHash || tokenFromQuery) {
    state.token = (tokenFromHash || tokenFromQuery || '').trim();
    state.baseUrl = window.location.origin;
    saveConfig();
    url.hash = '';
    url.searchParams.delete('token');
    window.history.replaceState({}, '', url.pathname + url.search);
  }
  if (chatFromQuery) {
    state.activeChatId = chatFromQuery;
  }
}

function saveConfig() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        baseUrl: state.baseUrl,
        token: state.token,
        includeArchived: state.includeArchived,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

async function apiFetch(pathname, options = {}) {
  const headers = new Headers(options.headers || {});
  if (state.token) {
    headers.set('Authorization', `Bearer ${state.token}`);
  }
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${state.baseUrl}${pathname}`, {
    ...options,
    headers,
  });
  if (res.status === 401) {
    state.lastError = 'Invalid or expired bridge token.';
    disconnectBridge(false);
    throw new Error('Unauthorized (401)');
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error) msg = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}

function disconnectBridge(clearSaved = true) {
  wsGen += 1;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (disconnectBannerTimer) clearTimeout(disconnectBannerTimer);
  if (ws) {
    try {
      ws.close();
    } catch {
      // ignore
    }
    ws = null;
  }
  state.connected = false;
  state.showDisconnectBanner = false;
  if (clearSaved) {
    state.token = '';
    state.activeChatId = null;
    state.trajectory = null;
    state.conversations = [];
    state.modal = null;
    saveConfig();
  }
  render();
}

function scheduleReconnect() {
  if (!state.token) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    connectWebSocket();
  }, 2000);
}

function connectWebSocket() {
  if (!state.token) return;
  const gen = ++wsGen;
  if (ws) {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }

  const wsBase = state.baseUrl.replace(/^http/i, 'ws');
  const params = new URLSearchParams({
    token: state.token,
    sinceSeq: String(state.seq || 0),
    includeArchived: String(Boolean(state.includeArchived)),
  });

  const socket = new WebSocket(`${wsBase}/ws?${params.toString()}`);
  ws = socket;

  socket.onopen = () => {
    if (gen !== wsGen) return;
    state.connected = true;
    state.showDisconnectBanner = false;
    state.lastError = null;
    if (disconnectBannerTimer) {
      clearTimeout(disconnectBannerTimer);
      disconnectBannerTimer = null;
    }
    if (state.activeChatId) {
      socket.send(JSON.stringify({ type: 'watch', conversationId: state.activeChatId }));
    }
    render();
  };

  socket.onmessage = (ev) => {
    if (gen !== wsGen) return;
    try {
      const msg = JSON.parse(ev.data);
      handleBridgeEvent(msg);
    } catch {
      // ignore malformed messages
    }
  };

  socket.onclose = () => {
    if (gen !== wsGen) return;
    state.connected = false;
    if (!disconnectBannerTimer) {
      disconnectBannerTimer = setTimeout(() => {
        if (!state.connected && state.token) {
          state.showDisconnectBanner = true;
          render();
        }
      }, 4000);
    }
    scheduleReconnect();
  };

  socket.onerror = () => {
    // onclose will handle reconnect
  };
}

function handleBridgeEvent(ev) {
  if (typeof ev.seq === 'number' && ev.seq > state.seq) {
    state.seq = ev.seq;
  }

  switch (ev.type) {
    case 'hello':
      if (ev.status) state.status = ev.status;
      if (Array.isArray(ev.conversations)) state.conversations = ev.conversations;
      if (state.activeChatId) {
        void refreshActiveChat(false);
      }
      render();
      break;
    case 'status':
      if (ev.status) state.status = ev.status;
      render();
      break;
    case 'conversations_updated':
      if (Array.isArray(ev.conversations)) {
        state.conversations = ev.conversations;
        render();
      }
      break;
    case 'trajectory_updated':
      if (ev.conversationId && ev.conversationId === state.activeChatId && ev.trajectory) {
        const shouldScroll = isNearBottom();
        const prevServerModel = state.trajectory?.activeModel;
        const nextServerModel = ev.trajectory.activeModel;
        if (nextServerModel && nextServerModel !== prevServerModel) {
          state.selectedModel = null;
        }
        state.trajectory = ev.trajectory;
        render();
        if (shouldScroll) scrollChatToBottom();
      }
      break;
    case 'approval_required':
      if (ev.message) showToast(ev.message);
      if (ev.conversationId && ev.conversationId === state.activeChatId) {
        void refreshActiveChat(false);
      }
      break;
    case 'turn_completed':
      if (ev.message && ev.conversationId !== state.activeChatId) {
        showToast(ev.message);
      }
      break;
    default:
      break;
  }
}

async function bootstrapData() {
  if (!state.token) return;
  connectWebSocket();
  try {
    const [statusData, convData, permData, modelData, usageData, orchData, slashData] = await Promise.allSettled([
      apiFetch('/api/status'),
      apiFetch(`/api/conversations?includeArchived=${state.includeArchived ? 'true' : 'false'}`),
      apiFetch('/api/permissions'),
      apiFetch('/api/models'),
      apiFetch('/api/usage'),
      apiFetch('/api/orchestrator'),
      apiFetch('/api/slash-commands'),
    ]);

    if (statusData.status === 'fulfilled') state.status = statusData.value;
    if (convData.status === 'fulfilled' && Array.isArray(convData.value.conversations)) {
      state.conversations = convData.value.conversations;
      if (typeof convData.value.seq === 'number') state.seq = Math.max(state.seq, convData.value.seq);
    }
    if (permData.status === 'fulfilled') state.permissions = permData.value;
    if (modelData.status === 'fulfilled' && Array.isArray(modelData.value.models)) {
      state.models = modelData.value.models;
      state.defaultModel = modelData.value.defaultModel || null;
    }
    if (usageData.status === 'fulfilled') state.usageSummary = usageData.value;
    if (orchData.status === 'fulfilled') state.orchestratorState = orchData.value;
    if (slashData.status === 'fulfilled' && Array.isArray(slashData.value.commands)) {
      state.slashCommands = slashData.value.commands;
    }

    if (state.activeChatId) {
      await refreshActiveChat(true);
    }
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
  }
  render();
}

async function refreshConversations() {
  try {
    const [data, usage] = await Promise.allSettled([
      apiFetch(`/api/conversations?includeArchived=${state.includeArchived ? 'true' : 'false'}`),
      apiFetch('/api/usage'),
    ]);
    if (data.status === 'fulfilled' && Array.isArray(data.value.conversations)) {
      state.conversations = data.value.conversations;
    }
    if (usage.status === 'fulfilled') {
      state.usageSummary = usage.value;
    }
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Refresh failed');
  }
}

async function refreshUsageOnly() {
  try {
    state.usageSummary = await apiFetch('/api/usage');
    render();
    showToast('Usage refreshed');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to load usage');
  }
}

async function refreshSlashCommands(conversationId = state.activeChatId) {
  try {
    const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
    const data = await apiFetch(`/api/slash-commands${qs}`);
    if (Array.isArray(data.commands)) {
      state.slashCommands = data.commands;
      renderSlashMenuSlot();
    }
  } catch {
    // Optional helper
  }
}

async function openChat(id, stackMode = 'reset') {
  if (stackMode === 'push' && state.activeChatId && state.activeChatId !== id) {
    state.chatStack.push(state.activeChatId);
  } else if (stackMode === 'reset') {
    state.chatStack = [];
  }
  state.activeChatId = id;
  state.trajectory = null;
  state.selectedModel = null;
  state.slashMenuOpen = false;
  state.slashHighlightIdx = 0;
  state.openGroups.clear();
  state.expandedSteps.clear();
  state.approvalResponse = '';
  render();

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'watch', conversationId: id }));
  }
  void refreshSlashCommands(id);
  await refreshActiveChat(true);
}

async function openSubagent(subagentId) {
  if (!subagentId) return;
  await openChat(subagentId, 'push');
}

async function openFileViewer(filePath, startLine = null, endLine = null) {
  if (!filePath) return;
  state.modal = 'file_viewer';
  state.fileViewer = { loading: true, error: null, data: null, rawMode: false, path: filePath };
  renderModal();
  try {
    const params = new URLSearchParams({ path: filePath });
    if (state.activeChatId) params.set('conversationId', state.activeChatId);
    if (startLine && startLine >= 1) params.set('startLine', String(startLine));
    if (endLine && endLine >= 1) params.set('endLine', String(endLine));
    const data = await apiFetch(`/api/files/read?${params.toString()}`);
    state.fileViewer = { loading: false, error: null, data, rawMode: false, path: data.path || filePath };
  } catch (err) {
    state.fileViewer = {
      loading: false,
      error: err instanceof Error ? err.message : 'Failed to load file',
      data: null,
      rawMode: false,
      path: filePath,
    };
  }
  renderModal();
}

async function refreshActiveChat(scrollBottom = false) {
  if (!state.activeChatId) return;
  try {
    const data = await apiFetch(`/api/conversations/${encodeURIComponent(state.activeChatId)}`);
    if (data.trajectory) {
      state.trajectory = data.trajectory;
      if (data.trajectory.activeModel) {
        // Mirror desktop's active model unless user explicitly picked an override for this chat
      }
      render();
      if (scrollBottom) {
        requestAnimationFrame(() => scrollChatToBottom());
      }
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to load chat');
  }
}

async function createNewChat() {
  try {
    const res = await apiFetch('/api/conversations', { method: 'POST', body: '{}' });
    if (res.id) {
      await openChat(res.id);
    } else {
      await refreshConversations();
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not start chat');
  }
}

async function sendMessage() {
  if (!state.activeChatId || state.sending) return;
  const text = state.draftText.trim();
  if (!text && state.pendingMedia.length === 0 && state.pendingContext.length === 0) return;

  state.sending = true;
  render();

  try {
    const status = state.trajectory?.status;
    const isBusy = status === 'running' || status === 'waiting_for_approval';
    const payload = {
      text,
      model: modelForOutgoingMessage(),
      deliveryStrategy: isBusy ? 'when_idle' : undefined,
      orchestratorExecutorModel: state.orchestratorState?.settings?.orchestratorExecutorModel || undefined,
      media: state.pendingMedia.length > 0 ? state.pendingMedia : undefined,
      contextItems: state.pendingContext.length > 0 ? state.pendingContext : undefined,
    };
    const res = await apiFetch(
      `/api/conversations/${encodeURIComponent(state.activeChatId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    state.draftText = '';
    state.slashMenuOpen = false;
    state.slashHighlightIdx = 0;
    state.pendingMedia = [];
    state.pendingContext = [];
    if (res.trajectory) state.trajectory = res.trajectory;
    render();
    requestAnimationFrame(() => scrollChatToBottom());
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to send message');
  } finally {
    state.sending = false;
    render();
  }
}

async function deleteQueuedMessage(stepIndex) {
  if (!state.activeChatId || state.sending) return;
  try {
    const res = await apiFetch(
      `/api/conversations/${encodeURIComponent(state.activeChatId)}/queue/delete`,
      {
        method: 'POST',
        body: JSON.stringify({ stepIndex }),
      }
    );
    if (res.trajectory) state.trajectory = res.trajectory;
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to delete queued message');
  }
}

async function sendQueuedMessageNow(stepIndex, text) {
  if (!state.activeChatId || state.sending) return;
  state.sending = true;
  render();
  try {
    const res = await apiFetch(
      `/api/conversations/${encodeURIComponent(state.activeChatId)}/queue/send-now`,
      {
        method: 'POST',
        body: JSON.stringify({
          stepIndex,
          text,
          model: modelForOutgoingMessage(),
        }),
      }
    );
    if (res.trajectory) state.trajectory = res.trajectory;
    showToast('Sending now');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to send now');
  } finally {
    state.sending = false;
    render();
  }
}

async function updateOrchestratorConfig(orchestratorModel, orchestratorExecutorModel) {
  try {
    state.orchestratorState = await apiFetch('/api/orchestrator', {
      method: 'POST',
      body: JSON.stringify({
        orchestratorModel: orchestratorModel ?? '',
        orchestratorExecutorModel: orchestratorExecutorModel ?? '',
      }),
    });
    state.pickingOrchestratorRole = null;
    showToast('Orchestrator settings updated');
    renderModal();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to update orchestrator');
  }
}

async function respondApproval(approved) {
  const approval = state.trajectory?.pendingApproval;
  if (!state.activeChatId || !approval || state.approving) return;

  state.approving = true;
  render();
  try {
    const res = await apiFetch(
      `/api/conversations/${encodeURIComponent(state.activeChatId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({
          stepIndex: approval.stepIndex,
          approved,
          kind: approval.kind,
          responseText: state.approvalResponse.trim() || undefined,
        }),
      }
    );
    state.approvalResponse = '';
    if (res.trajectory) state.trajectory = res.trajectory;
    showToast(approved ? 'Approved' : 'Denied');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Approval failed');
  } finally {
    state.approving = false;
    render();
  }
}

async function cancelGeneration() {
  if (!state.activeChatId) return;
  try {
    const res = await apiFetch(
      `/api/conversations/${encodeURIComponent(state.activeChatId)}/cancel`,
      { method: 'POST', body: '{}' }
    );
    if (res.trajectory) state.trajectory = res.trajectory;
    showToast('Cancelled');
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Cancel failed');
  }
}

async function updatePermissionPreset(presetId) {
  try {
    const updated = await apiFetch('/api/permissions', {
      method: 'POST',
      body: JSON.stringify({ preset: presetId }),
    });
    state.permissions = updated;
    state.modal = null;
    showToast(`Permission mode: ${currentPresetLabel()}`);
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to update permissions');
  }
}

async function loadContextCatalog(query = '') {
  state.contextLoading = true;
  renderModal();
  try {
    const params = new URLSearchParams();
    if (state.activeChatId) params.set('conversationId', state.activeChatId);
    if (query.trim()) params.set('q', query.trim());
    state.contextCatalog = await apiFetch(`/api/context?${params.toString()}`);
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to load context');
  } finally {
    state.contextLoading = false;
    renderModal();
  }
}

// Service Worker & Web Push helpers
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

async function initServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'open_chat' && event.data.conversationId) {
        void openChat(event.data.conversationId);
      }
    });

    if (state.pushSupported && swRegistration.pushManager) {
      const existing = await swRegistration.pushManager.getSubscription();
      state.pushSubscribed = Boolean(existing);
      state.pushEndpoint = existing?.endpoint ?? null;
      render();
    }
  } catch {
    // SW registration optional over plain HTTP
  }
}

async function enableWebPush() {
  if (!state.pushSupported || !swRegistration?.pushManager) {
    showToast('Web Push requires HTTPS + Add to Home Screen on iOS.');
    return;
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('Notification permission denied.');
      return;
    }
    const { publicKey } = await apiFetch('/api/push/vapid-key');
    const sub = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    const json = sub.toJSON();
    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: json.endpoint,
        expirationTime: json.expirationTime ?? null,
        keys: json.keys,
        userAgent: navigator.userAgent,
      }),
    });
    state.pushSubscribed = true;
    state.pushEndpoint = json.endpoint;
    showToast('Push notifications enabled!');
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not enable push');
  }
}

async function disableWebPush() {
  try {
    const sub = await swRegistration?.pushManager?.getSubscription();
    const endpoint = sub?.endpoint || state.pushEndpoint;
    if (sub) await sub.unsubscribe();
    if (endpoint) {
      await apiFetch('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
      });
    }
    state.pushSubscribed = false;
    state.pushEndpoint = null;
    showToast('Push notifications disabled.');
    render();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to disable push');
  }
}

async function sendTestPush() {
  try {
    const res = await apiFetch('/api/push/test', { method: 'POST', body: '{}' });
    showToast(`Test push sent (${res.sent} delivered)`);
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Test push failed');
  }
}

// Helpers for UI formatting
function formatRelativeTime(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

function shortWorkspace(uri) {
  if (!uri) return '';
  const cleaned = uri.replace(/^file:\/\/\/?/i, '').replace(/\\/g, '/');
  const parts = cleaned.split('/').filter(Boolean);
  return parts[parts.length - 1] || cleaned;
}

function currentPresetLabel() {
  if (!state.permissions) return 'Permissions';
  const found = state.permissions.presets?.find((p) => p.id === state.permissions.globalPreset);
  return found?.label || 'Default';
}

function quotaTintClass(fraction) {
  if (fraction <= 0.15) return 'low';
  if (fraction <= 0.4) return 'warn';
  return 'ok';
}

function formatResetCountdown(resetTime) {
  if (!resetTime) return '';
  const ts = Date.parse(resetTime);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.floor((ts - Date.now()) / 60000);
  if (diffMin <= 0) return 'Resetting soon';
  const days = Math.floor(diffMin / (60 * 24));
  const hours = Math.floor((diffMin % (60 * 24)) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `Resets in ${days}d ${hours}h`;
  if (hours > 0) return `Resets in ${hours}h ${mins}m`;
  return `Resets in ${mins}m`;
}

function compactGroupName(name) {
  if (/gemini/i.test(name)) return 'Gemini';
  if (/claude/i.test(name)) return 'Claude/GPT';
  return String(name || '').split(' ')[0] || 'Quota';
}

function renderUsageStripHtml() {
  const u = state.usageSummary;
  if (!u || ((!u.groups || u.groups.length === 0) && (!u.models || u.models.length === 0))) {
    return '';
  }

  const lines = (u.groups || []).slice(0, 2).map((g, idx) => {
    const bucketHtml = (g.buckets || [])
      .map((b) => {
        const pct = Math.round((b.remainingFraction ?? 0) * 100);
        const win = b.window === '5h' ? '5h' : b.window === 'weekly' ? '7d' : b.window;
        return `<span class="usage-pct ${quotaTintClass(b.remainingFraction)}">${escapeHtml(win)} ${pct}%</span>`;
      })
      .join('');
    const planBadge =
      idx === 0 && u.planName ? `<span class="badge usage-plan">${escapeHtml(u.planName)}</span>` : '';
    return `<div class="usage-line">${planBadge}<span class="usage-group-label">${escapeHtml(compactGroupName(g.displayName))}</span>${bucketHtml}</div>`;
  });

  return `
    <div style="padding: 10px 12px 0;">
      <button type="button" class="usage-strip" data-open-modal="usage" title="View Models & Usage">
        <span class="usage-icon">${ICONS.usage}</span>
        <div class="usage-lines">${lines.join('')}</div>
        ${ICONS.chevron}
      </button>
    </div>
  `;
}

function resolveCatalogModel(modelId, modelLabel) {
  if (!Array.isArray(state.models) || state.models.length === 0) return null;
  if (modelId) {
    const byId = state.models.find((m) => m.id === modelId);
    if (byId) return byId;
  }
  if (modelLabel) {
    const target = String(modelLabel).trim().toLowerCase();
    const byLabel = state.models.find((m) => String(m.label || '').trim().toLowerCase() === target);
    if (byLabel) return byLabel;
  }
  return null;
}

function effectiveModelId() {
  if (state.selectedModel) {
    return resolveCatalogModel(state.selectedModel, null)?.id || state.selectedModel;
  }
  if (state.trajectory?.activeModel || state.trajectory?.activeModelLabel) {
    return (
      resolveCatalogModel(state.trajectory.activeModel, state.trajectory.activeModelLabel)?.id ||
      state.trajectory.activeModel ||
      state.defaultModel ||
      null
    );
  }
  return state.defaultModel || null;
}

function findActiveSlashToken(text, cursor) {
  const safeCursor = Math.max(0, Math.min(text.length, cursor ?? text.length));
  let start = safeCursor;
  while (start > 0 && !/\s/.test(text[start - 1])) {
    start--;
  }
  if (start >= safeCursor || text[start] !== '/') return null;
  const query = text.slice(start + 1, safeCursor);
  if (!/^[A-Za-z0-9_-]*$/.test(query)) return null;
  return { start, end: safeCursor, query };
}

function getFilteredSlashCommands(query) {
  const list = Array.isArray(state.slashCommands) ? state.slashCommands : [];
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return list;
  const prefix = list.filter((c) => c.name.toLowerCase().startsWith(needle));
  const other = list.filter(
    (c) =>
      !c.name.toLowerCase().startsWith(needle) &&
      (c.name.toLowerCase().includes(needle) ||
        (c.description || '').toLowerCase().includes(needle))
  );
  return [...prefix, ...other];
}

function getVisibleSlashMenuState() {
  const input = document.getElementById('composer-input');
  const text = input ? input.value : state.draftText;
  const cursor = input ? input.selectionEnd ?? text.length : text.length;
  const token = findActiveSlashToken(text, cursor);
  if (!token && !state.slashMenuOpen) {
    return { token: null, items: [] };
  }
  const items = getFilteredSlashCommands(token ? token.query : '');
  return { token, items };
}

function renderSlashMenuSlot() {
  const slot = document.getElementById('slash-menu-slot');
  if (!slot) return;
  const { items } = getVisibleSlashMenuState();
  const slashBtn = document.getElementById('btn-slash');
  if (slashBtn) {
    slashBtn.classList.toggle('active', Boolean(state.slashMenuOpen || items.length > 0 && findActiveSlashToken((document.getElementById('composer-input')?.value || state.draftText), document.getElementById('composer-input')?.selectionEnd ?? state.draftText.length)));
  }
  if (items.length === 0) {
    slot.innerHTML = '';
    return;
  }
  if (state.slashHighlightIdx >= items.length) {
    state.slashHighlightIdx = 0;
  }
  slot.innerHTML = `
    <div class="slash-menu" role="listbox">
      <div class="slash-menu-header">
        <span>Slash Commands (${items.length})</span>
        <button type="button" class="slash-close-btn" id="btn-slash-close" aria-label="Close">&times;</button>
      </div>
      ${items
        .map((c, idx) => {
          const badge = c.category === 'system' ? 'System' : c.category === 'skill' ? 'Skill' : 'Workflow';
          return `
            <button type="button" class="slash-item ${idx === state.slashHighlightIdx ? 'active' : ''}" data-slash-cmd="${escapeHtml(c.name)}">
              <span class="slash-name">/${escapeHtml(c.name)}</span>
              <span class="slash-badge">${badge}</span>
              <span class="slash-desc">${escapeHtml(c.description || '')}</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;

  document.getElementById('btn-slash-close')?.addEventListener('mousedown', (e) => {
    e.preventDefault();
    state.slashMenuOpen = false;
    slot.innerHTML = '';
  });

  slot.querySelectorAll('[data-slash-cmd]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const name = btn.getAttribute('data-slash-cmd');
      if (name) applySlashCommand(name);
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const name = btn.getAttribute('data-slash-cmd');
      if (name) applySlashCommand(name);
    });
  });
}

function applySlashCommand(cmdName) {
  const input = document.getElementById('composer-input');
  const text = input ? input.value : state.draftText;
  const cursor = input ? input.selectionEnd ?? text.length : text.length;
  const token = findActiveSlashToken(text, cursor);
  const insertion = `/${cmdName} `;
  let nextText = text;
  let nextCursor = cursor;

  if (token) {
    nextText = text.slice(0, token.start) + insertion + text.slice(token.end);
    nextCursor = token.start + insertion.length;
  } else {
    const needsSpace = cursor > 0 && !/\s/.test(text[cursor - 1]);
    const full = needsSpace ? ` ${insertion}` : insertion;
    nextText = text.slice(0, cursor) + full + text.slice(cursor);
    nextCursor = cursor + full.length;
  }

  state.draftText = nextText;
  state.slashMenuOpen = false;
  state.slashHighlightIdx = 0;

  if (input) {
    input.value = nextText;
    input.focus();
    input.setSelectionRange(nextCursor, nextCursor);
    input.style.height = 'auto';
    input.style.height = `${Math.min(130, input.scrollHeight)}px`;
  }
  const sendBtn = document.getElementById('btn-send');
  if (sendBtn) {
    sendBtn.disabled =
      state.sending ||
      (!nextText.trim() && state.pendingMedia.length === 0 && state.pendingContext.length === 0);
  }
  const slot = document.getElementById('slash-menu-slot');
  if (slot) slot.innerHTML = '';
  document.getElementById('btn-slash')?.classList.remove('active');
}

function modelForOutgoingMessage() {
  if (state.selectedModel) {
    return resolveCatalogModel(state.selectedModel, null)?.id || state.selectedModel;
  }
  const isNewChat = !state.trajectory || !Array.isArray(state.trajectory.steps) || state.trajectory.steps.length === 0;
  return isNewChat ? state.defaultModel || undefined : undefined;
}

function currentModelLabel() {
  const activeId = effectiveModelId();
  const resolved = resolveCatalogModel(activeId, state.trajectory?.activeModelLabel);
  if (resolved) return resolved.label;
  if (state.trajectory?.activeModelLabel) return state.trajectory.activeModelLabel;
  return 'Default model';
}

function groupSteps(steps) {
  const items = [];
  let traceBuf = [];

  const flushTraces = () => {
    if (traceBuf.length === 0) return;
    items.push({ type: 'trace_group', steps: traceBuf, id: `g-${traceBuf[0].index}` });
    traceBuf = [];
  };

  for (const step of steps || []) {
    if (step.kind === 'user' || step.kind === 'assistant' || step.kind === 'subagent') {
      flushTraces();
      items.push({ type: step.kind, step });
    } else {
      traceBuf.push(step);
    }
  }
  flushTraces();
  return items;
}

function summarizeTraceGroup(steps) {
  let commands = 0;
  let edits = 0;
  let reads = 0;
  let thoughts = 0;

  for (const s of steps) {
    if (s.kind === 'command') commands += 1;
    else if (s.kind === 'file_diff') edits += 1;
    else if (s.kind === 'thinking') thoughts += 1;
    else reads += 1;
  }

  const parts = [];
  if (commands > 0) parts.push(`Executed ${commands} ${commands === 1 ? 'command' : 'commands'}`);
  if (edits > 0) parts.push(`Edited ${edits} ${edits === 1 ? 'file' : 'files'}`);
  if (reads > 0) parts.push(`Used ${reads} ${reads === 1 ? 'tool' : 'tools'}`);
  if (thoughts > 0 && parts.length === 0) {
    parts.push(thoughts === 1 ? 'Thought' : `Thought (${thoughts} steps)`);
  }
  return parts.length > 0 ? parts.join(' • ') : `Worked (${steps.length} steps)`;
}

function renderDiffHtml(diff) {
  return String(diff)
    .split('\n')
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.startsWith('+') && !line.startsWith('+++')) {
        return `<span class="diff-line-add">${esc}</span>`;
      }
      if (line.startsWith('-') && !line.startsWith('---')) {
        return `<span class="diff-line-del">${esc}</span>`;
      }
      if (line.startsWith('@@')) {
        return `<span class="diff-line-hunk">${esc}</span>`;
      }
      return `${esc}\n`;
    })
    .join('');
}

function isNearBottom() {
  const scroller = document.getElementById('chat-scroll');
  if (!scroller) return true;
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
}

function scrollChatToBottom() {
  const scroller = document.getElementById('chat-scroll');
  if (scroller) {
    scroller.scrollTop = scroller.scrollHeight;
  }
}

function renderPairingView() {
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return `
    <div class="scroll-body">
      <div class="pairing-wrap">
        <div class="pairing-brand">
          <img src="/icon-192.png" alt="Antigravity Remote" />
          <h1>Antigravity Remote</h1>
          <p>Connect to your local desktop Antigravity bridge over Tailscale or LAN.</p>
        </div>

        ${state.lastError ? `<div class="banner error" style="border-radius:10px;">${escapeHtml(state.lastError)}</div>` : ''}

        <form id="pairing-form" class="card">
          <div class="field">
            <label for="pair-url">Bridge URL</label>
            <input id="pair-url" class="input" type="url" value="${escapeHtml(state.baseUrl)}" placeholder="https://your-pc.tailnet.ts.net" required />
          </div>
          <div class="field">
            <label for="pair-token">Auth Token</label>
            <input id="pair-token" class="input" type="password" value="${escapeHtml(state.token)}" placeholder="Paste token from bridge terminal" autocomplete="off" required />
          </div>
          <button type="submit" class="primary-btn">Connect</button>
        </form>

        <div class="card" style="font-size:12.5px; color:var(--text-muted);">
          <strong style="color:var(--text);">Quick Tip${isIos ? ' (iPhone / iPad)' : ''}:</strong>
          <p style="margin:6px 0 0;">
            Open the <code>Web / iOS PWA</code> link printed by your bridge daemon to pair automatically.
            ${isIos ? 'For full-screen mode and lock-screen push alerts, serve over HTTPS with <code>tailscale serve --bg 4780</code> and tap <strong>Share → Add to Home Screen</strong>.' : ''}
          </p>
        </div>
      </div>
    </div>
  `;
}

function renderConversationListView() {
  const hostName = state.status?.hostName || 'Desktop Bridge';
  const lsConnected = Boolean(state.status?.connected);
  const dotClass = !state.connected ? 'disconnected' : lsConnected ? 'connected' : 'waiting_for_approval';

  const cardsHtml =
    state.conversations.length === 0
      ? `<div class="empty-state">${lsConnected ? 'No conversations yet. Tap + to start one.' : 'Waiting for Antigravity Desktop Language Server…'}</div>`
      : state.conversations
          .map((c) => {
            const wsName = shortWorkspace(c.workspace);
            return `
              <button type="button" class="conv-card ${c.hasPendingApproval ? 'has-approval' : ''}" data-open-chat="${escapeHtml(c.id)}">
                <div class="conv-card-header">
                  <span class="status-dot ${escapeHtml(c.status)}"></span>
                  <span class="conv-card-title">${escapeHtml(c.title || 'Untitled Chat')}</span>
                  <span class="conv-card-time">${escapeHtml(formatRelativeTime(c.updatedAt))}</span>
                </div>
                <div class="conv-card-meta">
                  ${c.hasPendingApproval ? `<span class="badge approval">Approval Needed</span>` : ''}
                  ${c.status === 'running' ? `<span class="badge running">Running</span>` : ''}
                  ${wsName ? `<span class="badge">${escapeHtml(wsName)}</span>` : ''}
                  <span>${c.stepCount} steps</span>
                  ${c.archived ? `<span class="badge">Archived</span>` : ''}
                </div>
              </button>
            `;
          })
          .join('');

  return `
    <header class="topbar">
      <div class="topbar-title-wrap">
        <span class="status-dot ${dotClass}"></span>
        <div style="min-width:0;">
          <div class="topbar-title">Antigravity Remote</div>
          <div class="topbar-subtitle">${escapeHtml(hostName)}${lsConnected ? '' : ' • Waiting for LS'}</div>
        </div>
      </div>
      <button type="button" class="pill-btn" data-open-modal="permissions" title="Permission mode">
        ${ICONS.shield}<span>${escapeHtml(currentPresetLabel())}</span>
      </button>
      <button type="button" class="icon-btn ${state.pushSubscribed ? 'active' : ''}" data-open-modal="push" title="Push notifications">
        ${state.pushSubscribed ? ICONS.bell : ICONS.bellOff}
      </button>
      <button type="button" class="icon-btn" id="btn-refresh-list" title="Refresh">${ICONS.refresh}</button>
      <button type="button" class="icon-btn danger" data-open-modal="disconnect" title="Disconnect">${ICONS.logout}</button>
    </header>

    ${
      state.showDisconnectBanner
        ? `<div class="banner warn"><span>Bridge reconnecting…</span><button type="button" class="secondary-btn" id="btn-retry-ws" style="height:26px;font-size:12px;">Retry</button></div>`
        : ''
    }

    <div class="scroll-body">
      ${renderUsageStripHtml()}
      <div class="list-toolbar">
        <span style="font-size:12.5px; color:var(--text-muted); font-weight:500;">
          Conversations (${state.conversations.length})
        </span>
        <button type="button" class="pill-btn ${state.includeArchived ? 'active' : ''}" id="btn-toggle-archived">
          ${state.includeArchived ? 'Showing Archived' : 'Hide Archived'}
        </button>
      </div>
      <div class="conv-list">${cardsHtml}</div>
    </div>

    <button type="button" class="fab" id="btn-new-chat" title="New conversation">${ICONS.plus}</button>
  `;
}

function renderTraceItem(step) {
  const stepKey = String(step.index);
  const expanded = state.expandedSteps.has(stepKey);
  const title = step.title || step.filePath || step.commandLine || step.kind;

  const statsHtml =
    step.diffAdditions || step.diffDeletions
      ? `<span class="diff-stats">
           ${step.diffAdditions ? `<span class="diff-add">+${step.diffAdditions}</span>` : ''}
           ${step.diffDeletions ? `<span class="diff-del">-${step.diffDeletions}</span>` : ''}
         </span>`
      : '';

  let detailHtml = '';
  if (step.thinking) {
    detailHtml += `<div class="md" style="color:var(--text-muted);font-size:13px;">${renderMarkdown(step.thinking)}</div>`;
  }
  if (step.commandLine) {
    detailHtml += `<div class="cmd-box">$ ${escapeHtml(step.commandLine)}</div>`;
  }
  if (step.commandOutput) {
    detailHtml += `<div class="cmd-box" style="color:var(--text-muted);">${escapeHtml(step.commandOutput.slice(0, 6000))}</div>`;
  }
  if (step.diff) {
    detailHtml += `<div class="diff-box">${renderDiffHtml(step.diff.slice(0, 12000))}</div>`;
  }
  if (!step.thinking && !step.commandLine && !step.diff && step.content) {
    detailHtml += `<div class="md" style="color:var(--text-muted);font-size:13px;">${renderMarkdown(step.content.slice(0, 6000))}</div>`;
  }
  if (step.filePath) {
    const lineFrag = step.startLine
      ? `#L${step.startLine}${step.endLine && step.endLine !== step.startLine ? `-L${step.endLine}` : ''}`
      : '';
    detailHtml += `<div style="margin-top:6px;"><button type="button" class="secondary-btn" style="height:26px;font-size:11.5px;padding:0 9px;" data-open-file="${escapeHtml(step.filePath + lineFrag)}">View file</button></div>`;
  }

  return `
    <div class="trace-item ${expanded ? 'expanded' : ''}">
      <div class="trace-item-head" data-toggle-step="${stepKey}">
        <span class="trace-item-title">${escapeHtml(title)}</span>
        ${statsHtml}
      </div>
      ${detailHtml ? `<div class="trace-item-detail">${detailHtml}</div>` : ''}
    </div>
  `;
}

function renderChatView() {
  const traj = state.trajectory;
  const summary = state.conversations.find((c) => c.id === state.activeChatId);
  const title = traj?.title || summary?.title || 'Conversation';
  const status = traj?.status || summary?.status || 'idle';
  const grouped = groupSteps(traj?.steps || []);
  const pending = traj?.pendingApproval;

  const messagesHtml = !traj
    ? `<div class="empty-state">Loading trajectory…</div>`
    : grouped.length === 0
      ? `<div class="empty-state">Start the conversation below.</div>`
      : grouped
          .map((item) => {
            if (item.type === 'user') {
              const s = item.step;
              const atts = Array.isArray(s.attachments) && s.attachments.length > 0
                ? `<div class="msg-attachments">${s.attachments.map((a) => `<span class="badge">${escapeHtml(a)}</span>`).join('')}</div>`
                : '';
              return `
                <div class="msg-user-row">
                  <div class="msg-user-bubble">
                    <div class="md">${renderMarkdown(s.content || '')}</div>
                    ${atts}
                  </div>
                </div>
              `;
            }
            if (item.type === 'assistant') {
              return `<div class="msg-assistant md">${renderMarkdown(item.step.content || '')}</div>`;
            }
            if (item.type === 'subagent') {
              const s = item.step;
              const subStatus = s.subagentStatus || 'idle';
              const subLabel = subStatus === 'running' ? 'Running' : subStatus === 'waiting_for_approval' ? 'Approval' : 'Completed';
              return `
                <button type="button" class="subagent-card ${subStatus === 'running' ? 'running' : ''}" data-open-subagent="${escapeHtml(s.subagentId || '')}" ${s.subagentId ? '' : 'disabled'}>
                  <div class="subagent-card-head">
                    <span class="status-dot ${escapeHtml(subStatus)}"></span>
                    <span class="subagent-role">${escapeHtml(s.subagentRole || s.title || 'Subagent')}</span>
                    <span class="badge">${escapeHtml(s.subagentType || 'subagent')}</span>
                  </div>
                  ${s.content ? `<div class="subagent-prompt">${escapeHtml(s.content.slice(0, 180))}</div>` : ''}
                  <div class="subagent-card-foot">
                    <span>${escapeHtml(subLabel)}${s.subagentStepCount ? ` • ${s.subagentStepCount} steps` : ''}</span>
                    ${s.subagentId ? `<span class="subagent-follow">Follow →</span>` : ''}
                  </div>
                </button>
              `;
            }
            const isOpen = state.openGroups.has(item.id);
            return `
              <div class="trace-group ${isOpen ? 'open' : ''}">
                <button type="button" class="trace-summary" data-toggle-group="${escapeHtml(item.id)}">
                  ${ICONS.chevron}
                  <span>${escapeHtml(summarizeTraceGroup(item.steps))}</span>
                </button>
                <div class="trace-body">
                  ${item.steps.map((s) => renderTraceItem(s)).join('')}
                </div>
              </div>
            `;
          })
          .join('');

  const approvalHtml = pending
    ? `
      <div class="approval-bar">
        <div class="approval-title">${escapeHtml(pending.title || 'Approval Required')}</div>
        ${pending.commandLine ? `<div class="approval-cmd">${escapeHtml(pending.commandLine)}</div>` : ''}
        ${pending.filePath ? `<div class="approval-cmd">${escapeHtml(pending.filePath)}</div>` : ''}
        ${pending.description ? `<div class="approval-desc">${escapeHtml(pending.description)}</div>` : ''}
        ${
          pending.kind === 'question'
            ? `<input id="approval-response-input" class="input" type="text" value="${escapeHtml(state.approvalResponse)}" placeholder="Optional response…" />`
            : ''
        }
        <div class="approval-actions">
          <button type="button" class="btn-deny" id="btn-deny" ${state.approving ? 'disabled' : ''}>Deny</button>
          <button type="button" class="btn-approve" id="btn-approve" ${state.approving ? 'disabled' : ''}>${state.approving ? 'Sending…' : 'Approve'}</button>
        </div>
      </div>
    `
    : '';

  const queuedList = traj?.queuedMessages || [];
  const queuedHtml = queuedList
    .map(
      (q) => `
      <div class="queue-bar">
        <div class="queue-head">Queued • Sends after current work finishes</div>
        ${q.text ? `<div class="queue-preview">${escapeHtml(q.text)}</div>` : ''}
        ${
          q.attachments?.length
            ? `<div class="queue-att">Attachments: ${escapeHtml(q.attachments.join(', '))}</div>`
            : ''
        }
        <div class="queue-actions">
          <button type="button" class="secondary-btn" data-queue-edit="${q.stepIndex}">Edit</button>
          <button type="button" class="secondary-btn" data-queue-delete="${q.stepIndex}" style="color:var(--red);">Delete</button>
          <button type="button" class="primary-btn" data-queue-send-now="${q.stepIndex}" style="height:32px; flex:1;">Send Now</button>
        </div>
      </div>
    `
    )
    .join('');

  const isBusy = status === 'running' || status === 'waiting_for_approval';

  const attChips = [
    ...state.pendingMedia.map(
      (m, idx) => `
        <span class="att-chip">
          <span>${escapeHtml(m.displayName || m.mimeType)}</span>
          <button type="button" data-rm-media="${idx}" aria-label="Remove">&times;</button>
        </span>
      `
    ),
    ...state.pendingContext.map(
      (c, idx) => `
        <span class="att-chip">
          <span>${escapeHtml(c.label || c.uri || c.type)}</span>
          <button type="button" data-rm-ctx="${idx}" aria-label="Remove">&times;</button>
        </span>
      `
    ),
  ].join('');

  const canSend =
    !state.sending &&
    (state.draftText.trim().length > 0 ||
      state.pendingMedia.length > 0 ||
      state.pendingContext.length > 0);

  const subagents = Array.isArray(traj?.subagents) ? traj.subagents : [];
  const referencedFiles = Array.isArray(traj?.referencedFiles) ? traj.referencedFiles : [];
  const runningSubCount = subagents.filter((s) => s.status === 'running' || s.status === 'waiting_for_approval').length;
  const parentId = state.chatStack.length > 0 ? state.chatStack[state.chatStack.length - 1] : traj?.parentConversationId;
  const parentTitle = parentId
    ? state.conversations.find((c) => c.id === parentId)?.title || 'Parent Chat'
    : null;

  return `
    <header class="topbar">
      <button type="button" class="icon-btn" id="btn-back" title="Back">${ICONS.back}</button>
      <div class="topbar-title-wrap">
        <span class="status-dot ${escapeHtml(status)}"></span>
        <div class="topbar-title">${escapeHtml(title)}</div>
      </div>
      ${
        subagents.length > 0
          ? `<button type="button" class="pill-btn ${runningSubCount > 0 ? 'accent' : ''}" data-open-modal="subagents" title="Subagents">${runningSubCount > 0 ? `<span class="status-dot running"></span>` : ICONS.spark}<span>${subagents.length}</span></button>`
          : ''
      }
      ${
        referencedFiles.length > 0
          ? `<button type="button" class="pill-btn" data-open-modal="files" title="Referenced files"><span>Files (${referencedFiles.length})</span></button>`
          : ''
      }
      <button type="button" class="pill-btn" data-open-modal="permissions" title="Permission mode">
        ${ICONS.shield}<span>${escapeHtml(currentPresetLabel())}</span>
      </button>
      ${
        status === 'running'
          ? `<button type="button" class="icon-btn danger" id="btn-cancel" title="Cancel generation">${ICONS.stop}</button>`
          : ''
      }
      <button type="button" class="icon-btn" id="btn-refresh-chat" title="Refresh">${ICONS.refresh}</button>
    </header>

    ${
      parentTitle
        ? `<div class="subagent-banner">
             <span class="subagent-banner-title">Subagent${traj?.subagentRole ? ` • ${escapeHtml(traj.subagentRole)}` : ''}${traj?.subagentType ? ` (${escapeHtml(traj.subagentType)})` : ''}</span>
             <button type="button" class="secondary-btn" id="btn-back-parent" style="height:24px;font-size:11.5px;padding:0 8px;">← ${escapeHtml(parentTitle)}</button>
           </div>`
        : ''
    }

    ${
      state.showDisconnectBanner
        ? `<div class="banner warn"><span>Bridge reconnecting…</span><button type="button" class="secondary-btn" id="btn-retry-ws" style="height:26px;font-size:12px;">Retry</button></div>`
        : ''
    }

    <div class="scroll-body" id="chat-scroll">
      <div class="messages-list">${messagesHtml}</div>
    </div>

    ${approvalHtml}
    ${queuedHtml}

    <div class="composer-outer">
      <div id="slash-menu-slot"></div>
      ${attChips ? `<div class="attachment-strip">${attChips}</div>` : ''}
      <div class="composer-box">
        <textarea
          id="composer-input"
          class="composer-input"
          rows="1"
          placeholder="${isBusy ? 'Queue follow-up message…' : 'Ask Antigravity… (type / for commands)'}"
        >${escapeHtml(state.draftText)}</textarea>
        <div class="composer-toolbar">
          <button type="button" class="composer-plus" data-open-modal="context" title="Add context or file">${ICONS.plus}</button>
          <button type="button" class="composer-plus slash-trigger ${state.slashMenuOpen ? 'active' : ''}" id="btn-slash" title="Slash commands">/</button>
          <button type="button" class="model-pill" data-open-modal="models" title="Select model">
            ${ICONS.spark}<span class="model-pill-label">${escapeHtml(currentModelLabel())}</span>
          </button>
          <button type="button" class="send-btn" id="btn-send" ${canSend ? '' : 'disabled'} title="Send">${ICONS.send}</button>
        </div>
      </div>
    </div>
    <input type="file" id="hidden-file-input" style="display:none" multiple />
  `;
}

function renderModal() {
  if (!state.modal) {
    modalRoot.innerHTML = '';
    return;
  }

  if (state.modal === 'disconnect') {
    modalRoot.innerHTML = `
      <div class="modal-backdrop center" data-close-modal="1">
        <div class="dialog" onclick="event.stopPropagation()">
          <div class="sheet-title">Disconnect from Bridge?</div>
          <div style="font-size:13.5px; color:var(--text-muted);">
            This removes the saved auth token from this browser. You can reconnect anytime using the bridge link or token.
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
            <button type="button" class="secondary-btn" data-close-modal="1">Cancel</button>
            <button type="button" class="secondary-btn" id="btn-confirm-disconnect" style="color:var(--red); border-color:rgba(248,113,113,0.45);">Disconnect</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('btn-confirm-disconnect')?.addEventListener('click', () => {
      disconnectBridge(true);
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'permissions') {
    const presets = state.permissions?.presets || [];
    const active = state.permissions?.globalPreset;
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-header">
            <span class="sheet-title">Permission Mode</span>
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div class="sheet-body">
            ${presets
              .map(
                (p) => `
                  <button type="button" class="sheet-row ${p.id === active ? 'selected' : ''}" data-select-preset="${escapeHtml(p.id)}">
                    <div class="sheet-row-main">
                      <div class="sheet-row-title">${escapeHtml(p.label)}</div>
                      <div class="sheet-row-sub">${escapeHtml(p.description)}</div>
                    </div>
                  </button>
                `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
    modalRoot.querySelectorAll('[data-select-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void updatePermissionPreset(btn.getAttribute('data-select-preset'));
      });
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'models') {
    const orchSettings = state.orchestratorState?.settings || {};
    const nonOrch = state.models.filter((m) => !/orchestrator/i.test(m.label));
    const orchModels = state.models.filter((m) => /orchestrator/i.test(m.label));
    const picking = state.pickingOrchestratorRole;

    const findModelLabel = (id) =>
      state.models.find((m) => m.id === id)?.label || 'Auto / Preset Default';

    const renderModelRow = (m) => {
      const quota =
        typeof m.remainingFraction === 'number'
          ? `${Math.round(m.remainingFraction * 100)}% quota`
          : '';
      const sub = [m.tagTitle, quota].filter(Boolean).join(' • ');
      const selectedId = effectiveModelId();
      return `
        <button type="button" class="sheet-row ${m.id === selectedId ? 'selected' : ''}" data-select-model="${escapeHtml(m.id)}">
          <div class="sheet-row-main">
            <div class="sheet-row-title">${escapeHtml(m.label)}</div>
            ${sub ? `<div class="sheet-row-sub">${escapeHtml(sub)}</div>` : ''}
          </div>
        </button>
      `;
    };

    let bodyHtml = '';
    if (picking) {
      const activeId =
        picking === 'orchestrator'
          ? orchSettings.orchestratorModel || ''
          : orchSettings.orchestratorExecutorModel || '';
      bodyHtml = `
        <button type="button" class="sheet-row ${!activeId ? 'selected' : ''}" data-pick-orch-value="">
          <div class="sheet-row-main"><div class="sheet-row-title">Auto / Preset Default</div></div>
        </button>
        ${nonOrch
          .map(
            (m) => `
              <button type="button" class="sheet-row ${m.id === activeId ? 'selected' : ''}" data-pick-orch-value="${escapeHtml(m.id)}">
                <div class="sheet-row-main"><div class="sheet-row-title">${escapeHtml(m.label)}</div></div>
              </button>
            `
          )
          .join('')}
      `;
    } else {
      const orchPanel = state.showOrchestratorPanel
        ? `
          <div class="card" style="padding:12px; margin-bottom:8px;">
            <div style="font-weight:600; font-size:13.5px;">Orchestrator Options</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:2px; margin-bottom:8px;">
              Configure planner & offloaded executor models for Orchestrator runs.
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
              <button type="button" class="sheet-row" data-pick-orch-role="orchestrator">
                <div class="sheet-row-main">
                  <div class="sheet-row-sub" style="margin-top:0;">Orchestrator Model</div>
                  <div class="sheet-row-title">${escapeHtml(findModelLabel(orchSettings.orchestratorModel))}</div>
                </div>
                ${ICONS.chevron}
              </button>
              <button type="button" class="sheet-row" data-pick-orch-role="executor">
                <div class="sheet-row-main">
                  <div class="sheet-row-sub" style="margin-top:0;">Executor Model (Offload)</div>
                  <div class="sheet-row-title">${escapeHtml(findModelLabel(orchSettings.orchestratorExecutorModel))}</div>
                </div>
                ${ICONS.chevron}
              </button>
            </div>
          </div>
        `
        : '';

      bodyHtml =
        state.models.length === 0
          ? `<div class="empty-state">No models loaded yet.</div>`
          : `
            ${orchPanel}
            ${
              orchModels.length > 0
                ? `<div style="font-size:11.5px; font-weight:600; color:var(--accent); margin:2px 2px 0;">Orchestrator</div>
                   ${orchModels.map(renderModelRow).join('')}
                   <div style="font-size:11.5px; font-weight:600; color:var(--text-muted); margin:8px 2px 0;">All Models</div>`
                : ''
            }
            ${nonOrch.map(renderModelRow).join('')}
          `;
    }

    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-header">
            <span class="sheet-title">${
              picking === 'orchestrator'
                ? 'Select Orchestrator Model'
                : picking === 'executor'
                  ? 'Select Executor Model'
                  : 'Select Model'
            }</span>
            <div style="display:flex; align-items:center; gap:6px;">
              ${
                picking
                  ? `<button type="button" class="pill-btn" id="btn-orch-back">Back</button>`
                  : `<button type="button" class="pill-btn ${state.showOrchestratorPanel ? 'active' : ''}" id="btn-toggle-orch-opts">${ICONS.tune}<span>Orchestrator</span></button>`
              }
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="Close">${ICONS.close}</button>
            </div>
          </div>
          <div class="sheet-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    document.getElementById('btn-toggle-orch-opts')?.addEventListener('click', () => {
      state.showOrchestratorPanel = !state.showOrchestratorPanel;
      renderModal();
    });
    document.getElementById('btn-orch-back')?.addEventListener('click', () => {
      state.pickingOrchestratorRole = null;
      renderModal();
    });
    modalRoot.querySelectorAll('[data-pick-orch-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pickingOrchestratorRole = btn.getAttribute('data-pick-orch-role');
        renderModal();
      });
    });
    modalRoot.querySelectorAll('[data-pick-orch-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-pick-orch-value') ?? '';
        if (state.pickingOrchestratorRole === 'orchestrator') {
          void updateOrchestratorConfig(val, orchSettings.orchestratorExecutorModel ?? '');
        } else {
          void updateOrchestratorConfig(orchSettings.orchestratorModel ?? '', val);
        }
      });
    });
    modalRoot.querySelectorAll('[data-select-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedModel = btn.getAttribute('data-select-model');
        state.modal = null;
        render();
      });
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'usage') {
    const u = state.usageSummary;
    const groupsHtml = (u?.groups || [])
      .map((g) => {
        const bucketsHtml = (g.buckets || [])
          .map((b) => {
            const frac = Math.max(0, Math.min(1, Number(b.remainingFraction ?? 0)));
            const pct = Math.round(frac * 100);
            const tint = quotaTintClass(frac);
            const resetNote = formatResetCountdown(b.resetTime) || b.description || '';
            return `
              <div class="usage-bucket">
                <div class="usage-bucket-head">
                  <span>${escapeHtml(b.displayName)}</span>
                  <span class="usage-pct ${tint}">${pct}%</span>
                </div>
                <div class="usage-bar-track">
                  <div class="usage-bar-fill ${tint}" style="width:${pct}%"></div>
                </div>
                ${resetNote ? `<div class="usage-reset">${escapeHtml(resetNote)}</div>` : ''}
              </div>
            `;
          })
          .join('');
        return `
          <div class="card" style="padding:12px;">
            <div style="font-weight:600; font-size:14px;">${escapeHtml(g.displayName)}</div>
            ${g.description ? `<div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${escapeHtml(g.description)}</div>` : ''}
            <div style="margin-top:10px; display:flex; flex-direction:column; gap:10px;">${bucketsHtml}</div>
          </div>
        `;
      })
      .join('');

    const c = u?.credits;
    const creditsHtml =
      c && (c.availablePromptCredits !== undefined || c.availableFlowCredits !== undefined)
        ? `
          <div class="card" style="padding:12px;">
            <div style="font-weight:600; font-size:14px; margin-bottom:6px;">Plan Credits</div>
            ${
              c.availablePromptCredits !== undefined
                ? `<div style="font-size:12.5px; color:var(--text-muted);">Prompt credits: ${c.availablePromptCredits}${c.monthlyPromptCredits !== undefined ? ` / ${c.monthlyPromptCredits} monthly` : ''}</div>`
                : ''
            }
            ${
              c.availableFlowCredits !== undefined
                ? `<div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">Flow credits: ${c.availableFlowCredits}${c.monthlyFlowCredits !== undefined ? ` / ${c.monthlyFlowCredits} monthly` : ''}</div>`
                : ''
            }
          </div>
        `
        : '';

    const modelsHtml =
      u?.models && u.models.length > 0
        ? `
          <div class="card" style="padding:12px;">
            <div style="font-weight:600; font-size:14px; margin-bottom:8px;">Per-Model Remaining</div>
            <div style="display:flex; flex-direction:column; gap:6px;">
              ${u.models
                .map((m) => {
                  const pct = Math.round((m.remainingFraction ?? 0) * 100);
                  const tint = quotaTintClass(m.remainingFraction ?? 1);
                  return `<div style="display:flex; justify-content:space-between; gap:8px; font-size:13px;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(m.label)}</span>
                    <span class="usage-pct ${tint}">${pct}%</span>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-header">
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="sheet-title">Models & Usage</span>
              ${u?.planName ? `<span class="badge usage-plan">${escapeHtml(u.planName)} Plan</span>` : ''}
            </div>
            <div style="display:flex; align-items:center; gap:4px;">
              <button type="button" class="icon-btn" id="btn-refresh-usage" title="Refresh usage">${ICONS.refresh}</button>
              <button type="button" class="icon-btn" data-close-modal="1" aria-label="Close">${ICONS.close}</button>
            </div>
          </div>
          <div class="sheet-body">
            ${groupsHtml || '<div class="empty-state" style="padding:20px;">No usage data loaded yet.</div>'}
            ${creditsHtml}
            ${modelsHtml}
          </div>
        </div>
      </div>
    `;
    document.getElementById('btn-refresh-usage')?.addEventListener('click', () => {
      void refreshUsageOnly();
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'push') {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const needsSetup = !state.pushSupported || (isIos && !isStandalone);

    modalRoot.innerHTML = `
      <div class="modal-backdrop center" data-close-modal="1">
        <div class="dialog" onclick="event.stopPropagation()">
          <div class="sheet-header" style="padding:0 0 8px;">
            <span class="sheet-title">Push Notifications</span>
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div style="font-size:13.5px; color:var(--text-muted);">
            Receive lock-screen alerts whenever your desktop agent pauses for approval or finishes a run.
          </div>
          ${
            needsSetup
              ? `<div class="banner info" style="border-radius:10px; font-size:12.5px;">
                   <span>${
                     !window.isSecureContext
                       ? 'Web Push requires HTTPS. Run <code>tailscale serve --bg 4780</code> on your desktop and open the <code>https://*.ts.net</code> URL.'
                       : 'On iPhone/iPad, tap <strong>Share → Add to Home Screen</strong> first, then open the Home Screen icon to enable Web Push.'
                   }</span>
                 </div>`
              : state.pushSubscribed
                ? `<div style="display:flex; flex-direction:column; gap:8px;">
                     <button type="button" class="primary-btn" id="btn-test-push">Send Test Notification</button>
                     <button type="button" class="secondary-btn" id="btn-disable-push" style="width:100%;">Disable Notifications</button>
                   </div>`
                : `<button type="button" class="primary-btn" id="btn-enable-push">Enable Push Notifications</button>`
          }
        </div>
      </div>
    `;
    document.getElementById('btn-enable-push')?.addEventListener('click', () => void enableWebPush());
    document.getElementById('btn-disable-push')?.addEventListener('click', () => void disableWebPush());
    document.getElementById('btn-test-push')?.addEventListener('click', () => void sendTestPush());
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'context') {
    const tabs = [
      { id: 'media', label: 'Photo / File' },
      { id: 'files', label: 'Files' },
      { id: 'directories', label: 'Folders' },
      { id: 'skills', label: 'Skills' },
      { id: 'rules', label: 'Rules' },
      { id: 'workflows', label: 'Workflows' },
      { id: 'conversations', label: 'Chats' },
      { id: 'snippet', label: 'Snippet' },
    ];

    let bodyHtml = '';
    if (state.contextTab === 'media') {
      bodyHtml = `
        <button type="button" class="primary-btn" id="btn-pick-device-file">Choose Photo or File from Device</button>
        <div style="font-size:12.5px; color:var(--text-muted); text-align:center;">
          Selected files are attached inline with your next message (up to 15 MB).
        </div>
      `;
    } else if (state.contextTab === 'snippet') {
      bodyHtml = `
        <div class="field" style="margin-bottom:8px;">
          <label>Label (optional)</label>
          <input id="snippet-label" class="input" type="text" value="${escapeHtml(state.snippetLabel)}" placeholder="e.g. Error log" />
        </div>
        <div class="field" style="margin-bottom:10px;">
          <label>Snippet text</label>
          <textarea id="snippet-content" class="input" rows="5" placeholder="Paste code or context…">${escapeHtml(state.snippetContent)}</textarea>
        </div>
        <button type="button" class="primary-btn" id="btn-add-snippet">Attach Snippet</button>
      `;
    } else {
      const entries = state.contextCatalog?.[state.contextTab] || [];
      bodyHtml = `
        <input id="ctx-search" class="input" type="search" value="${escapeHtml(state.contextQuery)}" placeholder="Filter ${escapeHtml(state.contextTab)}…" />
        ${
          state.contextLoading
            ? `<div class="empty-state" style="padding:20px;">Loading…</div>`
            : entries.length === 0
              ? `<div class="empty-state" style="padding:20px;">No matching items.</div>`
              : entries
                  .map(
                    (entry, idx) => `
                      <button type="button" class="sheet-row" data-pick-ctx="${idx}">
                        <div class="sheet-row-main">
                          <div class="sheet-row-title">${escapeHtml(entry.label)}</div>
                          ${entry.subtitle ? `<div class="sheet-row-sub">${escapeHtml(entry.subtitle)}</div>` : ''}
                        </div>
                      </button>
                    `
                  )
                  .join('')
        }
      `;
    }

    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-header">
            <span class="sheet-title">Add Context</span>
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div class="tabs">
            ${tabs
              .map(
                (t) =>
                  `<button type="button" class="tab-btn ${state.contextTab === t.id ? 'active' : ''}" data-ctx-tab="${t.id}">${t.label}</button>`
              )
              .join('')}
          </div>
          <div class="sheet-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    modalRoot.querySelectorAll('[data-ctx-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.contextTab = btn.getAttribute('data-ctx-tab');
        if (!state.contextCatalog && !['media', 'snippet'].includes(state.contextTab)) {
          void loadContextCatalog(state.contextQuery);
        } else {
          renderModal();
        }
      });
    });

    document.getElementById('btn-pick-device-file')?.addEventListener('click', () => {
      document.getElementById('hidden-file-input')?.click();
    });

    document.getElementById('btn-add-snippet')?.addEventListener('click', () => {
      const label = document.getElementById('snippet-label')?.value.trim() || 'Snippet';
      const content = document.getElementById('snippet-content')?.value || '';
      if (!content.trim()) {
        showToast('Enter snippet text first.');
        return;
      }
      state.pendingContext.push({ type: 'textBlock', label, content });
      state.snippetLabel = '';
      state.snippetContent = '';
      state.modal = null;
      render();
    });

    const searchInput = document.getElementById('ctx-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.contextQuery = e.target.value;
        if (contextSearchTimer) clearTimeout(contextSearchTimer);
        contextSearchTimer = setTimeout(() => {
          void loadContextCatalog(state.contextQuery);
        }, 250);
      });
    }

    modalRoot.querySelectorAll('[data-pick-ctx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pick-ctx'));
        const entry = state.contextCatalog?.[state.contextTab]?.[idx];
        if (!entry) return;
        state.pendingContext.push({
          type: entry.type,
          uri: entry.uri,
          label: entry.label,
          content: entry.content,
        });
        state.modal = null;
        render();
      });
    });

    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'subagents') {
    const subs = Array.isArray(state.trajectory?.subagents) ? state.trajectory.subagents : [];
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-head">
            <h3>Subagent Runs (${subs.length})</h3>
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div class="sheet-body">
            ${subs
              .map((s) => `
                <button type="button" class="sheet-row" data-open-subagent="${escapeHtml(s.id)}">
                  <div class="sheet-row-main">
                    <div class="sheet-row-title" style="display:flex;align-items:center;gap:6px;">
                      <span class="status-dot ${escapeHtml(s.status || 'idle')}"></span>
                      <span>${escapeHtml(s.role || s.typeName)}</span>
                      <span class="badge">${escapeHtml(s.typeName)}</span>
                    </div>
                    <div class="sheet-row-sub">${escapeHtml(s.status || 'idle')} • ${s.stepCount || 0} steps${s.prompt ? ` • ${escapeHtml(s.prompt.slice(0, 80))}` : ''}</div>
                  </div>
                </button>
              `)
              .join('')}
          </div>
        </div>
      </div>
    `;
    modalRoot.querySelectorAll('[data-open-subagent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-open-subagent');
        state.modal = null;
        renderModal();
        if (sid) void openSubagent(sid);
      });
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'files') {
    const files = Array.isArray(state.trajectory?.referencedFiles) ? state.trajectory.referencedFiles : [];
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet" onclick="event.stopPropagation()">
          <div class="sheet-head">
            <h3>Referenced Files (${files.length})</h3>
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div class="sheet-body">
            ${files
              .map((f) => {
                const frag = f.startLine
                  ? `#L${f.startLine}${f.endLine && f.endLine !== f.startLine ? `-L${f.endLine}` : ''}`
                  : '';
                return `
                  <button type="button" class="sheet-row" data-open-file="${escapeHtml(f.path + frag)}">
                    <div class="sheet-row-main">
                      <div class="sheet-row-title" style="display:flex;align-items:center;gap:6px;">
                        <span>${escapeHtml(f.name || f.path)}</span>
                        <span class="badge">${escapeHtml(f.kind)}</span>
                      </div>
                      <div class="sheet-row-sub">${escapeHtml(f.path)}</div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
    modalRoot.querySelectorAll('[data-open-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fp = btn.getAttribute('data-open-file');
        if (fp) void openFileViewer(fp);
      });
    });
    bindModalBackdropClose();
    return;
  }

  if (state.modal === 'file_viewer') {
    const fv = state.fileViewer;
    const f = fv?.data;
    let bodyHtml = '';
    if (fv?.loading) {
      bodyHtml = `<div class="empty-state">Loading ${escapeHtml(fv.path)}…</div>`;
    } else if (fv?.error) {
      bodyHtml = `<div class="banner error" style="border-radius:10px;">${escapeHtml(fv.error)}</div><div class="sheet-row-sub" style="margin-top:8px;">${escapeHtml(fv.path)}</div>`;
    } else if (f?.isImage && f.imageDataUrl) {
      bodyHtml = `<div style="text-align:center;"><img src="${escapeHtml(f.imageDataUrl)}" alt="${escapeHtml(f.name)}" style="max-width:100%;max-height:65vh;border-radius:8px;" /></div>`;
    } else if (f?.isMarkdown && !fv.rawMode) {
      bodyHtml = `<div class="md file-viewer-md">${renderMarkdown(f.content || '')}</div>`;
    } else if (f) {
      const lines = String(f.content || '').split('\n');
      const codeHtml = lines
        .map((line, i) => {
          const ln = (f.startLine || 1) + i;
          const hl =
            f.highlightStart != null &&
            ln >= f.highlightStart &&
            ln <= (f.highlightEnd ?? f.highlightStart);
          return `<div class="code-viewer-line ${hl ? 'hl' : ''}"><span class="code-ln">${ln}</span><span class="code-txt">${escapeHtml(line)}</span></div>`;
        })
        .join('');
      const pagingHtml =
        f.truncated && f.endLine < f.totalLines
          ? `<div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;">
               <span style="font-size:11.5px;color:var(--text-muted);">Lines ${f.startLine}–${f.endLine} of ${f.totalLines}</span>
               <button type="button" class="secondary-btn" id="btn-file-next" style="height:28px;font-size:12px;">Next lines →</button>
             </div>`
          : '';
      bodyHtml = `<div class="code-viewer-wrap">${codeHtml}</div>${pagingHtml}`;
    }

    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal="1">
        <div class="sheet file-viewer-sheet" onclick="event.stopPropagation()">
          <div class="sheet-head">
            <div style="min-width:0;flex:1;">
              <h3 style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(f?.name || 'File Viewer')}</h3>
              <div style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(f?.path || fv?.path || '')}</div>
            </div>
            ${
              f?.isMarkdown
                ? `<button type="button" class="secondary-btn" id="btn-file-toggle-raw" style="height:28px;font-size:12px;margin-right:6px;">${fv.rawMode ? 'Rendered' : 'Raw'}</button>`
                : ''
            }
            ${
              f && !f.isImage
                ? `<button type="button" class="secondary-btn" id="btn-file-copy" style="height:28px;font-size:12px;margin-right:6px;">Copy</button>`
                : ''
            }
            <button type="button" class="icon-btn" data-close-modal="1">${ICONS.close}</button>
          </div>
          <div class="sheet-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    document.getElementById('btn-file-toggle-raw')?.addEventListener('click', () => {
      if (state.fileViewer) {
        state.fileViewer.rawMode = !state.fileViewer.rawMode;
        renderModal();
      }
    });
    document.getElementById('btn-file-copy')?.addEventListener('click', () => {
      if (f?.content) {
        navigator.clipboard?.writeText(f.content).then(() => showToast('Copied file contents'));
      }
    });
    document.getElementById('btn-file-next')?.addEventListener('click', () => {
      if (f) void openFileViewer(f.path, f.endLine + 1, null);
    });
    modalRoot.querySelectorAll('[data-open-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fp = btn.getAttribute('data-open-file');
        if (fp) void openFileViewer(fp);
      });
    });
    modalRoot.querySelectorAll('[data-open-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-open-chat');
        state.modal = null;
        renderModal();
        if (cid) void openSubagent(cid);
      });
    });
    bindModalBackdropClose();
    return;
  }
}

function bindModalBackdropClose() {
  modalRoot.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => {
      state.modal = null;
      renderModal();
    });
  });
}

function attachDeviceFiles(fileList) {
  const files = Array.from(fileList || []);
  for (const file of files) {
    if (file.size > 15 * 1024 * 1024) {
      showToast(`${file.name} exceeds 15 MB limit.`);
      continue;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) return;
      state.pendingMedia.push({
        mimeType: file.type || 'application/octet-stream',
        inlineData: base64,
        displayName: file.name,
      });
      state.modal = null;
      render();
    };
    reader.readAsDataURL(file);
  }
}

function render() {
  const prevScrollTop = document.getElementById('chat-scroll')?.scrollTop ?? null;
  const composerEl = document.getElementById('composer-input');
  const hadComposerFocus = document.activeElement === composerEl;
  const selStart = composerEl?.selectionStart ?? null;
  const selEnd = composerEl?.selectionEnd ?? null;

  if (!state.token) {
    appEl.innerHTML = renderPairingView();
    const form = document.getElementById('pairing-form');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const urlVal = document.getElementById('pair-url')?.value.trim().replace(/\/+$/, '');
      const tokVal = document.getElementById('pair-token')?.value.trim();
      if (!urlVal || !tokVal) return;
      state.baseUrl = urlVal;
      state.token = tokVal;
      state.lastError = null;
      saveConfig();
      void bootstrapData();
    });
    renderModal();
    return;
  }

  if (state.activeChatId) {
    appEl.innerHTML = renderChatView();
    if (prevScrollTop !== null) {
      const scroller = document.getElementById('chat-scroll');
      if (scroller) scroller.scrollTop = prevScrollTop;
    }
    bindChatEvents();
    if (hadComposerFocus) {
      const nextComposer = document.getElementById('composer-input');
      if (nextComposer) {
        nextComposer.focus({ preventScroll: true });
        if (selStart !== null && selEnd !== null) {
          nextComposer.setSelectionRange(selStart, selEnd);
        }
      }
    }
  } else {
    appEl.innerHTML = renderConversationListView();
    bindListEvents();
  }

  // Common modal openers & retry
  appEl.querySelectorAll('[data-open-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-open-modal');
      state.modal = target;
      if (target === 'context' && !state.contextCatalog) {
        void loadContextCatalog('');
      } else {
        renderModal();
      }
    });
  });

  document.getElementById('btn-retry-ws')?.addEventListener('click', () => {
    connectWebSocket();
  });

  renderModal();
}

function bindListEvents() {
  document.getElementById('btn-refresh-list')?.addEventListener('click', () => {
    void refreshConversations();
  });

  document.getElementById('btn-toggle-archived')?.addEventListener('click', () => {
    state.includeArchived = !state.includeArchived;
    saveConfig();
    connectWebSocket();
    void refreshConversations();
  });

  document.getElementById('btn-new-chat')?.addEventListener('click', () => {
    void createNewChat();
  });

  appEl.querySelectorAll('[data-open-chat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-open-chat');
      if (id) void openChat(id);
    });
  });
}

function bindChatEvents() {
  const handleChatBack = () => {
    if (state.chatStack.length > 0) {
      const parentId = state.chatStack.pop();
      if (parentId) {
        void openChat(parentId, 'preserve');
        return;
      }
    }
    const trajParent = state.trajectory?.parentConversationId;
    if (trajParent) {
      void openChat(trajParent, 'reset');
      return;
    }
    state.activeChatId = null;
    state.trajectory = null;
    state.selectedModel = null;
    state.slashMenuOpen = false;
    state.slashHighlightIdx = 0;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'unwatch' }));
    }
    render();
    void refreshConversations();
  };

  document.getElementById('btn-back')?.addEventListener('click', handleChatBack);
  document.getElementById('btn-back-parent')?.addEventListener('click', handleChatBack);

  appEl.querySelectorAll('[data-open-subagent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const subId = btn.getAttribute('data-open-subagent');
      if (subId) void openSubagent(subId);
    });
  });

  appEl.querySelectorAll('[data-open-chat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.getAttribute('data-open-chat');
      if (cid) void openSubagent(cid);
    });
  });

  appEl.querySelectorAll('[data-open-file]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fp = btn.getAttribute('data-open-file');
      if (fp) void openFileViewer(fp);
    });
  });

  document.getElementById('btn-refresh-chat')?.addEventListener('click', () => {
    void refreshActiveChat(false);
  });

  document.getElementById('btn-cancel')?.addEventListener('click', () => {
    void cancelGeneration();
  });

  document.getElementById('btn-approve')?.addEventListener('click', () => {
    void respondApproval(true);
  });

  document.getElementById('btn-deny')?.addEventListener('click', () => {
    void respondApproval(false);
  });

  document.getElementById('approval-response-input')?.addEventListener('input', (e) => {
    state.approvalResponse = e.target.value;
  });

  appEl.querySelectorAll('[data-toggle-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-group');
      if (!id) return;
      if (state.openGroups.has(id)) state.openGroups.delete(id);
      else state.openGroups.add(id);
      render();
    });
  });

  appEl.querySelectorAll('[data-toggle-step]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-toggle-step');
      if (!id) return;
      if (state.expandedSteps.has(id)) state.expandedSteps.delete(id);
      else state.expandedSteps.add(id);
      render();
    });
  });

  appEl.querySelectorAll('[data-copy-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.closest('.md-code-wrap')?.querySelector('pre code')?.textContent || '';
      navigator.clipboard?.writeText(code).then(() => showToast('Copied code'));
    });
  });

  appEl.querySelectorAll('[data-rm-media]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pendingMedia.splice(Number(btn.getAttribute('data-rm-media')), 1);
      render();
    });
  });

  appEl.querySelectorAll('[data-rm-ctx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pendingContext.splice(Number(btn.getAttribute('data-rm-ctx')), 1);
      render();
    });
  });

  appEl.querySelectorAll('[data-queue-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      void deleteQueuedMessage(Number(btn.getAttribute('data-queue-delete')));
    });
  });

  appEl.querySelectorAll('[data-queue-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-queue-edit'));
      const item = (state.trajectory?.queuedMessages || []).find((q) => q.stepIndex === idx);
      if (item?.text) {
        state.draftText = item.text;
      }
      void deleteQueuedMessage(idx);
    });
  });

  appEl.querySelectorAll('[data-queue-send-now]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-queue-send-now'));
      const item = (state.trajectory?.queuedMessages || []).find((q) => q.stepIndex === idx);
      void sendQueuedMessageNow(idx, item?.text);
    });
  });

  document.getElementById('btn-slash')?.addEventListener('click', () => {
    state.slashMenuOpen = !state.slashMenuOpen;
    state.slashHighlightIdx = 0;
    if (state.slashMenuOpen && (!state.slashCommands || state.slashCommands.length === 0)) {
      void refreshSlashCommands(state.activeChatId);
    }
    renderSlashMenuSlot();
  });

  const input = document.getElementById('composer-input');
  if (input) {
    const autoResize = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(130, input.scrollHeight)}px`;
    };
    autoResize();
    input.addEventListener('input', () => {
      state.draftText = input.value;
      if (findActiveSlashToken(input.value, input.selectionEnd ?? input.value.length)) {
        state.slashMenuOpen = false;
        state.slashHighlightIdx = 0;
      }
      autoResize();
      const sendBtn = document.getElementById('btn-send');
      if (sendBtn) {
        sendBtn.disabled =
          state.sending ||
          (!state.draftText.trim() &&
            state.pendingMedia.length === 0 &&
            state.pendingContext.length === 0);
      }
      renderSlashMenuSlot();
    });
    input.addEventListener('keydown', (e) => {
      const { items } = getVisibleSlashMenuState();
      if (items.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          state.slashHighlightIdx = (state.slashHighlightIdx + 1) % items.length;
          renderSlashMenuSlot();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          state.slashHighlightIdx = (state.slashHighlightIdx - 1 + items.length) % items.length;
          renderSlashMenuSlot();
          return;
        }
        if (e.key === 'Tab' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey)) {
          e.preventDefault();
          const chosen = items[state.slashHighlightIdx] || items[0];
          if (chosen) applySlashCommand(chosen.name);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          state.slashMenuOpen = false;
          const slot = document.getElementById('slash-menu-slot');
          if (slot) slot.innerHTML = '';
          return;
        }
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void sendMessage();
      }
    });
    renderSlashMenuSlot();
  }

  document.getElementById('btn-send')?.addEventListener('click', () => {
    void sendMessage();
  });

  const fileInput = document.getElementById('hidden-file-input');
  fileInput?.addEventListener('change', (e) => {
    attachDeviceFiles(e.target.files);
    e.target.value = '';
  });
}

// Keep app pinned cleanly above iOS Safari soft keyboard via visualViewport
function syncViewportHeight() {
  const height = window.visualViewport?.height || window.innerHeight;
  document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
}

window.visualViewport?.addEventListener('resize', syncViewportHeight);
window.addEventListener('resize', syncViewportHeight);
syncViewportHeight();

// Instant resync when waking iOS/Android browser from lock screen or background
const handleResume = () => {
  if (!state.token || document.visibilityState === 'hidden') return;
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    connectWebSocket();
  }
  if (state.activeChatId) {
    void refreshActiveChat(false);
  } else {
    void refreshConversations();
  }
};

document.addEventListener('visibilitychange', handleResume);
window.addEventListener('focus', handleResume);
window.addEventListener('online', handleResume);

// Boot
loadConfig();
void initServiceWorker();
if (state.token) {
  void bootstrapData();
} else {
  render();
}
