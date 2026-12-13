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

                val combinedError = actionError ?: connectionError

                if (pairing == null) {
                    PairingScreen(
                        onConnect = { candidate -> viewModel.testAndSavePairing(candidate) }
                    )
                } else if (selectedId == null) {
                    ConversationListScreen(
                        hostName = pairing!!.hostName,
                        socketState = socketState,
                        bridgeStatus = bridgeStatus,
                        conversations = conversations,
                        showArchived = showArchived,
                        updateState = updateState,
                        isRefreshing = isRefreshing,
                        errorText = combinedError,
                        onSelectConversation = { id -> viewModel.selectConversation(id) },
                        onCreateConversation = { viewModel.createNewConversation() },
                        onToggleShowArchived = { viewModel.toggleShowArchived() },
                        onRefresh = { viewModel.refreshNow() },
                        onRediscover = { viewModel.rediscoverLanguageServer() },
                        onCheckUpdate = { viewModel.checkForAppUpdate(syncFromGitHub = true) },
                        onDownloadUpdate = { info -> viewModel.downloadAndInstallUpdate(info) },
                        onRetryInstallUpdate = { viewModel.retryInstallDownloadedApk() },
                        onDismissUpdate = { viewModel.dismissUpdateBanner() },
                        onUnpair = { viewModel.unpair() }
                    )
                } else {
                    val activeId = selectedId!!
                    val fallbackTitle = conversations.firstOrNull { it.id == activeId }?.title ?: "Desktop Chat"

                    BackHandler {
                        viewModel.selectConversation(null)
                    }

                    ChatScreen(
                        trajectory = trajectories[activeId],
                        fallbackTitle = fallbackTitle,
                        isRefreshing = isRefreshing,
                        isSending = isSending,
                        errorText = combinedError,
                        onBack = { viewModel.selectConversation(null) },
                        onRefresh = { viewModel.refreshNow() },
                        onSendMessage = { text -> viewModel.sendMessage(activeId, text) },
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
