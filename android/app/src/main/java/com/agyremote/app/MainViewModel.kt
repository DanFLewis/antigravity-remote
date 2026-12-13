package com.agyremote.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.agyremote.app.data.BridgeClient
import com.agyremote.app.data.SettingsStore
import com.agyremote.app.data.SocketConnectionState
import com.agyremote.app.model.BridgeStatus
import com.agyremote.app.model.ConversationSummary
import com.agyremote.app.model.NormalizedTrajectory
import com.agyremote.app.model.PairingPayload
import com.agyremote.app.model.UpdateInfo
import com.agyremote.app.notifications.AgentNotifier
import com.agyremote.app.updater.AppUpdater
import com.agyremote.app.updater.InstallLaunchResult
import com.agyremote.app.updater.UpdateUiState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val settings = SettingsStore(application)
    private val notifier = AgentNotifier(application)
    private val bridge = BridgeClient(viewModelScope)
    private val updater = AppUpdater(application)

    private val _pairing = MutableStateFlow(settings.getPairing())
    val pairing: StateFlow<PairingPayload?> = _pairing.asStateFlow()

    private val _selectedConversationId = MutableStateFlow<String?>(null)
    val selectedConversationId: StateFlow<String?> = _selectedConversationId.asStateFlow()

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

    val socketState: StateFlow<SocketConnectionState> = bridge.socketState
    val bridgeStatus: StateFlow<BridgeStatus?> = bridge.bridgeStatus
    val conversations: StateFlow<List<ConversationSummary>> = bridge.conversations
    val trajectories: StateFlow<Map<String, NormalizedTrajectory>> = bridge.trajectories
    val connectionError: StateFlow<String?> = bridge.errorBanner

    init {
        _pairing.value?.let { saved ->
            bridge.configure(saved)
            checkForAppUpdate(syncFromGitHub = false, silent = true)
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

    suspend fun testAndSavePairing(candidate: PairingPayload): Result<BridgeStatus> {
        val normalized = candidate.copy(
            url = candidate.url.trim().trimEnd('/'),
            token = candidate.token.trim(),
            hostName = candidate.hostName.ifBlank { "Windows Desktop" }
        )
        val result = bridge.testConnection(normalized)
        result.onSuccess { status ->
            val saved = normalized.copy(hostName = status.hostName.ifBlank { normalized.hostName })
            settings.savePairing(saved)
            _pairing.value = saved
            bridge.configure(saved)
            bridge.resyncActiveState()
            checkForAppUpdate(syncFromGitHub = false, silent = true)
        }
        return result
    }

    fun unpair() {
        bridge.disconnectSocket()
        settings.clearPairing()
        _selectedConversationId.value = null
        _pairing.value = null
        _updateState.value = UpdateUiState.Idle
    }

    fun selectConversation(id: String?) {
        _selectedConversationId.value = id
        bridge.watchConversation(id)
        if (id != null) {
            viewModelScope.launch {
                _isRefreshing.value = true
                runCatching { bridge.fetchTrajectory(id) }
                    .onFailure { _actionError.value = it.message }
                _isRefreshing.value = false
            }
        }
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

    fun sendMessage(conversationId: String, text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        viewModelScope.launch {
            _isSending.value = true
            _actionError.value = null
            runCatching { bridge.sendMessage(conversationId, trimmed) }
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
}
