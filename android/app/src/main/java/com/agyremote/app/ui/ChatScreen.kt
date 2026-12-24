package com.agyremote.app.ui

import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.InsertDriveFile
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.agyremote.app.FileViewerUiState
import com.agyremote.app.model.ContextCatalog
import com.agyremote.app.model.ContextCatalogEntry
import com.agyremote.app.model.DraftAttachment
import com.agyremote.app.model.FileContentResponse
import com.agyremote.app.model.ModelOption
import com.agyremote.app.model.NormalizedStep
import com.agyremote.app.model.NormalizedTrajectory
import com.agyremote.app.model.OrchestratorSettingsState
import com.agyremote.app.model.PendingApproval
import com.agyremote.app.model.PermissionSettingsState
import com.agyremote.app.model.QueuedMessage
import com.agyremote.app.model.ReferencedFile
import com.agyremote.app.model.SlashCommandOption
import com.agyremote.app.model.SubagentRunSummary
import java.time.Duration
import java.time.Instant

private sealed interface ChatTimelineItem {
    val itemKey: String

    data class SingleStep(
        override val itemKey: String,
        val step: NormalizedStep
    ) : ChatTimelineItem

    data class ActivityGroup(
        override val itemKey: String,
        val steps: List<NormalizedStep>,
        val isLive: Boolean
    ) : ChatTimelineItem
}

private sealed interface SubGroupItem {
    data class Single(val step: NormalizedStep) : SubGroupItem
    data class Batch(val kind: String, val steps: List<NormalizedStep>) : SubGroupItem
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    trajectory: NormalizedTrajectory?,
    fallbackTitle: String,
    parentConversationTitle: String?,
    fileViewerState: FileViewerUiState,
    models: List<ModelOption>,
    defaultModelId: String?,
    selectedModelId: String?,
    permissionSettings: PermissionSettingsState?,
    orchestratorSettings: OrchestratorSettingsState?,
    slashCommands: List<SlashCommandOption>,
    contextCatalog: ContextCatalog?,
    isLoadingContext: Boolean,
    draftAttachments: List<DraftAttachment>,
    isRefreshing: Boolean,
    isSending: Boolean,
    errorText: String?,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onRefreshSlashCommands: () -> Unit,
    onOpenSubagent: (String) -> Unit,
    onOpenFile: (path: String, startLine: Int?, endLine: Int?) -> Unit,
    onLoadMoreFile: (path: String, startLine: Int?, endLine: Int?) -> Unit,
    onCloseFileViewer: () -> Unit,
    onDismissError: () -> Unit,
    onSelectModel: (String?) -> Unit,
    onUpdateOrchestratorSettings: (orchestratorModel: String?, orchestratorExecutorModel: String?) -> Unit,
    onChangePermissionPreset: (String) -> Unit,
    onLoadContextCatalog: (String) -> Unit,
    onAttachLocalUri: (Uri) -> Unit,
    onAttachContextEntry: (ContextCatalogEntry) -> Unit,
    onAttachTextSnippet: (String, String) -> Unit,
    onRemoveDraftAttachment: (String) -> Unit,
    onSendMessage: (String) -> Unit,
    onSendQueuedNow: (stepIndex: Int, text: String?) -> Unit,
    onDeleteQueued: (stepIndex: Int) -> Unit,
    onApprove: (stepIndex: Int, approved: Boolean, kind: String?) -> Unit,
    onCancel: () -> Unit
) {
    val listState = rememberLazyListState()
    var draft by remember { mutableStateOf(TextFieldValue("")) }
    var showSlashMenuManual by remember { mutableStateOf(false) }
    var showAttachmentSheet by remember { mutableStateOf(false) }
    var showModelSheet by remember { mutableStateOf(false) }
    var showPermissionSheet by remember { mutableStateOf(false) }
    var showSubagentsSheet by remember { mutableStateOf(false) }
    var showFilesSheet by remember { mutableStateOf(false) }
    val expandedKeys = remember(trajectory?.id) { mutableStateMapOf<String, Boolean>() }

    val steps = trajectory?.steps.orEmpty()
    val subagents = trajectory?.subagents.orEmpty()
    val referencedFiles = trajectory?.referencedFiles.orEmpty()
    val runningSubagentCount = subagents.count { it.status == "running" || it.status == "waiting_for_approval" }
    val queuedMessages = trajectory?.queuedMessages.orEmpty()
    val status = trajectory?.status ?: "idle"
    val pendingApproval = trajectory?.pendingApproval
    val timeline = remember(steps, status) { buildTimelineItems(steps, status == "running") }

    val openDocumentLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            onAttachLocalUri(uri)
            showAttachmentSheet = false
        }
    }

    val pickMediaLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            onAttachLocalUri(uri)
            showAttachmentSheet = false
        }
    }

    val activeModelObj = remember(models, selectedModelId, trajectory?.activeModel, trajectory?.activeModelLabel, defaultModelId) {
        val targetId = selectedModelId ?: trajectory?.activeModel ?: defaultModelId
        models.firstOrNull { it.id == targetId }
            ?: trajectory?.activeModelLabel?.let { label ->
                models.firstOrNull { it.label.equals(label.trim(), ignoreCase = true) }
            }
    }
    val modelDisplayLabel = activeModelObj?.label
        ?: trajectory?.activeModelLabel
        ?: "Model"

    val activePresetLabel = shortPresetLabel(permissionSettings?.globalPreset)
    val chatKey = trajectory?.id ?: fallbackTitle
    var didInitialScroll by remember(chatKey) { mutableStateOf(false) }

    LaunchedEffect(chatKey, timeline.size) {
        if (timeline.isNotEmpty()) {
            if (!didInitialScroll) {
                didInitialScroll = true
                listState.scrollToItem(timeline.lastIndex)
            } else {
                val lastVisible = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
                val nearBottom = !listState.canScrollForward || lastVisible >= (timeline.lastIndex - 2)
                if (nearBottom) {
                    listState.animateScrollToItem(timeline.lastIndex)
                }
            }
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            Column {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.background
                    ),
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                    title = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            StatusDot(status = status)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = trajectory?.title ?: fallbackTitle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                style = MaterialTheme.typography.titleMedium
                            )
                        }
                    },
                    actions = {
                        if (subagents.isNotEmpty()) {
                            Surface(
                                color = if (runningSubagentCount > 0) {
                                    MaterialTheme.colorScheme.primaryContainer
                                } else {
                                    MaterialTheme.colorScheme.surfaceVariant
                                },
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .padding(end = 4.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { showSubagentsSheet = true }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp)
                                ) {
                                    if (runningSubagentCount > 0) {
                                        StatusDot(status = "running")
                                        Spacer(Modifier.width(4.dp))
                                    } else {
                                        Icon(
                                            Icons.Default.AutoAwesome,
                                            contentDescription = "Subagents",
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(13.dp)
                                        )
                                        Spacer(Modifier.width(3.dp))
                                    }
                                    Text(
                                        text = "${subagents.size}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                            }
                        }
                        if (referencedFiles.isNotEmpty()) {
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .padding(end = 4.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { showFilesSheet = true }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp)
                                ) {
                                    Icon(
                                        Icons.Default.Description,
                                        contentDescription = "Referenced files",
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(13.dp)
                                    )
                                    Spacer(Modifier.width(3.dp))
                                    Text(
                                        text = "${referencedFiles.size}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                            }
                        }
                        if (permissionSettings != null) {
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { showPermissionSheet = true }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                ) {
                                    Icon(
                                        Icons.Default.Shield,
                                        contentDescription = "Permissions",
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(13.dp)
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text(
                                        text = activePresetLabel,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                            }
                        }
                        if (status == "running") {
                            IconButton(onClick = onCancel) {
                                Icon(
                                    Icons.Default.Stop,
                                    contentDescription = "Stop Agent",
                                    tint = MaterialTheme.colorScheme.error
                                )
                            }
                        }
                        IconButton(onClick = onRefresh) {
                            Icon(Icons.Default.Refresh, contentDescription = "Resync Chat")
                        }
                    }
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        },
        bottomBar = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.background)
                    .navigationBarsPadding()
                    .imePadding()
            ) {
                if (pendingApproval != null) {
                    StickyApprovalBar(
                        approval = pendingApproval,
                        disabled = isSending,
                        onApprove = {
                            onApprove(pendingApproval.stepIndex, true, pendingApproval.kind)
                        },
                        onDeny = {
                            onApprove(pendingApproval.stepIndex, false, pendingApproval.kind)
                        }
                    )
                }

                if (queuedMessages.isNotEmpty()) {
                    QueuedMessagesBanner(
                        queuedMessages = queuedMessages,
                        disabled = isSending,
                        onSendNow = { msg -> onSendQueuedNow(msg.stepIndex, msg.text) },
                        onEdit = { msg ->
                            onDeleteQueued(msg.stepIndex)
                            if (msg.text.isNotBlank()) {
                                draft = TextFieldValue(msg.text, TextRange(msg.text.length))
                            }
                        },
                        onDelete = { msg -> onDeleteQueued(msg.stepIndex) }
                    )
                }

                if (draftAttachments.isNotEmpty()) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 14.dp, vertical = 4.dp)
                    ) {
                        for (item in draftAttachments) {
                            InputChip(
                                selected = true,
                                onClick = { onRemoveDraftAttachment(item.id) },
                                label = {
                                    Text(
                                        text = item.label,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        style = MaterialTheme.typography.labelSmall
                                    )
                                },
                                trailingIcon = {
                                    Icon(
                                        Icons.Default.Close,
                                        contentDescription = "Remove attachment",
                                        modifier = Modifier.size(14.dp)
                                    )
                                }
                            )
                        }
                    }
                }

                val activeSlash = remember(draft.text, draft.selection) {
                    findActiveSlashQuery(draft.text, draft.selection.end)
                }
                val filteredSlashCommands = remember(slashCommands, activeSlash, showSlashMenuManual) {
                    if (activeSlash == null && !showSlashMenuManual) {
                        emptyList()
                    } else {
                        filterSlashCommands(slashCommands, activeSlash?.second.orEmpty())
                    }
                }
                if (filteredSlashCommands.isNotEmpty()) {
                    SlashCommandMenuPopup(
                        commands = filteredSlashCommands,
                        onSelect = { cmd ->
                            draft = applySlashCommandToDraft(draft, cmd.name, activeSlash?.first)
                            showSlashMenuManual = false
                        },
                        onDismiss = { showSlashMenuManual = false }
                    )
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                ) {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(20.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 10.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 24.dp, max = 120.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (draft.text.isEmpty()) {
                                    Text(
                                        text = if (status == "running" || status == "waiting_for_approval") {
                                            "Queue follow-up message..."
                                        } else {
                                            "Ask Antigravity... (type / for commands)"
                                        },
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                BasicTextField(
                                    value = draft,
                                    onValueChange = { next ->
                                        draft = next
                                        if (findActiveSlashQuery(next.text, next.selection.end) != null) {
                                            showSlashMenuManual = false
                                        }
                                    },
                                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                                        color = MaterialTheme.colorScheme.onSurface
                                    ),
                                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                                    maxLines = 5,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            Spacer(Modifier.height(10.dp))

                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Surface(
                                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f),
                                        shape = CircleShape,
                                        modifier = Modifier
                                            .size(30.dp)
                                            .clip(CircleShape)
                                            .clickable {
                                                onLoadContextCatalog("")
                                                showAttachmentSheet = true
                                            }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                Icons.Default.Add,
                                                contentDescription = "Attach file or context",
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }

                                    Surface(
                                        color = if (showSlashMenuManual || activeSlash != null) {
                                            MaterialTheme.colorScheme.primaryContainer
                                        } else {
                                            MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f)
                                        },
                                        shape = CircleShape,
                                        modifier = Modifier
                                            .size(30.dp)
                                            .clip(CircleShape)
                                            .clickable {
                                                val opening = !showSlashMenuManual
                                                showSlashMenuManual = opening
                                                if (opening && slashCommands.isEmpty()) {
                                                    onRefreshSlashCommands()
                                                }
                                            }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Text(
                                                text = "/",
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Bold,
                                                style = MaterialTheme.typography.labelLarge,
                                                color = if (showSlashMenuManual || activeSlash != null) {
                                                    MaterialTheme.colorScheme.primary
                                                } else {
                                                    MaterialTheme.colorScheme.onSurfaceVariant
                                                }
                                            )
                                        }
                                    }

                                    Surface(
                                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f),
                                        shape = RoundedCornerShape(999.dp),
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(999.dp))
                                            .clickable(enabled = models.isNotEmpty()) {
                                                showModelSheet = true
                                            }
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                        ) {
                                            Icon(
                                                Icons.Default.AutoAwesome,
                                                contentDescription = null,
                                                tint = MaterialTheme.colorScheme.primary,
                                                modifier = Modifier.size(12.dp)
                                            )
                                            Spacer(Modifier.width(5.dp))
                                            Text(
                                                text = modelDisplayLabel,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurface,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Spacer(Modifier.width(2.dp))
                                            Icon(
                                                Icons.Default.ExpandMore,
                                                contentDescription = "Change model",
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                    }
                                }

                                Spacer(Modifier.width(8.dp))

                                val canSend = (draft.text.isNotBlank() || draftAttachments.isNotEmpty()) && !isSending
                                Surface(
                                    color = if (canSend) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.surfaceVariant
                                    },
                                    shape = CircleShape,
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .clickable(enabled = canSend) {
                                            val text = draft.text.trim()
                                            if (text.isNotEmpty() || draftAttachments.isNotEmpty()) {
                                                draft = TextFieldValue("")
                                                showSlashMenuManual = false
                                                onSendMessage(text)
                                            }
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        if (isSending) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(16.dp),
                                                strokeWidth = 2.dp
                                            )
                                        } else {
                                            Icon(
                                                Icons.AutoMirrored.Filled.Send,
                                                contentDescription = "Send",
                                                tint = if (canSend) {
                                                    MaterialTheme.colorScheme.onPrimary
                                                } else {
                                                    MaterialTheme.colorScheme.onSurfaceVariant
                                                },
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = onRefresh,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (parentConversationTitle != null) {
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Icon(
                                Icons.Default.AutoAwesome,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "Subagent" +
                                    (trajectory?.subagentRole?.let { " • $it" } ?: "") +
                                    (trajectory?.subagentType?.let { " ($it)" } ?: ""),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(
                                onClick = onBack,
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                modifier = Modifier.height(26.dp)
                            ) {
                                Text(
                                    text = "← $parentConversationTitle",
                                    style = MaterialTheme.typography.labelSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }

                if (!errorText.isNullOrBlank()) {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 16.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = errorText,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = onDismissError,
                                modifier = Modifier.size(32.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = "Dismiss error",
                                    tint = MaterialTheme.colorScheme.onErrorContainer,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }
                }

                if (timeline.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(32.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (isRefreshing) "Loading conversation..." else "Send a message to start.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else {
                    LazyColumn(
                        state = listState,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier.fillMaxSize()
                    ) {
                        items(timeline, key = { it.itemKey }) { item ->
                            when (item) {
                                is ChatTimelineItem.SingleStep -> StepCard(
                                    step = item.step,
                                    expandedKeys = expandedKeys,
                                    parentGroupKey = null,
                                    onOpenSubagent = onOpenSubagent,
                                    onOpenFile = onOpenFile
                                )
                                is ChatTimelineItem.ActivityGroup -> WorkedActivityGroup(
                                    group = item,
                                    expandedKeys = expandedKeys,
                                    onOpenSubagent = onOpenSubagent,
                                    onOpenFile = onOpenFile
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAttachmentSheet) {
        AttachmentContextSheet(
            catalog = contextCatalog,
            isLoading = isLoadingContext,
            onDismiss = { showAttachmentSheet = false },
            onPickFile = { openDocumentLauncher.launch(arrayOf("*/*")) },
            onPickMedia = {
                pickMediaLauncher.launch(
                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)
                )
            },
            onSearch = onLoadContextCatalog,
            onSelectEntry = { entry ->
                onAttachContextEntry(entry)
                showAttachmentSheet = false
            },
            onAddSnippet = { label, content ->
                onAttachTextSnippet(label, content)
                showAttachmentSheet = false
            }
        )
    }

    if (showModelSheet) {
        ModelPickerSheet(
            models = models,
            selectedModelId = activeModelObj?.id ?: selectedModelId ?: trajectory?.activeModel ?: defaultModelId,
            orchestratorSettings = orchestratorSettings,
            onUpdateOrchestratorSettings = onUpdateOrchestratorSettings,
            onSelect = { modelId ->
                onSelectModel(modelId)
                showModelSheet = false
            },
            onDismiss = { showModelSheet = false }
        )
    }

    if (showPermissionSheet && permissionSettings != null) {
        PermissionPickerSheet(
            settings = permissionSettings,
            onSelectPreset = { presetId ->
                onChangePermissionPreset(presetId)
                showPermissionSheet = false
            },
            onDismiss = { showPermissionSheet = false }
        )
    }

    if (showSubagentsSheet) {
        SubagentsSheet(
            subagents = subagents,
            onSelectSubagent = { subId ->
                showSubagentsSheet = false
                onOpenSubagent(subId)
            },
            onDismiss = { showSubagentsSheet = false }
        )
    }

    if (showFilesSheet) {
        ReferencedFilesSheet(
            files = referencedFiles,
            onSelectFile = { file ->
                showFilesSheet = false
                onOpenFile(file.path, file.startLine, file.endLine)
            },
            onDismiss = { showFilesSheet = false }
        )
    }

    if (fileViewerState !is FileViewerUiState.Closed) {
        FileViewerSheet(
            state = fileViewerState,
            onLoadMore = onLoadMoreFile,
            onOpenFile = { link -> onOpenFile(link, null, null) },
            onOpenConversation = onOpenSubagent,
            onDismiss = onCloseFileViewer
        )
    }
}

private fun buildTimelineItems(
    steps: List<NormalizedStep>,
    isChatRunning: Boolean
): List<ChatTimelineItem> {
    val result = mutableListOf<ChatTimelineItem>()
    val activityBuffer = mutableListOf<NormalizedStep>()

    fun flushActivity(isLast: Boolean) {
        if (activityBuffer.isEmpty()) return
        val copy = activityBuffer.toList()
        val firstIdx = copy.first().index
        result.add(
            ChatTimelineItem.ActivityGroup(
                itemKey = "group:$firstIdx",
                steps = copy,
                isLive = isLast && isChatRunning
            )
        )
        activityBuffer.clear()
    }

    steps.forEachIndexed { idx, step ->
        when (step.kind) {
            "user" -> {
                flushActivity(isLast = false)
                result.add(ChatTimelineItem.SingleStep("step:${step.index}:user", step))
            }

            "subagent" -> {
                flushActivity(isLast = false)
                result.add(ChatTimelineItem.SingleStep("step:${step.index}:subagent", step))
            }

            "assistant" -> {
                if (!step.thinking.isNullOrBlank()) {
                    activityBuffer.add(
                        step.copy(
                            kind = "thinking",
                            content = step.thinking,
                            title = "Thought"
                        )
                    )
                }
                if (step.content.isNotBlank()) {
                    flushActivity(isLast = false)
                    result.add(
                        ChatTimelineItem.SingleStep(
                            "step:${step.index}:assistant",
                            step.copy(thinking = null)
                        )
                    )
                }
            }

            else -> {
                activityBuffer.add(step)
            }
        }

        if (idx == steps.lastIndex) {
            flushActivity(isLast = true)
        }
    }

    return result
}

private fun subGroupActivity(steps: List<NormalizedStep>): List<SubGroupItem> {
    val result = mutableListOf<SubGroupItem>()
    var i = 0
    while (i < steps.size) {
        val cur = steps[i]
        val batchKind = when {
            cur.kind == "command" -> "command"
            cur.kind == "file_diff" -> "file_diff"
            cur.kind == "tool_call" && cur.title?.startsWith("Read ", ignoreCase = true) == true -> "read"
            else -> null
        }

        if (batchKind != null) {
            val batch = mutableListOf(cur)
            var j = i + 1
            while (j < steps.size) {
                val next = steps[j]
                val matches = when (batchKind) {
                    "command" -> next.kind == "command"
                    "file_diff" -> next.kind == "file_diff"
                    "read" -> next.kind == "tool_call" && next.title?.startsWith("Read ", ignoreCase = true) == true
                    else -> false
                }
                if (!matches) break
                batch.add(next)
                j++
            }
            if (batch.size > 1) {
                result.add(SubGroupItem.Batch(batchKind, batch))
            } else {
                result.add(SubGroupItem.Single(cur))
            }
            i = j
        } else {
            result.add(SubGroupItem.Single(cur))
            i++
        }
    }
    return result
}

private fun formatDurationLabel(steps: List<NormalizedStep>, isLive: Boolean): String {
    if (isLive) return "Working"
    val start = steps.firstNotNullOfOrNull { parseInstantOrNull(it.timestamp) }
    val end = steps.asReversed().firstNotNullOfOrNull { parseInstantOrNull(it.timestamp) }
    if (start != null && end != null) {
        val secs = Duration.between(start, end).seconds.coerceAtLeast(0)
        return when {
            secs < 1 -> "Worked"
            secs < 60 -> "Worked for ${secs}s"
            else -> "Worked for ${secs / 60}m ${secs % 60}s"
        }
    }
    return "Worked"
}

private fun parseInstantOrNull(raw: String?): Instant? =
    raw?.let { runCatching { Instant.parse(it) }.getOrNull() }

private fun summarizeActivity(steps: List<NormalizedStep>): String {
    val thoughts = steps.count { it.kind == "thinking" }
    val commands = steps.count { it.kind == "command" }
    val edits = steps.count { it.kind == "file_diff" }
    val reads = steps.count { it.kind == "tool_call" && it.title?.startsWith("Read ", ignoreCase = true) == true }
    val otherTools = steps.count { it.kind == "tool_call" && it.title?.startsWith("Read ", ignoreCase = true) != true }

    val parts = mutableListOf<String>()
    if (thoughts > 0) parts.add(if (thoughts == 1) "Thought" else "$thoughts thoughts")
    if (reads > 0) parts.add("Read $reads ${if (reads == 1) "file" else "files"}")
    if (commands > 0) parts.add("Executed $commands ${if (commands == 1) "command" else "commands"}")
    if (edits > 0) parts.add("Edited $edits ${if (edits == 1) "file" else "files"}")
    if (otherTools > 0) parts.add("$otherTools ${if (otherTools == 1) "tool" else "tools"}")
    return parts.joinToString(" • ").ifBlank { "${steps.size} steps" }
}

@Composable
private fun WorkedActivityGroup(
    group: ChatTimelineItem.ActivityGroup,
    expandedKeys: SnapshotStateMap<String, Boolean>,
    onOpenSubagent: (String) -> Unit,
    onOpenFile: (path: String, startLine: Int?, endLine: Int?) -> Unit
) {
    // Keep user-toggled expansion stable even as new steps or subheadings arrive
    val expanded = expandedKeys[group.itemKey] ?: group.isLive
    val headerTitle = remember(group.steps, group.isLive) {
        formatDurationLabel(group.steps, group.isLive)
    }
    val summary = remember(group.steps) { summarizeActivity(group.steps) }
    val subItems = remember(group.steps) { subGroupActivity(group.steps) }

    // If it's a single simple step (e.g. a single Thought or single Command), render directly without double nesting
    if (group.steps.size == 1 && !group.isLive) {
        StepCard(
            step = group.steps.first(),
            expandedKeys = expandedKeys,
            parentGroupKey = null,
            onOpenSubagent = onOpenSubagent,
            onOpenFile = onOpenFile
        )
        return
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .clickable { expandedKeys[group.itemKey] = !expanded }
                .padding(horizontal = 4.dp, vertical = 5.dp)
        ) {
            Icon(
                imageVector = if (expanded) Icons.Default.ExpandMore else Icons.Default.ChevronRight,
                contentDescription = if (expanded) "Collapse" else "Expand",
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(16.dp)
            )
            Spacer(Modifier.width(4.dp))
            if (group.isLive) {
                CircularProgressIndicator(
                    modifier = Modifier.size(13.dp),
                    strokeWidth = 1.8.dp
                )
                Spacer(Modifier.width(6.dp))
            }
            Text(
                text = headerTitle,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = summary,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
        }

        AnimatedVisibility(visible = expanded) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .padding(start = 11.dp, top = 2.dp, bottom = 6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .width(2.dp)
                        .fillMaxHeight()
                        .background(MaterialTheme.colorScheme.outlineVariant)
                )
                Spacer(Modifier.width(10.dp))
                Column(
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    for (sub in subItems) {
                        when (sub) {
                            is SubGroupItem.Single -> key("step:${sub.step.index}") {
                                StepCard(
                                    step = sub.step,
                                    expandedKeys = expandedKeys,
                                    parentGroupKey = group.itemKey,
                                    onOpenSubagent = onOpenSubagent,
                                    onOpenFile = onOpenFile
                                )
                            }
                            is SubGroupItem.Batch -> key("batch:${sub.kind}:${sub.steps.first().index}") {
                                ActivitySubBatch(
                                    batch = sub,
                                    groupKey = group.itemKey,
                                    expandedKeys = expandedKeys,
                                    onOpenSubagent = onOpenSubagent,
                                    onOpenFile = onOpenFile
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ActivitySubBatch(
    batch: SubGroupItem.Batch,
    groupKey: String,
    expandedKeys: SnapshotStateMap<String, Boolean>,
    onOpenSubagent: (String) -> Unit,
    onOpenFile: (path: String, startLine: Int?, endLine: Int?) -> Unit
) {
    val label = when (batch.kind) {
        "command" -> "Executed ${batch.steps.size} commands"
        "read" -> "Read ${batch.steps.size} files"
        "file_diff" -> "Edited ${batch.steps.size} files"
        else -> "${batch.steps.size} actions"
    }
    val icon = when (batch.kind) {
        "command" -> Icons.Default.Terminal
        "read" -> Icons.Default.Description
        "file_diff" -> Icons.Default.Edit
        else -> Icons.Default.Build
    }
    val totalAdds = if (batch.kind == "file_diff") batch.steps.sumOf { it.diffAdditions ?: 0 } else null
    val totalDels = if (batch.kind == "file_diff") batch.steps.sumOf { it.diffDeletions ?: 0 } else null
    val batchKey = "batch:${batch.kind}:${batch.steps.first().index}"
    val isBatchExpanded = expandedKeys[batchKey] ?: false

    DisclosureSection(
        icon = {
            Icon(
                icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(15.dp)
            )
        },
        title = label,
        additions = totalAdds,
        deletions = totalDels,
        hasContent = true,
        expanded = isBatchExpanded,
        onToggle = {
            val next = !isBatchExpanded
            expandedKeys[batchKey] = next
            if (next) expandedKeys[groupKey] = true
        }
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            for (step in batch.steps) {
                key("step:${step.index}") {
                    StepCard(
                        step = step,
                        expandedKeys = expandedKeys,
                        parentGroupKey = groupKey,
                        onOpenSubagent = onOpenSubagent,
                        onOpenFile = onOpenFile
                    )
                }
            }
        }
    }
}

@Composable
private fun QueuedMessagesBanner(
    queuedMessages: List<QueuedMessage>,
    disabled: Boolean,
    onSendNow: (QueuedMessage) -> Unit,
    onEdit: (QueuedMessage) -> Unit,
    onDelete: (QueuedMessage) -> Unit
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp)
    ) {
        for (queued in queuedMessages) {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Default.Schedule,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "Message queued • Sends after current work finishes",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    if (queued.text.isNotBlank()) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = queued.text,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    if (queued.attachments.isNotEmpty()) {
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "Attachments: ${queued.attachments.joinToString(", ")}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        OutlinedButton(
                            onClick = { onEdit(queued) },
                            enabled = !disabled,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp)
                        ) {
                            Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Edit", style = MaterialTheme.typography.labelSmall)
                        }
                        OutlinedButton(
                            onClick = { onDelete(queued) },
                            enabled = !disabled,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp)
                        ) {
                            Icon(Icons.Default.Delete, contentDescription = null, modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Delete", style = MaterialTheme.typography.labelSmall)
                        }
                        Spacer(Modifier.weight(1f))
                        Button(
                            onClick = { onSendNow(queued) },
                            enabled = !disabled,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp)
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Send, contentDescription = null, modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Send Now", style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StickyApprovalBar(
    approval: PendingApproval,
    disabled: Boolean,
    onApprove: () -> Unit,
    onDeny: () -> Unit
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.tertiary),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(
                text = approval.title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.tertiary
            )
            if (approval.description.isNotBlank()) {
                Spacer(Modifier.height(2.dp))
                Text(
                    text = approval.description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (!approval.commandLine.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                Surface(
                    color = MaterialTheme.colorScheme.background,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = approval.commandLine,
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier
                            .horizontalScroll(rememberScrollState())
                            .padding(8.dp)
                    )
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedButton(
                    onClick = onDeny,
                    enabled = !disabled,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Deny")
                }
                Button(
                    onClick = onApprove,
                    enabled = !disabled,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.secondary,
                        contentColor = MaterialTheme.colorScheme.onSecondary
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Approve")
                }
            }
        }
    }
}

@Composable
private fun StepCard(
    step: NormalizedStep,
    expandedKeys: SnapshotStateMap<String, Boolean>,
    parentGroupKey: String?,
    onOpenSubagent: (String) -> Unit,
    onOpenFile: (path: String, startLine: Int?, endLine: Int?) -> Unit
) {
    val stepKey = "step:${step.index}"
    val isStepExpanded = expandedKeys[stepKey] ?: false
    val toggleStep = {
        val next = !isStepExpanded
        expandedKeys[stepKey] = next
        if (next && parentGroupKey != null) {
            expandedKeys[parentGroupKey] = true
        }
    }

    when (step.kind) {
        "user" -> {
            Column(
                horizontalAlignment = Alignment.End,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp, bottom = 6.dp)
            ) {
                if (step.attachments.isNotEmpty()) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier
                            .horizontalScroll(rememberScrollState())
                            .padding(bottom = 4.dp)
                    ) {
                        for (att in step.attachments) {
                            Surface(
                                color = MaterialTheme.colorScheme.surface,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                ) {
                                    Icon(
                                        Icons.Default.AttachFile,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(12.dp)
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text(
                                        text = att,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }
                    }
                }
                if (step.content.isNotBlank()) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(18.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth(0.86f)
                    ) {
                        SelectionContainer {
                            Text(
                                text = step.content,
                                color = MaterialTheme.colorScheme.onSurface,
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                            )
                        }
                    }
                }
            }
        }

        "assistant" -> {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp, horizontal = 4.dp)
            ) {
                if (step.content.isNotBlank()) {
                    MarkdownBody(
                        text = step.content,
                        onOpenFile = { href -> onOpenFile(href, null, null) },
                        onOpenConversation = onOpenSubagent
                    )
                }
            }
        }

        "thinking" -> {
            val thinkingText = (step.thinking ?: step.content).trim()
            DisclosureSection(
                icon = {
                    Icon(
                        Icons.Default.AutoAwesome,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(15.dp)
                    )
                },
                title = "Thought",
                hasContent = thinkingText.isNotBlank(),
                expanded = isStepExpanded,
                onToggle = toggleStep
            ) {
                MarkdownBody(
                    text = thinkingText,
                    baseColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    onOpenFile = { href -> onOpenFile(href, null, null) },
                    onOpenConversation = onOpenSubagent
                )
            }
        }

        "command" -> {
            val cmdLine = step.commandLine?.trim().orEmpty()
            val cmdOut = step.commandOutput?.trim().orEmpty()
            val title = step.title?.takeIf { it.isNotBlank() } ?: "Run command"
            val preview = cmdLine.takeIf { it.isNotBlank() && it != title }

            DisclosureSection(
                icon = {
                    Icon(
                        Icons.Default.Terminal,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(15.dp)
                    )
                },
                title = title,
                preview = preview,
                hasContent = cmdLine.isNotBlank() || cmdOut.isNotBlank() || step.content.isNotBlank(),
                expanded = isStepExpanded,
                onToggle = toggleStep
            ) {
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    SelectionContainer {
                        Column(
                            modifier = Modifier
                                .horizontalScroll(rememberScrollState())
                                .padding(10.dp)
                        ) {
                            if (cmdLine.isNotBlank()) {
                                Text(
                                    text = "$ $cmdLine",
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                            if (cmdOut.isNotBlank()) {
                                if (cmdLine.isNotBlank()) {
                                    Spacer(Modifier.height(6.dp))
                                }
                                Text(
                                    text = cmdOut,
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                            } else if (cmdLine.isBlank() && step.content.isNotBlank()) {
                                Text(
                                    text = step.content,
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                            }
                        }
                    }
                }
            }
        }

        "subagent" -> {
            val subId = step.subagentId
            val subRole = step.subagentRole ?: step.title ?: "Subagent"
            val subType = step.subagentType ?: "subagent"
            val subStatus = step.subagentStatus ?: "idle"
            val subSteps = step.subagentStepCount ?: 0

            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(
                    1.dp,
                    if (subStatus == "running") MaterialTheme.colorScheme.primary.copy(alpha = 0.6f)
                    else MaterialTheme.colorScheme.outlineVariant
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(enabled = !subId.isNullOrBlank()) {
                        if (!subId.isNullOrBlank()) onOpenSubagent(subId)
                    }
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        StatusDot(status = subStatus)
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = subRole,
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(6.dp)
                        ) {
                            Text(
                                text = subType,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                    if (step.content.isNotBlank()) {
                        Text(
                            text = step.content,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = buildString {
                                append(if (subStatus == "running") "Running" else if (subStatus == "waiting_for_approval") "Waiting for approval" else "Completed")
                                if (subSteps > 0) append(" • $subSteps steps")
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (!subId.isNullOrBlank()) {
                            Text(
                                text = "Follow →",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }
                }
            }
        }

        "file_diff" -> {
            val diffText = (step.diff?.takeIf { it.isNotBlank() } ?: step.content).trim()
            val label = step.title?.takeIf { it.isNotBlank() } ?: step.filePath ?: "File edit"
            val pathPreview = step.filePath?.takeIf { it.isNotBlank() && it != label }

            DisclosureSection(
                icon = {
                    Icon(
                        Icons.Default.Edit,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(15.dp)
                    )
                },
                title = label,
                preview = pathPreview,
                additions = step.diffAdditions,
                deletions = step.diffDeletions,
                hasContent = diffText.isNotBlank() || !step.filePath.isNullOrBlank(),
                expanded = isStepExpanded,
                onToggle = toggleStep
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (!step.filePath.isNullOrBlank()) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = step.filePath,
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(
                                onClick = { onOpenFile(step.filePath, step.startLine, step.endLine) },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                modifier = Modifier.height(26.dp)
                            ) {
                                Text("View file", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                    if (diffText.isNotBlank()) {
                        DiffBlock(diffText = diffText)
                    }
                }
            }
        }

        else -> {
            val label = step.title?.takeIf { it.isNotBlank() } ?: step.kind
            val isRead = label.startsWith("Read ", ignoreCase = true)
            DisclosureSection(
                icon = {
                    Icon(
                        if (isRead) Icons.Default.Description else Icons.Default.Build,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(15.dp)
                    )
                },
                title = label,
                preview = step.content.takeIf { it.isNotBlank() },
                hasContent = step.content.isNotBlank() || !step.filePath.isNullOrBlank(),
                expanded = isStepExpanded,
                onToggle = toggleStep
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (!step.filePath.isNullOrBlank()) {
                        TextButton(
                            onClick = { onOpenFile(step.filePath, step.startLine, step.endLine) },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text("View file", style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    SelectionContainer {
                        Text(
                            text = step.content,
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DisclosureSection(
    icon: @Composable () -> Unit,
    title: String,
    preview: String? = null,
    additions: Int? = null,
    deletions: Int? = null,
    hasContent: Boolean,
    expanded: Boolean,
    onToggle: () -> Unit,
    content: @Composable () -> Unit
) {

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .clickable(enabled = hasContent) { onToggle() }
                .padding(horizontal = 4.dp, vertical = 5.dp)
        ) {
            Icon(
                imageVector = if (expanded && hasContent) {
                    Icons.Default.ExpandMore
                } else {
                    Icons.Default.ChevronRight
                },
                contentDescription = if (expanded) "Collapse" else "Expand",
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(16.dp)
            )
            Spacer(Modifier.width(4.dp))
            icon()
            Spacer(Modifier.width(6.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = if (preview == null) Modifier.weight(1f, fill = false) else Modifier
            )

            if (additions != null && additions > 0) {
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "+$additions",
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.secondary
                )
            }
            if (deletions != null && deletions > 0) {
                Spacer(Modifier.width(4.dp))
                Text(
                    text = "-$deletions",
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.error
                )
            }

            if (!preview.isNullOrBlank() && !expanded) {
                Spacer(Modifier.width(8.dp))
                Text(
                    text = preview,
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        AnimatedVisibility(visible = expanded && hasContent) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .padding(start = 11.dp, top = 2.dp, bottom = 6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .width(2.dp)
                        .fillMaxHeight()
                        .background(MaterialTheme.colorScheme.outlineVariant)
                )
                Spacer(Modifier.width(12.dp))
                Box(modifier = Modifier.weight(1f)) {
                    content()
                }
            }
        }
    }
}

@Composable
private fun DiffBlock(diffText: String) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        SelectionContainer {
            Column(
                modifier = Modifier
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 8.dp)
            ) {
                val lines = diffText.lines()
                for (line in lines) {
                    val isAdd = line.startsWith("+") && !line.startsWith("+++")
                    val isDel = line.startsWith("-") && !line.startsWith("---")
                    val bg = when {
                        isAdd -> MaterialTheme.colorScheme.secondary.copy(alpha = 0.14f)
                        isDel -> MaterialTheme.colorScheme.error.copy(alpha = 0.14f)
                        else -> Color.Transparent
                    }
                    val fg = when {
                        isAdd -> MaterialTheme.colorScheme.secondary
                        isDel -> MaterialTheme.colorScheme.error
                        else -> MaterialTheme.colorScheme.onSurfaceVariant
                    }
                    Text(
                        text = line.ifEmpty { " " },
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall,
                        color = fg,
                        modifier = Modifier
                            .background(bg)
                            .padding(horizontal = 10.dp, vertical = 1.dp)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AttachmentContextSheet(
    catalog: ContextCatalog?,
    isLoading: Boolean,
    onDismiss: () -> Unit,
    onPickFile: () -> Unit,
    onPickMedia: () -> Unit,
    onSearch: (String) -> Unit,
    onSelectEntry: (ContextCatalogEntry) -> Unit,
    onAddSnippet: (String, String) -> Unit
) {
    var query by remember { mutableStateOf("") }
    var activeTab by remember { mutableStateOf("files") }
    var showSnippetDialog by remember { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Text(
                text = "Attach Files & Context",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(10.dp))

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedButton(
                    onClick = onPickFile,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.InsertDriveFile, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Phone File", maxLines = 1)
                }
                OutlinedButton(
                    onClick = onPickMedia,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Image, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Photo/Video", maxLines = 1)
                }
                OutlinedButton(
                    onClick = { showSnippetDialog = true },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Description, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Snippet", maxLines = 1)
                }
            }

            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = query,
                onValueChange = {
                    query = it
                    onSearch(it)
                },
                placeholder = { Text("Search desktop files, skills, rules, chats...") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            if (isLoading) {
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }

            Spacer(Modifier.height(8.dp))
            val tabs = listOf(
                "files" to "Files",
                "dirs" to "Folders",
                "skills" to "Skills",
                "rules" to "Rules",
                "workflows" to "Workflows",
                "chats" to "Chats"
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
            ) {
                for ((key, label) in tabs) {
                    FilterChip(
                        selected = activeTab == key,
                        onClick = { activeTab = key },
                        label = { Text(label) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            val entries = when (activeTab) {
                "files" -> catalog?.files.orEmpty()
                "dirs" -> catalog?.directories.orEmpty()
                "skills" -> catalog?.skills.orEmpty()
                "rules" -> catalog?.rules.orEmpty()
                "workflows" -> catalog?.workflows.orEmpty()
                else -> catalog?.conversations.orEmpty()
            }

            if (entries.isEmpty()) {
                Text(
                    text = if (isLoading) "Loading context items..." else "No matching items.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 16.dp)
                )
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 280.dp)
                ) {
                    items(entries) { entry ->
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSelectEntry(entry) }
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Icon(
                                    imageVector = if (entry.type == "directory") {
                                        Icons.Default.Folder
                                    } else {
                                        Icons.Default.Description
                                    },
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = entry.label,
                                        style = MaterialTheme.typography.bodySmall,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (!entry.subtitle.isNullOrBlank()) {
                                        Text(
                                            text = entry.subtitle,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showSnippetDialog) {
        var snippetLabel by remember { mutableStateOf("Snippet") }
        var snippetText by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showSnippetDialog = false },
            title = { Text("Attach Text Snippet") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = snippetLabel,
                        onValueChange = { snippetLabel = it },
                        label = { Text("Label") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = snippetText,
                        onValueChange = { snippetText = it },
                        label = { Text("Content") },
                        minLines = 3,
                        maxLines = 6,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showSnippetDialog = false
                        onAddSnippet(snippetLabel, snippetText)
                    },
                    enabled = snippetText.isNotBlank()
                ) {
                    Text("Attach")
                }
            },
            dismissButton = {
                TextButton(onClick = { showSnippetDialog = false }) {
                    Text("Cancel")
                }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ModelPickerSheet(
    models: List<ModelOption>,
    selectedModelId: String?,
    orchestratorSettings: OrchestratorSettingsState?,
    onUpdateOrchestratorSettings: (orchestratorModel: String?, orchestratorExecutorModel: String?) -> Unit,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var showOrchestratorOptions by remember { mutableStateOf(false) }
    var pickingRole by remember { mutableStateOf<String?>(null) } // "orchestrator" | "executor" | null
    val currentSettings = orchestratorSettings?.settings
    val nonOrchestratorModels = remember(models) {
        models.filterNot { it.label.contains("Orchestrator", ignoreCase = true) }
    }
    val orchestratorModels = remember(models) {
        models.filter { it.label.contains("Orchestrator", ignoreCase = true) }
    }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = when (pickingRole) {
                        "orchestrator" -> "Select Orchestrator Model"
                        "executor" -> "Select Executor Model"
                        else -> "Select Model"
                    },
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f)
                )
                if (pickingRole != null) {
                    TextButton(onClick = { pickingRole = null }) {
                        Text("Back")
                    }
                } else {
                    TextButton(onClick = { showOrchestratorOptions = !showOrchestratorOptions }) {
                        Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Orchestrator")
                    }
                }
            }
            Spacer(Modifier.height(8.dp))

            if (pickingRole != null) {
                val activeForRole = if (pickingRole == "orchestrator") {
                    currentSettings?.orchestratorModel
                } else {
                    currentSettings?.orchestratorExecutorModel
                }
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp)
                ) {
                    item {
                        Surface(
                            color = if (activeForRole.isNullOrBlank()) {
                                MaterialTheme.colorScheme.primaryContainer
                            } else {
                                MaterialTheme.colorScheme.surface
                            },
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(
                                1.dp,
                                if (activeForRole.isNullOrBlank()) {
                                    MaterialTheme.colorScheme.primary
                                } else {
                                    MaterialTheme.colorScheme.outlineVariant
                                }
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    if (pickingRole == "orchestrator") {
                                        onUpdateOrchestratorSettings("", currentSettings?.orchestratorExecutorModel)
                                    } else {
                                        onUpdateOrchestratorSettings(currentSettings?.orchestratorModel, "")
                                    }
                                    pickingRole = null
                                }
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Text(
                                    text = "Auto / Preset Default",
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.weight(1f)
                                )
                                if (activeForRole.isNullOrBlank()) {
                                    Icon(
                                        Icons.Default.Check,
                                        contentDescription = "Selected",
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                    items(nonOrchestratorModels, key = { it.id }) { m ->
                        val isChosen = m.id == activeForRole
                        Surface(
                            color = if (isChosen) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(
                                1.dp,
                                if (isChosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    if (pickingRole == "orchestrator") {
                                        onUpdateOrchestratorSettings(m.id, currentSettings?.orchestratorExecutorModel)
                                    } else {
                                        onUpdateOrchestratorSettings(currentSettings?.orchestratorModel, m.id)
                                    }
                                    pickingRole = null
                                }
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Text(
                                    text = m.label,
                                    style = MaterialTheme.typography.bodyMedium,
                                    modifier = Modifier.weight(1f)
                                )
                                if (isChosen) {
                                    Icon(
                                        Icons.Default.Check,
                                        contentDescription = "Selected",
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                AnimatedVisibility(visible = showOrchestratorOptions) {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 10.dp)
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(12.dp)
                        ) {
                            Text(
                                text = "Orchestrator Options",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = "Configure planner & offloaded executor models used when running Orchestrator.",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            val orchLabel = models.firstOrNull { it.id == currentSettings?.orchestratorModel }?.label
                                ?: "Auto / Preset Default"
                            val execLabel = models.firstOrNull { it.id == currentSettings?.orchestratorExecutorModel }?.label
                                ?: "Auto / Preset Default"
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { pickingRole = "orchestrator" }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("Orchestrator Model", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(orchLabel, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                    }
                                    Icon(Icons.Default.ChevronRight, contentDescription = null, modifier = Modifier.size(16.dp))
                                }
                            }
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { pickingRole = "executor" }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("Executor Model (Offload)", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(execLabel, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                    }
                                    Icon(Icons.Default.ChevronRight, contentDescription = null, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }

                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp)
                ) {
                    if (orchestratorModels.isNotEmpty()) {
                        item {
                            Text(
                                text = "Orchestrator",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(vertical = 2.dp)
                            )
                        }
                        items(orchestratorModels, key = { it.id }) { model ->
                            val isSelected = model.id == selectedModelId
                            ModelPickerRow(model = model, isSelected = isSelected, onClick = { onSelect(model.id) })
                        }
                        item {
                            Text(
                                text = "All Models",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 6.dp, bottom = 2.dp)
                            )
                        }
                    }
                    items(nonOrchestratorModels, key = { it.id }) { model ->
                        val isSelected = model.id == selectedModelId
                        ModelPickerRow(model = model, isSelected = isSelected, onClick = { onSelect(model.id) })
                    }
                }
            }
        }
    }
}

@Composable
private fun ModelPickerRow(
    model: ModelOption,
    isSelected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        color = if (isSelected) {
            MaterialTheme.colorScheme.primaryContainer
        } else {
            MaterialTheme.colorScheme.surface
        },
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(
            1.dp,
            if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
        ),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = model.label,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium
                    )
                    if (!model.tagTitle.isNullOrBlank()) {
                        Spacer(Modifier.width(6.dp))
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(
                                text = model.tagTitle,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
                if (!model.tagDescription.isNullOrBlank()) {
                    Text(
                        text = model.tagDescription,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            if (model.remainingFraction != null) {
                val pct = (model.remainingFraction * 100).toInt()
                Text(
                    text = "$pct%",
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (isSelected) {
                Spacer(Modifier.width(8.dp))
                Icon(
                    Icons.Default.Check,
                    contentDescription = "Selected",
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PermissionPickerSheet(
    settings: PermissionSettingsState,
    onSelectPreset: (String) -> Unit,
    onDismiss: () -> Unit
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    Icons.Default.Tune,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "Desktop Execution Permissions",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
            }
            Spacer(Modifier.height(10.dp))

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (preset in settings.presets) {
                    val isSelected = preset.id == settings.globalPreset
                    Surface(
                        color = if (isSelected) {
                            MaterialTheme.colorScheme.primaryContainer
                        } else {
                            MaterialTheme.colorScheme.surface
                        },
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(
                            1.dp,
                            if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { onSelectPreset(preset.id) }
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = preset.label,
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.SemiBold
                                )
                                if (preset.description.isNotBlank()) {
                                    Text(
                                        text = preset.description,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            if (isSelected) {
                                Icon(
                                    Icons.Default.Check,
                                    contentDescription = "Selected",
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

fun shortPresetLabel(presetId: String?): String = when (presetId) {
    "AGENT_PERMISSION_PRESET_REQUEST_REVIEW" -> "Review"
    "AGENT_PERMISSION_PRESET_DEFAULT" -> "Default"
    "AGENT_PERMISSION_PRESET_VETTED" -> "Vetted"
    "AGENT_PERMISSION_PRESET_TURBO" -> "Turbo"
    "AGENT_PERMISSION_PRESET_AUTO" -> "Auto"
    else -> "Perms"
}

private fun findActiveSlashQuery(text: String, cursor: Int): Pair<IntRange, String>? {
    val safeCursor = cursor.coerceIn(0, text.length)
    var tokenStart = safeCursor
    while (tokenStart > 0 && !text[tokenStart - 1].isWhitespace()) {
        tokenStart--
    }
    if (tokenStart >= safeCursor || text[tokenStart] != '/') return null
    val query = text.substring(tokenStart + 1, safeCursor)
    if (!query.all { it.isLetterOrDigit() || it == '_' || it == '-' }) return null
    return (tokenStart until safeCursor) to query
}

private fun filterSlashCommands(
    commands: List<SlashCommandOption>,
    query: String
): List<SlashCommandOption> {
    val needle = query.trim().lowercase()
    if (needle.isEmpty()) return commands
    val prefixMatches = commands.filter { it.name.lowercase().startsWith(needle) }
    val otherMatches = commands.filter { cmd ->
        !cmd.name.lowercase().startsWith(needle) &&
            (cmd.name.lowercase().contains(needle) ||
                cmd.description.lowercase().contains(needle))
    }
    return prefixMatches + otherMatches
}

private fun applySlashCommandToDraft(
    draft: TextFieldValue,
    commandName: String,
    activeRange: IntRange?
): TextFieldValue {
    val text = draft.text
    val insertion = "/$commandName "
    if (activeRange != null) {
        val updated = text.replaceRange(activeRange.first, activeRange.last + 1, insertion)
        val newCursor = activeRange.first + insertion.length
        return TextFieldValue(updated, TextRange(newCursor))
    }
    val cursor = draft.selection.end.coerceIn(0, text.length)
    val needsLeadingSpace = cursor > 0 && !text[cursor - 1].isWhitespace()
    val fullInsertion = if (needsLeadingSpace) " $insertion" else insertion
    val updated = text.replaceRange(cursor, cursor, fullInsertion)
    return TextFieldValue(updated, TextRange(cursor + fullInsertion.length))
}

@Composable
private fun SlashCommandMenuPopup(
    commands: List<SlashCommandOption>,
    onSelect: (SlashCommandOption) -> Unit,
    onDismiss: () -> Unit
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        tonalElevation = 4.dp,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp)
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 12.dp, end = 6.dp, top = 6.dp, bottom = 4.dp)
            ) {
                Text(
                    text = "Slash Commands (${commands.size})",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = FontWeight.SemiBold
                )
                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.size(24.dp)
                ) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Close slash commands",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 220.dp)
            ) {
                items(commands, key = { it.name }) { cmd ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelect(cmd) }
                            .padding(horizontal = 12.dp, vertical = 9.dp)
                    ) {
                        Text(
                            text = "/${cmd.name}",
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                        Spacer(Modifier.width(8.dp))
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(6.dp)
                        ) {
                            Text(
                                text = when (cmd.category) {
                                    "system" -> "System"
                                    "skill" -> "Skill"
                                    else -> "Workflow"
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                        if (cmd.description.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = cmd.description,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                    HorizontalDivider(
                        color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SubagentsSheet(
    subagents: List<SubagentRunSummary>,
    onSelectSubagent: (String) -> Unit,
    onDismiss: () -> Unit
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Text(
                text = "Subagent Runs (${subagents.size})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(10.dp))
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 380.dp)
            ) {
                items(subagents, key = { it.id }) { sub ->
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .clickable { onSelectSubagent(sub.id) }
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier.padding(12.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                StatusDot(status = sub.status)
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    text = sub.role,
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                Surface(
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                    shape = RoundedCornerShape(6.dp)
                                ) {
                                    Text(
                                        text = sub.typeName,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                    )
                                }
                            }
                            if (!sub.prompt.isNullOrBlank()) {
                                Text(
                                    text = sub.prompt,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Text(
                                text = "${sub.status.replace('_', ' ').replaceFirstChar { it.uppercase() }} • ${sub.stepCount} steps",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReferencedFilesSheet(
    files: List<ReferencedFile>,
    onSelectFile: (ReferencedFile) -> Unit,
    onDismiss: () -> Unit
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Text(
                text = "Referenced Files (${files.size})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(10.dp))
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 400.dp)
            ) {
                items(files, key = { it.path }) { file ->
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { onSelectFile(file) }
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Description,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = file.name.ifBlank { file.path.substringAfterLast('/') },
                                    style = MaterialTheme.typography.bodySmall,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = file.path,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(6.dp)
                            ) {
                                Text(
                                    text = file.kind.replaceFirstChar { it.uppercase() },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FileViewerSheet(
    state: FileViewerUiState,
    onLoadMore: (path: String, startLine: Int?, endLine: Int?) -> Unit,
    onOpenFile: (String) -> Unit,
    onOpenConversation: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var showRawMarkdown by remember(state) { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 260.dp, max = 640.dp)
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            when (state) {
                is FileViewerUiState.Closed -> Unit

                is FileViewerUiState.Loading -> {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = state.label,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Default.Close, contentDescription = "Close")
                        }
                    }
                    Spacer(Modifier.height(16.dp))
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = state.path,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                is FileViewerUiState.Error -> {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "Could not open file",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Default.Close, contentDescription = "Close")
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = state.message,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = state.path,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                is FileViewerUiState.Loaded -> {
                    val file = state.file
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = file.name,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = file.path,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        if (file.isMarkdown) {
                            TextButton(onClick = { showRawMarkdown = !showRawMarkdown }) {
                                Text(if (showRawMarkdown) "Rendered" else "Raw")
                            }
                        }
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Default.Close, contentDescription = "Close")
                        }
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Spacer(Modifier.height(8.dp))

                    if (file.isImage && !file.imageDataUrl.isNullOrBlank()) {
                        val bitmap = remember(file.imageDataUrl) {
                            runCatching {
                                val base64 = file.imageDataUrl.substringAfter("base64,", "")
                                val bytes = Base64.decode(base64, Base64.DEFAULT)
                                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                            }.getOrNull()
                        }
                        if (bitmap != null) {
                            Image(
                                bitmap = bitmap,
                                contentDescription = file.name,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 460.dp)
                            )
                        } else {
                            Text(
                                text = "Unable to decode image preview.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    } else if (file.isMarkdown && !showRawMarkdown) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f, fill = false)
                                .verticalScroll(rememberScrollState())
                        ) {
                            MarkdownBody(
                                text = file.content.orEmpty(),
                                onOpenFile = onOpenFile,
                                onOpenConversation = onOpenConversation
                            )
                        }
                    } else {
                        val lines = remember(file.content) { file.content.orEmpty().split("\n") }
                        val vertScroll = rememberScrollState()
                        val horizScroll = rememberScrollState()
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f, fill = false)
                                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(10.dp))
                                .verticalScroll(vertScroll)
                                .horizontalScroll(horizScroll)
                                .padding(vertical = 8.dp)
                        ) {
                            SelectionContainer {
                                Column {
                                    lines.forEachIndexed { idx, lineText ->
                                        val lineNum = file.startLine + idx
                                        val isHighlighted = file.highlightStart != null &&
                                            lineNum >= file.highlightStart &&
                                            lineNum <= (file.highlightEnd ?: file.highlightStart)
                                        Row(
                                            modifier = Modifier
                                                .background(
                                                    if (isHighlighted) {
                                                        MaterialTheme.colorScheme.primary.copy(alpha = 0.16f)
                                                    } else {
                                                        Color.Transparent
                                                    }
                                                )
                                                .padding(horizontal = 10.dp, vertical = 1.dp)
                                        ) {
                                            Text(
                                                text = lineNum.toString().padStart(4, ' '),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
                                                modifier = Modifier.width(38.dp)
                                            )
                                            Text(
                                                text = lineText,
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurface
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (file.truncated && file.endLine < file.totalLines) {
                            Spacer(Modifier.height(6.dp))
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "Lines ${file.startLine}–${file.endLine} of ${file.totalLines}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                TextButton(onClick = { onLoadMore(file.path, file.endLine + 1, null) }) {
                                    Text("Next lines →")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
