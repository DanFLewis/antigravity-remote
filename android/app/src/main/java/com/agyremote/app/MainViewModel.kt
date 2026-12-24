package com.agyremote.app

import android.app.Application
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.agyremote.app.data.BridgeClient
import com.agyremote.app.data.SettingsStore
import com.agyremote.app.data.SocketConnectionState
import com.agyremote.app.model.BridgeStatus
import com.agyremote.app.model.ContextAttachmentPayload
import com.agyremote.app.model.ContextCatalog
import com.agyremote.app.model.ContextCatalogEntry
import com.agyremote.app.model.ConversationSummary
import com.agyremote.app.model.DraftAttachment
import com.agyremote.app.model.FileContentResponse
import com.agyremote.app.model.MediaAttachmentPayload
import com.agyremote.app.model.ModelOption
import com.agyremote.app.model.NormalizedTrajectory
import com.agyremote.app.model.OrchestratorSettingsState
import com.agyremote.app.model.PairingPayload
import com.agyremote.app.model.PermissionSettingsState
import com.agyremote.app.model.SlashCommandOption
import com.agyremote.app.model.UpdateInfo
import com.agyremote.app.model.UsageSummary
import com.agyremote.app.notifications.AgentNotifier
import com.agyremote.app.updater.AppUpdater
import com.agyremote.app.updater.InstallLaunchResult
import com.agyremote.app.updater.UpdateUiState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

sealed interface FileViewerUiState {
    data object Closed : FileViewerUiState
    data class Loading(val label: String, val path: String) : FileViewerUiState
    data class Loaded(val file: FileContentResponse) : FileViewerUiState
    data class Error(val path: String, val message: String) : FileViewerUiState
}

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val settings = SettingsStore(application)
    private val notifier = AgentNotifier(application)
    private val bridge = BridgeClient(viewModelScope)
    private val updater = AppUpdater(application)

    private val _pairing = MutableStateFlow(settings.getActiveHost())
    val pairing: StateFlow<PairingPayload?> = _pairing.asStateFlow()

    private val _savedHosts = MutableStateFlow(settings.getSavedHosts())
    val savedHosts: StateFlow<List<PairingPayload>> = _savedHosts.asStateFlow()

    private val _isAddingHost = MutableStateFlow(false)
    val isAddingHost: StateFlow<Boolean> = _isAddingHost.asStateFlow()

    private val _conversationStack = MutableStateFlow<List<String>>(emptyList())
    private val _selectedConversationId = MutableStateFlow<String?>(null)
    val selectedConversationId: StateFlow<String?> = _selectedConversationId.asStateFlow()

    private val _parentConversationId = MutableStateFlow<String?>(null)
    val parentConversationId: StateFlow<String?> = _parentConversationId.asStateFlow()

    private val _fileViewerState = MutableStateFlow<FileViewerUiState>(FileViewerUiState.Closed)
    val fileViewerState: StateFlow<FileViewerUiState> = _fileViewerState.asStateFlow()

    private val _isRefreshing = MutableStateFlow(false)
    val isRefreshing: StateFlow<Boolean> = _isRefreshing.asStateFlow()

    private val _isSending = MutableStateFlow(false)
    val isSending: StateFlow<Boolean> = _isSending.asStateFlow()

    private val _actionError = MutableStateFlow<String?>(null)
    val actionError: StateFlow<String?> = _actionError.asStateFlow()

    private val _showArchived = MutableStateFlow(false)
    val showArchived: StateFlow<Boolean> = _showArchived.asStateFlow()

    private val _updateState = MutableStateFlow<UpdateUiState>(UpdateUiState.Idle)
    val updateState: StateFlow<UpdateUiState> = _updateState.asStateFlow()

    private val _selectedModelId = MutableStateFlow<String?>(null)
    val selectedModelId: StateFlow<String?> = _selectedModelId.asStateFlow()
    private val lastObservedServerModels = mutableMapOf<String, String?>()

    private val _contextCatalog = MutableStateFlow<ContextCatalog?>(null)
    val contextCatalog: StateFlow<ContextCatalog?> = _contextCatalog.asStateFlow()

    private val _isLoadingContext = MutableStateFlow(false)
    val isLoadingContext: StateFlow<Boolean> = _isLoadingContext.asStateFlow()

    private val _draftAttachments = MutableStateFlow<List<DraftAttachment>>(emptyList())
    val draftAttachments: StateFlow<List<DraftAttachment>> = _draftAttachments.asStateFlow()

    val socketState: StateFlow<SocketConnectionState> = bridge.socketState
    val bridgeStatus: StateFlow<BridgeStatus?> = bridge.bridgeStatus
    val conversations: StateFlow<List<ConversationSummary>> = bridge.conversations
    val trajectories: StateFlow<Map<String, NormalizedTrajectory>> = bridge.trajectories
    val connectionError: StateFlow<String?> = bridge.errorBanner
    val models: StateFlow<List<ModelOption>> = bridge.models
    val defaultModel: StateFlow<String?> = bridge.defaultModel
    val permissionSettings: StateFlow<PermissionSettingsState?> = bridge.permissionSettings
    val usageSummary: StateFlow<UsageSummary?> = bridge.usageSummary
    val orchestratorSettings: StateFlow<OrchestratorSettingsState?> = bridge.orchestratorSettings
    val slashCommands: StateFlow<List<SlashCommandOption>> = bridge.slashCommands

    init {
        _pairing.value?.let { saved ->
            bridge.configure(saved)
            checkForAppUpdate(syncFromGitHub = false, silent = true)
        }

        viewModelScope.launch {
            bridge.trajectories.collect { trajMap ->
                val activeId = _selectedConversationId.value
                trajMap.forEach { (cid, traj) ->
                    val prevModel = lastObservedServerModels[cid]
                    val nextModel = traj.activeModel
                    if (cid == activeId && prevModel != null && nextModel != null && nextModel != prevModel) {
                        // Desktop switched model mid-conversation -> follow Desktop live
                        _selectedModelId.value = null
                    }
                    lastObservedServerModels[cid] = nextModel
                }
            }
        }

        viewModelScope.launch {
            bridge.alerts.collect { event ->
                val convId = event.conversationId ?: return@collect
                when (event.type) {
                    "approval_required" -> notifier.notifyApprovalRequired(
                        conversationId = convId,
                        title = event.approval?.title ?: "Approval Required",
                        body = event.message ?: event.approval?.commandLine ?: "Tap to review on desktop."
                    )
                    "turn_completed" -> notifier.notifyTurnCompleted(
                        conversationId = convId,
                        title = "Antigravity Task Complete",
                        body = event.message ?: "Your desktop agent finished its turn."
                    )
                }
            }
        }
    }

    fun onAppResumed() {
        if (_pairing.value != null) {
            viewModelScope.launch {
                bridge.resyncActiveState()
            }
            if (_updateState.value is UpdateUiState.Idle) {
                checkForAppUpdate(syncFromGitHub = false, silent = true)
            }
        }
    }

    fun checkForAppUpdate(syncFromGitHub: Boolean, silent: Boolean = false) {
        val cfg = _pairing.value ?: return
        viewModelScope.launch {
            if (!silent) {
                _updateState.value = UpdateUiState.Checking
            }
            runCatching { updater.checkForUpdate(cfg, syncFromGitHub) }
                .onSuccess { info ->
                    if (updater.isNewer(info)) {
                        _updateState.value = UpdateUiState.Available(info)
                    } else if (!silent) {
                        if (!info.syncError.isNullOrBlank() && !info.available) {
                            _updateState.value = UpdateUiState.Error(info.syncError)
                        } else {
                            _updateState.value = UpdateUiState.UpToDate(
                                "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
                            )
                        }
                    }
                }
                .onFailure { err ->
                    if (!silent) {
                        _updateState.value = UpdateUiState.Error(
                            err.message ?: "Could not check for updates."
                        )
                    }
                }
        }
    }

    fun downloadAndInstallUpdate(info: UpdateInfo) {
        val cfg = _pairing.value ?: return
        viewModelScope.launch {
            _updateState.value = UpdateUiState.Downloading(info, 0f)
            runCatching {
                updater.downloadApk(cfg, info.sha256) { progress ->
                    _updateState.value = UpdateUiState.Downloading(info, progress)
                }
            }.onSuccess { apkFile ->
                val result = updater.launchInstaller(apkFile)
                _updateState.value = UpdateUiState.ReadyToInstall(
                    info = info,
                    apkFile = apkFile,
                    needsInstallPermission = result == InstallLaunchResult.PERMISSION_REQUIRED
                )
            }.onFailure { err ->
                _updateState.value = UpdateUiState.Error(
                    err.message ?: "Failed to download APK update."
                )
            }
        }
    }

    fun retryInstallDownloadedApk() {
        val state = _updateState.value as? UpdateUiState.ReadyToInstall ?: return
        val result = updater.launchInstaller(state.apkFile)
        _updateState.value = state.copy(
            needsInstallPermission = result == InstallLaunchResult.PERMISSION_REQUIRED
        )
    }

    fun dismissUpdateBanner() {
        _updateState.value = UpdateUiState.Idle
    }

    private fun resetActiveSessionUiState() {
        _conversationStack.value = emptyList()
        _selectedConversationId.value = null
        _parentConversationId.value = null
        _fileViewerState.value = FileViewerUiState.Closed
        _selectedModelId.value = null
        _contextCatalog.value = null
        _draftAttachments.value = emptyList()
        _actionError.value = null
        _updateState.value = UpdateUiState.Idle
        lastObservedServerModels.clear()
    }

    suspend fun testAndSavePairing(candidate: PairingPayload): Result<BridgeStatus> {
        val normalized = candidate.copy(
            url = candidate.url.trim().trimEnd('/'),
            token = candidate.token.trim(),
            hostName = candidate.hostName.trim().ifBlank { "Desktop Bridge" }
        )
        val result = bridge.testConnection(normalized)
        result.onSuccess { status ->
            val saved = normalized.copy(hostName = status.hostName.ifBlank { normalized.hostName })
            _savedHosts.value = settings.saveAndActivateHost(saved)
            _pairing.value = saved
            _isAddingHost.value = false
            resetActiveSessionUiState()
            bridge.configure(saved)
            bridge.resyncActiveState()
            checkForAppUpdate(syncFromGitHub = false, silent = true)
        }
        return result
    }

    fun switchHost(host: PairingPayload) {
        if (_pairing.value?.url.equals(host.url.trim().trimEnd('/'), ignoreCase = true)) {
            _isAddingHost.value = false
            return
        }
        val activated = settings.setActiveHost(host.url) ?: host
        _pairing.value = activated
        _isAddingHost.value = false
        resetActiveSessionUiState()
        bridge.configure(activated)
        viewModelScope.launch {
            _isRefreshing.value = true
            try {
                bridge.resyncActiveState()
            } finally {
                _isRefreshing.value = false
            }
        }
        checkForAppUpdate(syncFromGitHub = false, silent = true)
    }

    fun startAddHost() {
        _actionError.value = null
        _isAddingHost.value = true
    }

    fun cancelAddHost() {
        _isAddingHost.value = false
    }

    fun removeHost(url: String) {
        val normalizedTarget = url.trim().trimEnd('/')
        val wasActive = _pairing.value?.url.equals(normalizedTarget, ignoreCase = true)
        val (remaining, nextActive) = settings.removeHost(normalizedTarget)
        _savedHosts.value = remaining
        if (wasActive) {
            resetActiveSessionUiState()
            if (nextActive != null) {
                _pairing.value = nextActive
                bridge.configure(nextActive)
                viewModelScope.launch {
                    _isRefreshing.value = true
                    try {
                        bridge.resyncActiveState()
                    } finally {
                        _isRefreshing.value = false
                    }
                }
                checkForAppUpdate(syncFromGitHub = false, silent = true)
            } else {
                bridge.disconnectSocket()
                bridge.clearHostState()
                _pairing.value = null
                _isAddingHost.value = false
            }
        }
    }

    fun unpair() {
        val currentUrl = _pairing.value?.url ?: return
        removeHost(currentUrl)
    }

    fun selectConversation(id: String?) {
        _actionError.value = null
        _selectedModelId.value = null
        _fileViewerState.value = FileViewerUiState.Closed
        val stack = if (id == null) emptyList() else listOf(id)
        _conversationStack.value = stack
        _selectedConversationId.value = id
        _parentConversationId.value = null
        bridge.watchConversation(id)
        if (id != null) {
            viewModelScope.launch {
                _isRefreshing.value = true
                runCatching { bridge.fetchTrajectory(id) }
                    .onFailure { _actionError.value = it.message }
                _isRefreshing.value = false
            }
            viewModelScope.launch {
                runCatching { bridge.fetchSlashCommands(id) }
            }
        }
    }

    fun openSubagent(subagentId: String) {
        if (subagentId.isBlank()) return
        val current = _conversationStack.value
        val nextStack = if (current.lastOrNull() == subagentId) current else current + subagentId
        _conversationStack.value = nextStack
        _actionError.value = null
        _selectedModelId.value = null
        _fileViewerState.value = FileViewerUiState.Closed
        _selectedConversationId.value = subagentId
        _parentConversationId.value = nextStack.getOrNull(nextStack.size - 2)
        bridge.watchConversation(subagentId)
        viewModelScope.launch {
            _isRefreshing.value = true
            runCatching { bridge.fetchTrajectory(subagentId) }
                .onFailure { _actionError.value = it.message }
            _isRefreshing.value = false
        }
        viewModelScope.launch {
            runCatching { bridge.fetchSlashCommands(subagentId) }
        }
    }

    fun navigateBack() {
        val current = _conversationStack.value
        if (current.size > 1) {
            val popped = current.dropLast(1)
            val parentId = popped.last()
            _conversationStack.value = popped
            _actionError.value = null
            _selectedModelId.value = null
            _fileViewerState.value = FileViewerUiState.Closed
            _selectedConversationId.value = parentId
            _parentConversationId.value = popped.getOrNull(popped.size - 2)
            bridge.watchConversation(parentId)
            viewModelScope.launch {
                _isRefreshing.value = true
                runCatching { bridge.fetchTrajectory(parentId) }
                    .onFailure { _actionError.value = it.message }
                _isRefreshing.value = false
            }
        } else {
            val trajParent = _selectedConversationId.value?.let { trajectories.value[it]?.parentConversationId }
            if (!trajParent.isNullOrBlank()) {
                selectConversation(trajParent)
            } else {
                selectConversation(null)
            }
        }
    }

    fun openReferencedFile(path: String, startLine: Int? = null, endLine: Int? = null, maxLines: Int? = null) {
        val cleanLabel = path.substringBefore('#').substringAfterLast('/').substringAfterLast('\\').ifBlank { path }
        _fileViewerState.value = FileViewerUiState.Loading(label = cleanLabel, path = path)
        viewModelScope.launch {
            runCatching {
                bridge.fetchFileContent(
                    path = path,
                    conversationId = _selectedConversationId.value,
                    startLine = startLine,
                    endLine = endLine,
                    maxLines = maxLines
                )
            }.onSuccess { file ->
                _fileViewerState.value = FileViewerUiState.Loaded(file)
            }.onFailure { err ->
                _fileViewerState.value = FileViewerUiState.Error(
                    path = path,
                    message = err.message ?: "Could not load file."
                )
            }
        }
    }

    fun closeFileViewer() {
        _fileViewerState.value = FileViewerUiState.Closed
    }

    fun clearError() {
        _actionError.value = null
        bridge.clearError()
    }

    fun refreshNow() {
        viewModelScope.launch {
            _isRefreshing.value = true
            _actionError.value = null
            bridge.clearError()
            runCatching { bridge.resyncActiveState() }
                .onFailure { _actionError.value = it.message }
            _isRefreshing.value = false
        }
    }

    fun rediscoverLanguageServer() {
        viewModelScope.launch {
            _isRefreshing.value = true
            _actionError.value = null
            runCatching {
                bridge.forceRediscover()
                bridge.fetchConversations()
            }.onFailure { _actionError.value = it.message }
            _isRefreshing.value = false
        }
    }

    fun createNewConversation() {
        viewModelScope.launch {
            _isRefreshing.value = true
            _actionError.value = null
            runCatching {
                val id = bridge.createConversation()
                if (id.isNotBlank()) {
                    selectConversation(id)
                }
            }.onFailure { _actionError.value = it.message }
            _isRefreshing.value = false
        }
    }

    fun selectModel(modelId: String?) {
        _selectedModelId.value = modelId
    }

    fun updateOrchestratorSettings(orchestratorModel: String?, orchestratorExecutorModel: String?) {
        viewModelScope.launch {
            _actionError.value = null
            runCatching {
                bridge.updateOrchestratorSettings(orchestratorModel, orchestratorExecutorModel)
            }.onFailure { _actionError.value = it.message }
        }
    }

    fun refreshUsage() {
        viewModelScope.launch {
            runCatching { bridge.fetchUsage() }
                .onFailure { _actionError.value = it.message }
        }
    }

    fun refreshSlashCommands(conversationId: String?) {
        viewModelScope.launch {
            runCatching { bridge.fetchSlashCommands(conversationId) }
        }
    }

    fun updatePermissionPreset(preset: String) {
        viewModelScope.launch {
            _actionError.value = null
            runCatching { bridge.updatePermissionPreset(preset) }
                .onFailure { _actionError.value = it.message }
        }
    }

    fun loadContextCatalog(conversationId: String?, query: String = "") {
        viewModelScope.launch {
            _isLoadingContext.value = true
            runCatching { bridge.fetchContextCatalog(conversationId, query) }
                .onSuccess { _contextCatalog.value = it }
                .onFailure { _actionError.value = it.message }
            _isLoadingContext.value = false
        }
    }

    fun attachContextEntry(entry: ContextCatalogEntry) {
        val draft = DraftAttachment(
            id = UUID.randomUUID().toString(),
            label = entry.label,
            kind = entry.type,
            context = ContextAttachmentPayload(
                type = entry.type,
                uri = entry.uri,
                label = entry.label,
                content = entry.content
            )
        )
        _draftAttachments.value = _draftAttachments.value + draft
    }

    fun attachTextSnippet(label: String, content: String) {
        val trimmedContent = content.trim()
        if (trimmedContent.isEmpty()) return
        val cleanLabel = label.trim().ifBlank { "Snippet" }
        val draft = DraftAttachment(
            id = UUID.randomUUID().toString(),
            label = cleanLabel,
            kind = "textBlock",
            context = ContextAttachmentPayload(
                type = "textBlock",
                label = cleanLabel,
                content = trimmedContent
            )
        )
        _draftAttachments.value = _draftAttachments.value + draft
    }

    fun removeDraftAttachment(id: String) {
        _draftAttachments.value = _draftAttachments.value.filterNot { it.id == id }
    }

    fun attachLocalUri(uri: Uri) {
        viewModelScope.launch {
            _actionError.value = null
            runCatching { readLocalUriAsAttachment(uri) }
                .onSuccess { draft ->
                    _draftAttachments.value = _draftAttachments.value + draft
                }
                .onFailure { _actionError.value = it.message ?: "Failed to read selected file." }
        }
    }

    private suspend fun readLocalUriAsAttachment(uri: Uri): DraftAttachment = withContext(Dispatchers.IO) {
        val resolver = getApplication<Application>().contentResolver
        var displayName = uri.lastPathSegment?.substringAfterLast('/') ?: "attachment"
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) {
                    cursor.getString(idx)?.takeIf { it.isNotBlank() }?.let { displayName = it }
                }
            }
        }

        val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalStateException("Could not open selected file.")

        val maxBytes = 15 * 1024 * 1024
        if (bytes.size > maxBytes) {
            throw IllegalArgumentException("File \"$displayName\" exceeds 15 MB mobile upload limit.")
        }

        val ext = displayName.substringAfterLast('.', "").lowercase()
        val rawMime = resolver.getType(uri)
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
            ?: guessCodeMime(ext)
            ?: "application/octet-stream"

        val rawActiveModel = trajectories.value[_selectedConversationId.value]?.activeModel
        val rawActiveLabel = trajectories.value[_selectedConversationId.value]?.activeModelLabel
        val activeModelId = _selectedModelId.value
            ?: resolveCatalogModelId(rawActiveModel, rawActiveLabel)
            ?: defaultModel.value
        val activeModelObj = models.value.firstOrNull { it.id == activeModelId } ?: models.value.firstOrNull()
        val allowedMimes = (activeModelObj?.supportedMimeTypes ?: _contextCatalog.value?.supportedMimeTypes)
            .orEmpty()
            .toSet()

        val isSupportedBinaryMedia =
            rawMime in allowedMimes ||
                rawMime.startsWith("image/") ||
                rawMime.startsWith("audio/") ||
                rawMime.startsWith("video/") ||
                rawMime == "application/pdf"

        if (isSupportedBinaryMedia) {
            val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
            return@withContext DraftAttachment(
                id = UUID.randomUUID().toString(),
                label = displayName,
                kind = if (rawMime.startsWith("image/")) "image" else "media",
                media = MediaAttachmentPayload(
                    mimeType = rawMime,
                    inlineData = encoded,
                    displayName = displayName
                )
            )
        }

        val isTextLike = rawMime.startsWith("text/") || ext in TEXT_CODE_EXTENSIONS
        if (isTextLike && bytes.size <= 512 * 1024) {
            val text = bytes.toString(Charsets.UTF_8)
            return@withContext DraftAttachment(
                id = UUID.randomUUID().toString(),
                label = displayName,
                kind = "file",
                context = ContextAttachmentPayload(
                    type = "textBlock",
                    label = displayName,
                    content = "Attached file ($displayName):\n\n$text"
                )
            )
        }

        throw IllegalArgumentException("Unsupported file type ($rawMime) for the selected model.")
    }

    private fun guessCodeMime(ext: String): String? = when (ext) {
        "txt", "log", "ini", "cfg", "conf", "toml", "yaml", "yml" -> "text/plain"
        "md", "markdown" -> "text/markdown"
        "json" -> "application/json"
        "csv" -> "text/csv"
        "xml" -> "text/xml"
        "html", "htm" -> "text/html"
        "css" -> "text/css"
        "js", "mjs", "cjs" -> "text/javascript"
        "ts", "tsx" -> "text/x-typescript"
        "py" -> "text/x-python"
        else -> null
    }

    private fun resolveCatalogModelId(modelId: String?, label: String?): String? {
        val catalog = models.value
        if (modelId != null && catalog.any { it.id == modelId }) return modelId
        if (!label.isNullOrBlank()) {
            val match = catalog.firstOrNull { it.label.equals(label.trim(), ignoreCase = true) }
            if (match != null) return match.id
        }
        return modelId
    }

    private fun modelForOutgoingMessage(conversationId: String): String? {
        _selectedModelId.value?.let { return resolveCatalogModelId(it, null) }
        val traj = trajectories.value[conversationId]
        val isNewChat = traj == null || traj.steps.isEmpty()
        return if (isNewChat) defaultModel.value else null
    }

    fun sendMessage(conversationId: String, text: String) {
        val trimmed = text.trim()
        val drafts = _draftAttachments.value
        if (trimmed.isEmpty() && drafts.isEmpty()) return

        val mediaList = drafts.mapNotNull { it.media }
        val contextList = drafts.mapNotNull { it.context }
        val traj = trajectories.value[conversationId]
        val modelToSend = modelForOutgoingMessage(conversationId)
        val curStatus = traj?.status
        val strategy = if (curStatus == "running" || curStatus == "waiting_for_approval") "when_idle" else null
        val execModel = orchestratorSettings.value?.settings?.orchestratorExecutorModel

        viewModelScope.launch {
            _isSending.value = true
            _actionError.value = null
            runCatching {
                bridge.sendMessage(
                    id = conversationId,
                    text = trimmed,
                    model = modelToSend,
                    deliveryStrategy = strategy,
                    orchestratorExecutorModel = execModel,
                    media = mediaList,
                    contextItems = contextList
                )
            }.onSuccess {
                _draftAttachments.value = emptyList()
            }.onFailure {
                _actionError.value = it.message
            }
            _isSending.value = false
        }
    }

    fun sendQueuedMessageNow(conversationId: String, stepIndex: Int, text: String? = null) {
        val modelToSend = modelForOutgoingMessage(conversationId)
        viewModelScope.launch {
            _isSending.value = true
            _actionError.value = null
            runCatching {
                bridge.sendQueuedMessageNow(
                    id = conversationId,
                    stepIndex = stepIndex,
                    text = text,
                    model = modelToSend
                )
            }.onFailure { _actionError.value = it.message }
            _isSending.value = false
        }
    }

    fun deleteQueuedMessage(conversationId: String, stepIndex: Int) {
        viewModelScope.launch {
            _isSending.value = true
            _actionError.value = null
            runCatching { bridge.deleteQueuedMessage(conversationId, stepIndex) }
                .onFailure { _actionError.value = it.message }
            _isSending.value = false
        }
    }

    fun submitApproval(conversationId: String, stepIndex: Int, approved: Boolean, kind: String?) {
        viewModelScope.launch {
            _isSending.value = true
            _actionError.value = null
            runCatching { bridge.sendApproval(conversationId, stepIndex, approved, kind) }
                .onFailure { _actionError.value = it.message }
            _isSending.value = false
        }
    }

    fun cancelActiveTurn(conversationId: String) {
        viewModelScope.launch {
            _actionError.value = null
            runCatching { bridge.cancelConversation(conversationId) }
                .onFailure { _actionError.value = it.message }
        }
    }

    fun clearActionError() {
        _actionError.value = null
        bridge.clearError()
    }

    fun toggleShowArchived() {
        _showArchived.value = !_showArchived.value
    }

    override fun onCleared() {
        super.onCleared()
        bridge.disconnectSocket()
    }

    companion object {
        private val TEXT_CODE_EXTENSIONS = setOf(
            "txt", "md", "markdown", "json", "yaml", "yml", "toml", "xml", "csv", "log",
            "kt", "kts", "java", "ts", "tsx", "js", "jsx", "mjs", "cjs",
            "py", "rb", "go", "rs", "c", "h", "cpp", "hpp", "cs", "sh", "ps1", "sql",
            "gradle", "properties", "gitignore", "env"
        )
    }
}
