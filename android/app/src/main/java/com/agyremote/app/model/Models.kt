package com.agyremote.app.model

import kotlinx.serialization.Serializable

@Serializable
data class PairingPayload(
    val url: String,
    val token: String,
    val hostName: String = "Windows Desktop"
)

@Serializable
data class DiscoveredServerInfo(
    val pid: Int = 0,
    val processName: String = "",
    val protocol: String = "https",
    val host: String = "127.0.0.1",
    val port: Int = 0,
    val servicePrefix: String = "",
    val workspaceId: String? = null,
    val discoveredAt: String = "",
    val hasCsrfToken: Boolean = false
)

@Serializable
data class BridgeStatus(
    val bridgeVersion: String = "",
    val hostName: String = "",
    val connected: Boolean = false,
    val server: DiscoveredServerInfo? = null,
    val lastError: String? = null,
    val seq: Long = 0,
    val activeConversationCount: Int = 0
)

@Serializable
data class PendingApproval(
    val stepIndex: Int,
    val kind: String = "unknown",
    val title: String = "Approval Required",
    val description: String = "",
    val commandLine: String? = null,
    val filePath: String? = null
)

@Serializable
data class NormalizedStep(
    val index: Int,
    val kind: String,
    val title: String? = null,
    val content: String = "",
    val thinking: String? = null,
    val commandLine: String? = null,
    val commandOutput: String? = null,
    val filePath: String? = null,
    val startLine: Int? = null,
    val endLine: Int? = null,
    val diff: String? = null,
    val diffAdditions: Int? = null,
    val diffDeletions: Int? = null,
    val subagentId: String? = null,
    val subagentRole: String? = null,
    val subagentType: String? = null,
    val subagentModel: String? = null,
    val subagentStatus: String? = null,
    val subagentStepCount: Int? = null,
    val attachments: List<String> = emptyList(),
    val status: String? = null,
    val timestamp: String? = null,
    val isQueued: Boolean = false,
    val pendingApproval: PendingApproval? = null
)

@Serializable
data class QueuedMessage(
    val stepIndex: Int,
    val text: String = "",
    val attachments: List<String> = emptyList(),
    val timestamp: String? = null,
    val status: String? = null
)

@Serializable
data class ConversationSummary(
    val id: String,
    val title: String,
    val workspace: String? = null,
    val status: String = "idle",
    val stepCount: Int = 0,
    val updatedAt: String? = null,
    val hasPendingApproval: Boolean = false,
    val archived: Boolean = false,
    val pinned: Boolean = false,
    val lastMessagePreview: String? = null
)

@Serializable
data class SubagentRunSummary(
    val id: String,
    val parentId: String = "",
    val rootId: String? = null,
    val role: String = "Subagent",
    val typeName: String = "subagent",
    val prompt: String? = null,
    val modelOption: String? = null,
    val status: String = "idle",
    val stepCount: Int = 0,
    val updatedAt: String? = null
)

@Serializable
data class ReferencedFile(
    val path: String,
    val name: String = "",
    val kind: String = "linked",
    val startLine: Int? = null,
    val endLine: Int? = null
)

@Serializable
data class FileContentResponse(
    val path: String = "",
    val name: String = "",
    val language: String = "text",
    val isMarkdown: Boolean = false,
    val isImage: Boolean = false,
    val content: String? = null,
    val imageDataUrl: String? = null,
    val totalLines: Int = 0,
    val startLine: Int = 1,
    val endLine: Int = 0,
    val highlightStart: Int? = null,
    val highlightEnd: Int? = null,
    val truncated: Boolean = false,
    val sizeBytes: Long = 0
)

@Serializable
data class NormalizedTrajectory(
    val id: String,
    val trajectoryId: String? = null,
    val title: String,
    val workspace: String? = null,
    val activeModel: String? = null,
    val activeModelLabel: String? = null,
    val parentConversationId: String? = null,
    val subagentRole: String? = null,
    val subagentType: String? = null,
    val subagents: List<SubagentRunSummary> = emptyList(),
    val referencedFiles: List<ReferencedFile> = emptyList(),
    val status: String = "idle",
    val updatedAt: String? = null,
    val steps: List<NormalizedStep> = emptyList(),
    val queuedMessages: List<QueuedMessage> = emptyList(),
    val pendingApproval: PendingApproval? = null,
    val rawStepCount: Int = 0
)

@Serializable
data class ConversationsResponse(
    val seq: Long = 0,
    val conversations: List<ConversationSummary> = emptyList()
)

@Serializable
data class TrajectoryResponse(
    val seq: Long = 0,
    val trajectory: NormalizedTrajectory
)

@Serializable
data class CreateConversationResponse(
    val id: String
)

@Serializable
data class BridgeEvent(
    val seq: Long = 0,
    val type: String,
    val timestamp: String = "",
    val conversationId: String? = null,
    val status: BridgeStatus? = null,
    val conversations: List<ConversationSummary>? = null,
    val trajectory: NormalizedTrajectory? = null,
    val approval: PendingApproval? = null,
    val message: String? = null
)

@Serializable
data class MediaAttachmentPayload(
    val mimeType: String,
    val inlineData: String,
    val displayName: String? = null,
    val uri: String? = null
)

@Serializable
data class ContextAttachmentPayload(
    val type: String,
    val uri: String? = null,
    val label: String? = null,
    val content: String? = null,
    val startLine: Int? = null,
    val endLine: Int? = null
)

@Serializable
data class SendMessageRequest(
    val text: String = "",
    val model: String? = null,
    val deliveryStrategy: String? = null,
    val orchestratorExecutorModel: String? = null,
    val media: List<MediaAttachmentPayload> = emptyList(),
    val contextItems: List<ContextAttachmentPayload> = emptyList()
)

@Serializable
data class QueueDeleteRequest(
    val stepIndex: Int
)

@Serializable
data class QueueSendNowRequest(
    val stepIndex: Int,
    val text: String? = null,
    val model: String? = null
)

@Serializable
data class OrchestratorSettings(
    val orchestratorModel: String? = null,
    val orchestratorExecutorModel: String? = null,
    val defaultModel: String? = null
)

@Serializable
data class OrchestratorSettingsState(
    val settings: OrchestratorSettings = OrchestratorSettings(),
    val presets: List<ModelOption> = emptyList(),
    val models: List<ModelOption> = emptyList()
)

@Serializable
data class UpdateOrchestratorRequest(
    val orchestratorModel: String? = null,
    val orchestratorExecutorModel: String? = null
)

@Serializable
data class ModelOption(
    val id: String,
    val label: String,
    val supportsImages: Boolean = false,
    val supportedMimeTypes: List<String> = emptyList(),
    val remainingFraction: Double? = null,
    val resetTime: String? = null,
    val tagTitle: String? = null,
    val tagDescription: String? = null
)

@Serializable
data class ModelsResponse(
    val models: List<ModelOption> = emptyList(),
    val defaultModel: String? = null
)

@Serializable
data class PermissionPresetOption(
    val id: String,
    val label: String,
    val description: String = ""
)

@Serializable
data class PermissionSettingsState(
    val globalPreset: String = "AGENT_PERMISSION_PRESET_DEFAULT",
    val globalArtifactReviewMode: String? = null,
    val presets: List<PermissionPresetOption> = emptyList()
)

@Serializable
data class UpdatePermissionRequest(
    val preset: String,
    val artifactReviewMode: String? = null
)

@Serializable
data class ContextCatalogEntry(
    val type: String,
    val label: String,
    val subtitle: String? = null,
    val uri: String? = null,
    val content: String? = null
)

@Serializable
data class ContextCatalog(
    val workspaceRoot: String? = null,
    val supportedMimeTypes: List<String> = emptyList(),
    val files: List<ContextCatalogEntry> = emptyList(),
    val directories: List<ContextCatalogEntry> = emptyList(),
    val skills: List<ContextCatalogEntry> = emptyList(),
    val rules: List<ContextCatalogEntry> = emptyList(),
    val workflows: List<ContextCatalogEntry> = emptyList(),
    val conversations: List<ContextCatalogEntry> = emptyList()
)

data class DraftAttachment(
    val id: String,
    val label: String,
    val kind: String,
    val media: MediaAttachmentPayload? = null,
    val context: ContextAttachmentPayload? = null
)

@Serializable
data class ApproveRequest(
    val stepIndex: Int,
    val approved: Boolean,
    val kind: String? = null,
    val responseText: String? = null
)

@Serializable
data class UpdateInfo(
    val available: Boolean = false,
    val versionCode: Int = 0,
    val versionName: String = "",
    val sha256: String = "",
    val sizeBytes: Long = 0,
    val notes: String = "",
    val publishedAt: String = "",
    val syncError: String? = null
)

@Serializable
data class QuotaBucket(
    val id: String = "",
    val displayName: String = "",
    val description: String? = null,
    val window: String = "",
    val remainingFraction: Double = 1.0,
    val resetTime: String? = null
)

@Serializable
data class QuotaGroup(
    val displayName: String = "",
    val description: String? = null,
    val buckets: List<QuotaBucket> = emptyList()
)

@Serializable
data class UsageCredits(
    val planName: String? = null,
    val availablePromptCredits: Int? = null,
    val monthlyPromptCredits: Int? = null,
    val availableFlowCredits: Int? = null,
    val monthlyFlowCredits: Int? = null
)

@Serializable
data class UsageSummary(
    val fetchedAt: String = "",
    val planName: String? = null,
    val credits: UsageCredits? = null,
    val groups: List<QuotaGroup> = emptyList(),
    val models: List<ModelOption> = emptyList(),
    val description: String? = null
)

@Serializable
data class SlashCommandOption(
    val name: String,
    val title: String = "",
    val description: String = "",
    val category: String = "system",
    val icon: String? = null
)

@Serializable
data class SlashCommandsResponse(
    val commands: List<SlashCommandOption> = emptyList()
)
