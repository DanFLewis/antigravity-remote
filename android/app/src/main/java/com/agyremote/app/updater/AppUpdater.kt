package com.agyremote.app.updater

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.agyremote.app.BuildConfig
import com.agyremote.app.model.PairingPayload
import com.agyremote.app.model.UpdateInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

enum class InstallLaunchResult {
    LAUNCHED,
    PERMISSION_REQUIRED
}

sealed interface UpdateUiState {
    data object Idle : UpdateUiState
    data object Checking : UpdateUiState
    data class UpToDate(val currentVersion: String) : UpdateUiState
    data class Available(val info: UpdateInfo) : UpdateUiState
    data class Downloading(val info: UpdateInfo, val progress: Float) : UpdateUiState
    data class ReadyToInstall(
        val info: UpdateInfo,
        val apkFile: File,
        val needsInstallPermission: Boolean
    ) : UpdateUiState
    data class Error(val message: String) : UpdateUiState
}

class AppUpdater(private val context: Context) {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    suspend fun checkForUpdate(
        pairing: PairingPayload,
        syncFromGitHub: Boolean
    ): UpdateInfo = withContext(Dispatchers.IO) {
        val base = pairing.url.trimEnd('/')
        val reqBuilder = Request.Builder()
            .header("Authorization", "Bearer ${pairing.token}")

        if (syncFromGitHub) {
            reqBuilder
                .url("$base/api/update/sync")
                .post("{}".toRequestBody(jsonMediaType))
        } else {
            reqBuilder
                .url("$base/api/update")
                .get()
        }

        client.newCall(reqBuilder.build()).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw IOException("Update check failed (HTTP ${res.code}): ${body.ifBlank { res.message }}")
            }
            json.decodeFromString<UpdateInfo>(body)
        }
    }

    fun isNewer(info: UpdateInfo): Boolean {
        return info.available && info.versionCode > BuildConfig.VERSION_CODE
    }

    suspend fun downloadApk(
        pairing: PairingPayload,
        expectedSha256: String,
        onProgress: (Float) -> Unit
    ): File = withContext(Dispatchers.IO) {
        val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
        val targetFile = File(updatesDir, "antigravity-remote.apk")
        val tempFile = File(updatesDir, "antigravity-remote.apk.part")

        val request = Request.Builder()
            .url("${pairing.url.trimEnd('/')}/api/update/apk")
            .header("Authorization", "Bearer ${pairing.token}")
            .get()
            .build()

        client.newCall(request).execute().use { res ->
            if (!res.isSuccessful) {
                throw IOException("APK download failed (HTTP ${res.code})")
            }
            val body = res.body ?: throw IOException("Empty APK download body")
            val totalBytes = body.contentLength()
            val digest = MessageDigest.getInstance("SHA-256")

            body.byteStream().use { input ->
                FileOutputStream(tempFile).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    var downloaded = 0L
                    var read: Int
                    while (input.read(buffer).also { read = it } != -1) {
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        if (totalBytes > 0) {
                            onProgress((downloaded.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f))
                        }
                    }
                    output.flush()
                }
            }

            if (expectedSha256.isNotBlank()) {
                val actualHex = digest.digest().joinToString("") { "%02x".format(it) }
                if (!actualHex.equals(expectedSha256.trim(), ignoreCase = true)) {
                    tempFile.delete()
                    throw IOException("APK SHA-256 verification failed. Download may be corrupted.")
                }
            }
        }

        if (targetFile.exists()) {
            targetFile.delete()
        }
        if (!tempFile.renameTo(targetFile)) {
            tempFile.copyTo(targetFile, overwrite = true)
            tempFile.delete()
        }
        onProgress(1f)
        targetFile
    }

    fun launchInstaller(apkFile: File): InstallLaunchResult {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(settingsIntent)
            return InstallLaunchResult.PERMISSION_REQUIRED
        }

        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(installIntent)
        return InstallLaunchResult.LAUNCHED
    }
}
