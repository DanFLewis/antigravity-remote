package com.agyremote.app.data

import com.agyremote.app.model.ApproveRequest
import com.agyremote.app.model.BridgeEvent
import com.agyremote.app.model.BridgeStatus
import com.agyremote.app.model.ContextAttachmentPayload
import com.agyremote.app.model.ContextCatalog
import com.agyremote.app.model.ConversationSummary
import com.agyremote.app.model.ConversationsResponse
import com.agyremote.app.model.CreateConversationResponse
import com.agyremote.app.model.FileContentResponse
import com.agyremote.app.model.MediaAttachmentPayload
import com.agyremote.app.model.ModelOption
import com.agyremote.app.model.ModelsResponse
import com.agyremote.app.model.NormalizedTrajectory
import com.agyremote.app.model.OrchestratorSettings
import com.agyremote.app.model.OrchestratorSettingsState
import com.agyremote.app.model.PairingPayload
import com.agyremote.app.model.PermissionSettingsState
import com.agyremote.app.model.QueueDeleteRequest
import com.agyremote.app.model.QueueSendNowRequest
import com.agyremote.app.model.SendMessageRequest
import com.agyremote.app.model.SlashCommandOption
import com.agyremote.app.model.SlashCommandsResponse
import com.agyremote.app.model.TrajectoryResponse
import com.agyremote.app.model.UpdateOrchestratorRequest
import com.agyremote.app.model.UpdatePermissionRequest
import com.agyremote.app.model.UsageSummary
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.min

enum class SocketConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING
}

class BridgeClient(private val scope: CoroutineScope) {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val wsClient = httpClient.newBuilder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private var pairing: PairingPayload? = null
    private var webSocket: WebSocket? = null
    private val connectionGen = AtomicLong(0)
    private var reconnectJob: Job? = null
    private var disconnectBannerJob: Job? = null
    private var reconnectAttempt = 0
    private var lastSeq: Long = 0
    private var activeWatchedId: String? = null

    private val _socketState = MutableStateFlow(SocketConnectionState.DISCONNECTED)
    val socketState: StateFlow<SocketConnectionState> = _socketState.asStateFlow()

    private val _bridgeStatus = MutableStateFlow<BridgeStatus?>(null)
    val bridgeStatus: StateFlow<BridgeStatus?> = _bridgeStatus.asStateFlow()

    private val _conversations = MutableStateFlow<List<ConversationSummary>>(emptyList())
    val conversations: StateFlow<List<ConversationSummary>> = _conversations.asStateFlow()

    private val _trajectories = MutableStateFlow<Map<String, NormalizedTrajectory>>(emptyMap())
    val trajectories: StateFlow<Map<String, NormalizedTrajectory>> = _trajectories.asStateFlow()

    private val _alerts = MutableSharedFlow<BridgeEvent>(extraBufferCapacity = 32)
    val alerts: SharedFlow<BridgeEvent> = _alerts.asSharedFlow()

    private val _errorBanner = MutableStateFlow<String?>(null)
    val errorBanner: StateFlow<String?> = _errorBanner.asStateFlow()

    private val _models = MutableStateFlow<List<ModelOption>>(emptyList())
    val models: StateFlow<List<ModelOption>> = _models.asStateFlow()

    private val _defaultModel = MutableStateFlow<String?>(null)
    val defaultModel: StateFlow<String?> = _defaultModel.asStateFlow()

    private val _permissionSettings = MutableStateFlow<PermissionSettingsState?>(null)
    val permissionSettings: StateFlow<PermissionSettingsState?> = _permissionSettings.asStateFlow()

    private val _usageSummary = MutableStateFlow<UsageSummary?>(null)
    val usageSummary: StateFlow<UsageSummary?> = _usageSummary.asStateFlow()

    private val _orchestratorSettings = MutableStateFlow<OrchestratorSettingsState?>(null)
    val orchestratorSettings: StateFlow<OrchestratorSettingsState?> = _orchestratorSettings.asStateFlow()

    private val _slashCommands = MutableStateFlow<List<SlashCommandOption>>(emptyList())
    val slashCommands: StateFlow<List<SlashCommandOption>> = _slashCommands.asStateFlow()

    fun configure(newPairing: PairingPayload) {
        val changed = pairing != newPairing
        pairing = newPairing
        if (changed) {
            disconnectSocket()
            clearHostState()
            connectSocket()
        }
    }

    fun clearHostState() {
        lastSeq = 0
        reconnectAttempt = 0
        activeWatchedId = null
        clearDisconnectBanner()
        _bridgeStatus.value = null
        _conversations.value = emptyList()
        _trajectories.value = emptyMap()
        _models.value = emptyList()
        _defaultModel.value = null
        _permissionSettings.value = null
        _usageSummary.value = null
        _orchestratorSettings.value = null
        _slashCommands.value = emptyList()
    }

    fun disconnectSocket() {
        connectionGen.incrementAndGet()
        reconnectJob?.cancel()
        reconnectJob = null
        clearDisconnectBanner()
        val existing = webSocket
        webSocket = null
        existing?.close(1000, "Client disconnect")
        _socketState.value = SocketConnectionState.DISCONNECTED
    }

    fun clearError() {
        clearDisconnectBanner()
        _bridgeStatus.value = _bridgeStatus.value?.let { status ->
            if (status.lastError != null) status.copy(lastError = null) else status
        }
    }

    private fun clearDisconnectBanner() {
        disconnectBannerJob?.cancel()
        disconnectBannerJob = null
        _errorBanner.value = null
    }

    private fun scheduleDisconnectBanner(message: String) {
        if (_errorBanner.value != null) return
        disconnectBannerJob?.cancel()
        disconnectBannerJob = scope.launch {
            delay(4_000L)
            if (_socketState.value != SocketConnectionState.CONNECTED) {
                _errorBanner.value = message
            }
        }
    }

    fun connectSocket() {
        val cfg = pairing ?: return
        val myGen = connectionGen.incrementAndGet()
        reconnectJob?.cancel()
        val previous = webSocket
        webSocket = null
        previous?.cancel()

        _socketState.value = if (reconnectAttempt == 0) {
            SocketConnectionState.CONNECTING
        } else {
            SocketConnectionState.RECONNECTING
        }

        val wsBase = cfg.url
            .trimEnd('/')
            .replaceFirst("^https://".toRegex(), "wss://")
            .replaceFirst("^http://".toRegex(), "ws://")
        val encodedToken = URLEncoder.encode(cfg.token, "UTF-8")
        val wsUrl = "$wsBase/ws?token=$encodedToken&sinceSeq=$lastSeq&includeArchived=true"

        val request = Request.Builder().url(wsUrl).build()
        webSocket = wsClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (connectionGen.get() != myGen) {
                    webSocket.cancel()
                    return
                }
                reconnectAttempt = 0
                _socketState.value = SocketConnectionState.CONNECTED
                clearDisconnectBanner()
                activeWatchedId?.let { id ->
                    sendWatchCommand(id)
                    scope.launch { runCatching { fetchTrajectory(id) } }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (connectionGen.get() != myGen) return
                handleSocketMessage(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                if (connectionGen.get() != myGen) return
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (connectionGen.get() != myGen) return
                if (code != 1000) {
                    scheduleDisconnectBanner("Socket closed (code $code)")
                    scheduleReconnect()
                } else {
                    _socketState.value = SocketConnectionState.DISCONNECTED
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (connectionGen.get() != myGen) return
                scheduleDisconnectBanner(t.message ?: "Lost connection to Windows bridge")
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect() {
        if (pairing == null) return
        _socketState.value = SocketConnectionState.RECONNECTING
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val backoffMs = min(15_000L, 1_000L * (1L shl min(reconnectAttempt, 4)))
            reconnectAttempt++
            delay(backoffMs)
            connectSocket()
        }
    }

    private fun handleSocketMessage(raw: String) {
        try {
            val event = json.decodeFromString<BridgeEvent>(raw)
            if (event.seq > lastSeq) {
                lastSeq = event.seq
            }
            when (event.type) {
                "hello" -> {
                    event.status?.let { _bridgeStatus.value = it }
                    event.conversations?.let { _conversations.value = it }
                }
                "status" -> {
                    event.status?.let { _bridgeStatus.value = it }
                }
                "conversations_updated" -> {
                    event.conversations?.let { _conversations.value = it }
                }
                "trajectory_updated" -> {
                    val traj = event.trajectory
                    if (traj != null) {
                        _trajectories.value = _trajectories.value + (traj.id to traj)
                    }
                }
                "approval_required", "turn_completed" -> {
                    _alerts.tryEmit(event)
                }
                "error" -> {
                    _errorBanner.value = event.message ?: "Bridge error"
                }
            }
        } catch (_: Exception) {
            // Ignore non-event frames such as pong
        }
    }

    fun watchConversation(conversationId: String?) {
        activeWatchedId = conversationId
        if (conversationId != null) {
            sendWatchCommand(conversationId)
        } else {
            webSocket?.send("""{"type":"unwatch"}""")
        }
    }

    private fun sendWatchCommand(conversationId: String) {
        val payload = """{"type":"watch","conversationId":${json.encodeToString(conversationId)}}"""
        webSocket?.send(payload)
    }

    /**
     * Called on Android app resume / screen unlock / pull-to-refresh.
     * Re-establishes WebSocket if dropped and fetches clean REST snapshots so UI never stays locked.
     */
    suspend fun resyncActiveState() {
        if (pairing == null) return
        if (_socketState.value == SocketConnectionState.DISCONNECTED ||
            _socketState.value == SocketConnectionState.RECONNECTING
        ) {
            reconnectAttempt = 0
            connectSocket()
        }
        runCatching { fetchStatus() }
        runCatching { fetchConversations() }
        runCatching { fetchModels() }
        runCatching { fetchPermissions() }
        runCatching { fetchUsage() }
        runCatching { fetchOrchestratorSettings() }
        runCatching { fetchSlashCommands(activeWatchedId) }
        activeWatchedId?.let { id ->
            runCatching { fetchTrajectory(id) }
        }
    }

    suspend fun fetchModels(): ModelsResponse {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/models")
        return json.decodeFromString<ModelsResponse>(body).also {
            _models.value = it.models
            _defaultModel.value = it.defaultModel
        }
    }

    suspend fun fetchUsage(): UsageSummary {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/usage")
        return json.decodeFromString<UsageSummary>(body).also {
            _usageSummary.value = it
        }
    }

    suspend fun fetchPermissions(): PermissionSettingsState {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/permissions")
        return json.decodeFromString<PermissionSettingsState>(body).also {
            _permissionSettings.value = it
        }
    }

    suspend fun updatePermissionPreset(preset: String): PermissionSettingsState {
        val cfg = requirePairing()
        val payload = json.encodeToString(UpdatePermissionRequest(preset = preset))
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/permissions", payload)
        return json.decodeFromString<PermissionSettingsState>(body).also {
            _permissionSettings.value = it
        }
    }

    suspend fun fetchOrchestratorSettings(): OrchestratorSettingsState {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/orchestrator")
        return json.decodeFromString<OrchestratorSettingsState>(body).also {
            _orchestratorSettings.value = it
        }
    }

    suspend fun updateOrchestratorSettings(
        orchestratorModel: String?,
        orchestratorExecutorModel: String?
    ): OrchestratorSettingsState {
        val cfg = requirePairing()
        val payload = json.encodeToString(
            UpdateOrchestratorRequest(
                orchestratorModel = orchestratorModel.orEmpty(),
                orchestratorExecutorModel = orchestratorExecutorModel.orEmpty()
            )
        )
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/orchestrator", payload)
        return json.decodeFromString<OrchestratorSettingsState>(body).also {
            _orchestratorSettings.value = it
        }
    }

    suspend fun fetchContextCatalog(conversationId: String?, query: String = ""): ContextCatalog {
        val cfg = requirePairing()
        val params = buildList {
            if (!conversationId.isNullOrBlank()) {
                add("conversationId=${URLEncoder.encode(conversationId, "UTF-8")}")
            }
            if (query.isNotBlank()) {
                add("q=${URLEncoder.encode(query, "UTF-8")}")
            }
        }
        val qs = if (params.isEmpty()) "" else "?${params.joinToString("&")}"
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/context$qs")
        return json.decodeFromString<ContextCatalog>(body)
    }

    suspend fun fetchSlashCommands(conversationId: String? = null): List<SlashCommandOption> {
        val cfg = requirePairing()
        val qs = if (!conversationId.isNullOrBlank()) {
            "?conversationId=${URLEncoder.encode(conversationId, "UTF-8")}"
        } else {
            ""
        }
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/slash-commands$qs")
        return json.decodeFromString<SlashCommandsResponse>(body).commands.also {
            _slashCommands.value = it
        }
    }

    suspend fun fetchFileContent(
        path: String,
        conversationId: String? = null,
        startLine: Int? = null,
        endLine: Int? = null,
        maxLines: Int? = null
    ): FileContentResponse {
        val cfg = requirePairing()
        val params = buildList {
            add("path=${URLEncoder.encode(path, "UTF-8")}")
            if (!conversationId.isNullOrBlank()) {
                add("conversationId=${URLEncoder.encode(conversationId, "UTF-8")}")
            }
            if (startLine != null && startLine >= 1) {
                add("startLine=$startLine")
            }
            if (endLine != null && endLine >= 1) {
                add("endLine=$endLine")
            }
            if (maxLines != null && maxLines >= 1) {
                add("maxLines=$maxLines")
            }
        }
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/files/read?${params.joinToString("&")}")
        return json.decodeFromString<FileContentResponse>(body)
    }

    suspend fun testConnection(candidate: PairingPayload): Result<BridgeStatus> = runCatching {
        val body = executeRequest(
            baseUrl = candidate.url.trimEnd('/'),
            token = candidate.token,
            method = "GET",
            path = "/api/status"
        )
        json.decodeFromString<BridgeStatus>(body)
    }

    suspend fun fetchStatus(): BridgeStatus {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/status")
        return json.decodeFromString<BridgeStatus>(body).also {
            _bridgeStatus.value = it
        }
    }

    suspend fun forceRediscover(): BridgeStatus {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/rediscover", "{}")
        return json.decodeFromString<BridgeStatus>(body).also {
            _bridgeStatus.value = it
        }
    }

    suspend fun fetchConversations(): List<ConversationSummary> {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/conversations?includeArchived=true")
        val parsed = json.decodeFromString<ConversationsResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _conversations.value = parsed.conversations
        return parsed.conversations
    }

    suspend fun fetchTrajectory(id: String): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val body = executeRequest(cfg.url, cfg.token, "GET", "/api/conversations/$encoded")
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    suspend fun createConversation(): String {
        val cfg = requirePairing()
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations", "{}")
        val created = json.decodeFromString<CreateConversationResponse>(body)
        runCatching { fetchConversations() }
        return created.id
    }

    suspend fun sendMessage(
        id: String,
        text: String,
        model: String? = null,
        deliveryStrategy: String? = null,
        orchestratorExecutorModel: String? = null,
        media: List<MediaAttachmentPayload> = emptyList(),
        contextItems: List<ContextAttachmentPayload> = emptyList()
    ): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val payload = json.encodeToString(
            SendMessageRequest(
                text = text,
                model = model,
                deliveryStrategy = deliveryStrategy,
                orchestratorExecutorModel = orchestratorExecutorModel,
                media = media,
                contextItems = contextItems
            )
        )
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations/$encoded/messages", payload)
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    suspend fun deleteQueuedMessage(id: String, stepIndex: Int): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val payload = json.encodeToString(QueueDeleteRequest(stepIndex = stepIndex))
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations/$encoded/queue/delete", payload)
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    suspend fun sendQueuedMessageNow(
        id: String,
        stepIndex: Int,
        text: String? = null,
        model: String? = null
    ): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val payload = json.encodeToString(QueueSendNowRequest(stepIndex = stepIndex, text = text, model = model))
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations/$encoded/queue/send-now", payload)
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    suspend fun sendApproval(
        id: String,
        stepIndex: Int,
        approved: Boolean,
        kind: String? = null
    ): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val payload = json.encodeToString(
            ApproveRequest(stepIndex = stepIndex, approved = approved, kind = kind)
        )
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations/$encoded/approve", payload)
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    suspend fun cancelConversation(id: String): NormalizedTrajectory {
        val cfg = requirePairing()
        val encoded = URLEncoder.encode(id, "UTF-8")
        val body = executeRequest(cfg.url, cfg.token, "POST", "/api/conversations/$encoded/cancel", "{}")
        val parsed = json.decodeFromString<TrajectoryResponse>(body)
        if (parsed.seq > lastSeq) lastSeq = parsed.seq
        _trajectories.value = _trajectories.value + (parsed.trajectory.id to parsed.trajectory)
        return parsed.trajectory
    }

    private fun requirePairing(): PairingPayload =
        pairing ?: throw IllegalStateException("Bridge is not paired yet.")

    private suspend fun executeRequest(
        baseUrl: String,
        token: String,
        method: String,
        path: String,
        jsonBody: String? = null
    ): String = withContext(Dispatchers.IO) {
        val builder = Request.Builder()
            .url("${baseUrl.trimEnd('/')}$path")
            .header("Authorization", "Bearer $token")

        when (method) {
            "POST" -> builder.post((jsonBody ?: "{}").toRequestBody(jsonMediaType))
            else -> builder.get()
        }

        httpClient.newCall(builder.build()).execute().use { response ->
            val responseBody = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val parsedError = runCatching {
                    json.decodeFromString<kotlinx.serialization.json.JsonObject>(responseBody)["error"]
                        ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
                        ?.takeIf { it.isNotBlank() }
                }.getOrNull()
                val detail = parsedError ?: responseBody.ifBlank { response.message }
                throw IOException(detail)
            }
            responseBody
        }
    }
}
