package com.agyremote.app

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.agyremote.app.notifications.AgentNotifier
import com.agyremote.app.ui.ChatScreen
import com.agyremote.app.ui.ConversationListScreen
import com.agyremote.app.ui.PairingScreen
import com.agyremote.app.ui.theme.AntigravityRemoteTheme

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* Best-effort permission request for approval/completion notifications */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        handleDeepLinkIntent(intent)

        setContent {
            AntigravityRemoteTheme {
                val pairing by viewModel.pairing.collectAsState()
                val savedHosts by viewModel.savedHosts.collectAsState()
                val isAddingHost by viewModel.isAddingHost.collectAsState()
                val selectedId by viewModel.selectedConversationId.collectAsState()
                val socketState by viewModel.socketState.collectAsState()
                val bridgeStatus by viewModel.bridgeStatus.collectAsState()
                val conversations by viewModel.conversations.collectAsState()
                val trajectories by viewModel.trajectories.collectAsState()
                val isRefreshing by viewModel.isRefreshing.collectAsState()
                val isSending by viewModel.isSending.collectAsState()
                val actionError by viewModel.actionError.collectAsState()
                val connectionError by viewModel.connectionError.collectAsState()
                val showArchived by viewModel.showArchived.collectAsState()
                val updateState by viewModel.updateState.collectAsState()
                val models by viewModel.models.collectAsState()
                val defaultModel by viewModel.defaultModel.collectAsState()
                val selectedModelId by viewModel.selectedModelId.collectAsState()
                val permissionSettings by viewModel.permissionSettings.collectAsState()
                val orchestratorSettings by viewModel.orchestratorSettings.collectAsState()
                val usageSummary by viewModel.usageSummary.collectAsState()
                val contextCatalog by viewModel.contextCatalog.collectAsState()
                val isLoadingContext by viewModel.isLoadingContext.collectAsState()
                val slashCommands by viewModel.slashCommands.collectAsState()
                val draftAttachments by viewModel.draftAttachments.collectAsState()
                val parentConversationId by viewModel.parentConversationId.collectAsState()
                val fileViewerState by viewModel.fileViewerState.collectAsState()

                val combinedError = actionError ?: connectionError

                if (pairing == null || isAddingHost) {
                    BackHandler(enabled = pairing != null && isAddingHost) {
                        viewModel.cancelAddHost()
                    }
                    PairingScreen(
                        isAddingHost = pairing != null,
                        onCancel = if (pairing != null) ({ viewModel.cancelAddHost() }) else null,
                        onConnect = { candidate -> viewModel.testAndSavePairing(candidate) }
                    )
                } else if (selectedId == null) {
                    ConversationListScreen(
                        hostName = pairing!!.hostName,
                        activeHostUrl = pairing!!.url,
                        savedHosts = savedHosts,
                        socketState = socketState,
                        bridgeStatus = bridgeStatus,
                        conversations = conversations,
                        showArchived = showArchived,
                        permissionSettings = permissionSettings,
                        usageSummary = usageSummary,
                        updateState = updateState,
                        isRefreshing = isRefreshing,
                        errorText = combinedError,
                        onSelectConversation = { id -> viewModel.selectConversation(id) },
                        onCreateConversation = { viewModel.createNewConversation() },
                        onToggleShowArchived = { viewModel.toggleShowArchived() },
                        onChangePermissionPreset = { preset -> viewModel.updatePermissionPreset(preset) },
                        onRefreshUsage = { viewModel.refreshUsage() },
                        onRefresh = { viewModel.refreshNow() },
                        onRediscover = { viewModel.rediscoverLanguageServer() },
                        onCheckUpdate = { viewModel.checkForAppUpdate(syncFromGitHub = true) },
                        onDownloadUpdate = { info -> viewModel.downloadAndInstallUpdate(info) },
                        onRetryInstallUpdate = { viewModel.retryInstallDownloadedApk() },
                        onDismissUpdate = { viewModel.dismissUpdateBanner() },
                        onDismissError = { viewModel.clearError() },
                        onSwitchHost = { host -> viewModel.switchHost(host) },
                        onAddHost = { viewModel.startAddHost() },
                        onRemoveHost = { url -> viewModel.removeHost(url) },
                        onUnpair = { viewModel.unpair() }
                    )
                } else {
                    val activeId = selectedId!!
                    val activeTraj = trajectories[activeId]
                    val fallbackTitle = conversations.firstOrNull { it.id == activeId }?.title ?: "Desktop Chat"
                    val effectiveParentId = parentConversationId ?: activeTraj?.parentConversationId
                    val parentTitle = effectiveParentId?.let { pid ->
                        trajectories[pid]?.title
                            ?: conversations.firstOrNull { it.id == pid }?.title
                            ?: "Parent Chat"
                    }

                    BackHandler {
                        viewModel.navigateBack()
                    }

                    ChatScreen(
                        trajectory = activeTraj,
                        fallbackTitle = fallbackTitle,
                        parentConversationTitle = parentTitle,
                        fileViewerState = fileViewerState,
                        models = models,
                        defaultModelId = defaultModel,
                        selectedModelId = selectedModelId,
                        permissionSettings = permissionSettings,
                        orchestratorSettings = orchestratorSettings,
                        slashCommands = slashCommands,
                        contextCatalog = contextCatalog,
                        isLoadingContext = isLoadingContext,
                        draftAttachments = draftAttachments,
                        isRefreshing = isRefreshing,
                        isSending = isSending,
                        errorText = combinedError,
                        onBack = { viewModel.navigateBack() },
                        onRefresh = { viewModel.refreshNow() },
                        onRefreshSlashCommands = { viewModel.refreshSlashCommands(activeId) },
                        onOpenSubagent = { subId -> viewModel.openSubagent(subId) },
                        onOpenFile = { filePath, startLine, endLine ->
                            viewModel.openReferencedFile(filePath, startLine, endLine)
                        },
                        onLoadMoreFile = { filePath, startLine, endLine ->
                            viewModel.openReferencedFile(filePath, startLine, endLine)
                        },
                        onCloseFileViewer = { viewModel.closeFileViewer() },
                        onDismissError = { viewModel.clearError() },
                        onSelectModel = { modelId -> viewModel.selectModel(modelId) },
                        onUpdateOrchestratorSettings = { orchModel, execModel ->
                            viewModel.updateOrchestratorSettings(orchModel, execModel)
                        },
                        onChangePermissionPreset = { preset -> viewModel.updatePermissionPreset(preset) },
                        onLoadContextCatalog = { query -> viewModel.loadContextCatalog(activeId, query) },
                        onAttachLocalUri = { uri -> viewModel.attachLocalUri(uri) },
                        onAttachContextEntry = { entry -> viewModel.attachContextEntry(entry) },
                        onAttachTextSnippet = { label, content -> viewModel.attachTextSnippet(label, content) },
                        onRemoveDraftAttachment = { id -> viewModel.removeDraftAttachment(id) },
                        onSendMessage = { text -> viewModel.sendMessage(activeId, text) },
                        onSendQueuedNow = { stepIndex, text ->
                            viewModel.sendQueuedMessageNow(activeId, stepIndex, text)
                        },
                        onDeleteQueued = { stepIndex ->
                            viewModel.deleteQueuedMessage(activeId, stepIndex)
                        },
                        onApprove = { stepIndex, approved, kind ->
                            viewModel.submitApproval(activeId, stepIndex, approved, kind)
                        },
                        onCancel = { viewModel.cancelActiveTurn(activeId) }
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Automatically resync WebSocket + REST snapshot on screen unlock or app switch
        viewModel.onAppResumed()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLinkIntent(intent)
    }

    private fun handleDeepLinkIntent(intent: Intent?) {
        val convId = intent?.getStringExtra(AgentNotifier.EXTRA_CONVERSATION_ID)
        if (!convId.isNullOrBlank()) {
            viewModel.selectConversation(convId)
        }
    }
}
