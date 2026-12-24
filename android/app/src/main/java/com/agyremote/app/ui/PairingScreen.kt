package com.agyremote.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.agyremote.app.model.BridgeStatus
import com.agyremote.app.model.PairingPayload
import com.agyremote.app.util.PairingQrHelper
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PairingScreen(
    isAddingHost: Boolean = false,
    onCancel: (() -> Unit)? = null,
    onConnect: suspend (PairingPayload) -> Result<BridgeStatus>
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var url by remember { mutableStateOf("http://100.x.x.x:4780") }
    var token by remember { mutableStateOf("") }
    var hostName by remember { mutableStateOf("Desktop Bridge") }
    var isTesting by remember { mutableStateOf(false) }
    var isDecodingImage by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    fun submit(payload: PairingPayload) {
        scope.launch {
            isTesting = true
            errorMessage = null
            val res = onConnect(payload)
            res.onFailure { err ->
                errorMessage = err.message ?: "Failed to connect to bridge."
            }
            isTesting = false
        }
    }

    fun handleQrPayload(raw: String) {
        val parsed = PairingQrHelper.parsePairingInput(raw)
        if (parsed != null) {
            url = parsed.url
            token = parsed.token
            hostName = parsed.hostName
            submit(parsed)
        } else {
            errorMessage = "QR code is not a valid Antigravity Remote pairing payload."
        }
    }

    val qrLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents ?: return@rememberLauncherForActivityResult
        handleQrPayload(raw)
    }

    val importQrLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            isDecodingImage = true
            errorMessage = null
            val decoded = PairingQrHelper.decodeQrFromUri(context, uri)
            isDecodingImage = false
            decoded
                .onSuccess { raw -> handleQrPayload(raw) }
                .onFailure { err ->
                    errorMessage = err.message ?: "Could not read a QR code from that image."
                }
        }
    }

    Scaffold(
        topBar = {
            if (isAddingHost) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.background
                    ),
                    title = { Text("Add Host") },
                    navigationIcon = {
                        IconButton(onClick = { onCancel?.invoke() }) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "Back"
                            )
                        }
                    }
                )
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = if (isAddingHost) "Add Tailscale Host" else "Antigravity Remote",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = "Connect natively to an Antigravity Desktop bridge (Windows, macOS, or Linux) over Tailscale or LAN.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            Spacer(Modifier.height(24.dp))

            Button(
                onClick = {
                    val options = ScanOptions().apply {
                        setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                        setPrompt("Scan the QR code printed by the bridge daemon")
                        setBeepEnabled(false)
                        setOrientationLocked(true)
                    }
                    qrLauncher.launch(options)
                },
                enabled = !isTesting && !isDecodingImage,
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.QrCodeScanner, contentDescription = null)
                Spacer(Modifier.size(8.dp))
                Text("Scan Pairing QR Code")
            }

            Spacer(Modifier.height(10.dp))

            OutlinedButton(
                onClick = {
                    importQrLauncher.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                },
                enabled = !isTesting && !isDecodingImage,
                modifier = Modifier.fillMaxWidth()
            ) {
                if (isDecodingImage) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp
                    )
                    Spacer(Modifier.size(8.dp))
                    Text("Reading QR Image...")
                } else {
                    Icon(Icons.Default.Image, contentDescription = null)
                    Spacer(Modifier.size(8.dp))
                    Text("Import QR Image")
                }
            }

            if (errorMessage != null) {
                Spacer(Modifier.height(12.dp))
                Surface(
                    color = MaterialTheme.colorScheme.errorContainer,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = errorMessage!!,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            Spacer(Modifier.height(20.dp))

            Card(
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surface
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Or enter manually",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    Spacer(Modifier.height(12.dp))

                    OutlinedTextField(
                        value = url,
                        onValueChange = { newValue ->
                            val parsed = PairingQrHelper.parsePairingInput(newValue)
                            if (parsed != null) {
                                url = parsed.url
                                token = parsed.token
                                hostName = parsed.hostName
                                errorMessage = null
                            } else {
                                url = newValue
                            }
                        },
                        label = { Text("Bridge URL (or paste pairing link / JSON)") },
                        placeholder = { Text("http://100.64.0.10:4780") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(12.dp))

                    OutlinedTextField(
                        value = token,
                        onValueChange = { token = it },
                        label = { Text("Bearer Auth Token") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(16.dp))

                    OutlinedButton(
                        onClick = {
                            submit(PairingPayload(url = url, token = token, hostName = hostName))
                        },
                        enabled = !isTesting && !isDecodingImage && url.isNotBlank() && token.isNotBlank(),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (isTesting) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp
                                )
                                Spacer(Modifier.size(8.dp))
                                Text("Connecting...")
                            }
                        } else {
                            Text("Test & Connect")
                        }
                    }
                }
            }
        }
    }
}
