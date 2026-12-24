package com.agyremote.app.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.agyremote.app.model.PairingPayload
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.ChecksumException
import com.google.zxing.DecodeHintType
import com.google.zxing.FormatException
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.net.URLDecoder
import kotlin.math.max

object PairingQrHelper {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    fun parsePairingInput(raw: String): PairingPayload? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null

        if (trimmed.startsWith("{")) {
            val decoded = runCatching {
                json.decodeFromString<PairingPayload>(trimmed)
            }.getOrNull()
            if (decoded != null) {
                val url = decoded.url.trim().trimEnd('/')
                val token = decoded.token.trim()
                if ((url.startsWith("http://", ignoreCase = true) ||
                        url.startsWith("https://", ignoreCase = true)) &&
                    token.isNotBlank()
                ) {
                    return decoded.copy(
                        url = url,
                        token = token,
                        hostName = decoded.hostName.trim().ifBlank { "Desktop Bridge" }
                    )
                }
            }
            return null
        }

        val uri = runCatching { Uri.parse(trimmed) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        val host = uri.host
        if ((scheme != "http" && scheme != "https") || host.isNullOrBlank()) {
            return null
        }

        val token = extractTokenParam(uri)
        if (token.isNullOrBlank()) return null

        val portPart = if (uri.port != -1) ":${uri.port}" else ""
        val origin = "$scheme://$host$portPart"
        return PairingPayload(
            url = origin,
            token = token.trim(),
            hostName = host
        )
    }

    private fun extractTokenParam(uri: Uri): String? {
        val queryToken = runCatching { uri.getQueryParameter("token") }.getOrNull()
        if (!queryToken.isNullOrBlank()) return queryToken

        val fragment = uri.fragment?.trim().orEmpty()
        if (fragment.isEmpty()) return null

        val fragToken = runCatching {
            Uri.parse("http://placeholder/?$fragment").getQueryParameter("token")
        }.getOrNull()
        if (!fragToken.isNullOrBlank()) return fragToken

        for (pair in fragment.split("&")) {
            val idx = pair.indexOf('=')
            if (idx <= 0) continue
            val key = pair.substring(0, idx).trim()
            if (key == "token") {
                val value = pair.substring(idx + 1).trim()
                return runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
            }
        }
        return null
    }

    suspend fun decodeQrFromUri(context: Context, uri: Uri): Result<String> =
        withContext(Dispatchers.IO) {
            val attempts = listOf(1600, 800)
            for (maxDim in attempts) {
                val bitmap = decodeBitmapAtMaxDim(context, uri, maxDim) ?: continue
                try {
                    val decoded = tryDecodeBitmap(bitmap)
                    if (!decoded.isNullOrBlank()) {
                        return@withContext Result.success(decoded)
                    }
                } finally {
                    bitmap.recycle()
                }
            }
            Result.failure(
                IllegalArgumentException(
                    "No QR code found in the selected image. Try cropping closer to the QR code or pasting the pairing link below."
                )
            )
        }

    private fun decodeBitmapAtMaxDim(context: Context, uri: Uri, maxDim: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        runCatching {
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, bounds)
            }
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sampleSize = 1
        val largest = max(bounds.outWidth, bounds.outHeight)
        while (largest / sampleSize > maxDim) {
            sampleSize *= 2
        }

        val decodeOptions = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        return runCatching {
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, decodeOptions)
            }
        }.getOrNull()
    }

    private fun tryDecodeBitmap(bitmap: Bitmap): String? {
        val width = bitmap.width
        val height = bitmap.height
        val pixels = IntArray(width * height)
        bitmap.getPixels(pixels, 0, width, 0, 0, width, height)

        val source = RGBLuminanceSource(width, height, pixels)
        val inverted = source.invert()

        val hints = mapOf(
            DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
            DecodeHintType.TRY_HARDER to true,
            DecodeHintType.ALSO_INVERTED to true
        )

        val reader = MultiFormatReader().apply { setHints(hints) }
        val candidates = listOf(
            BinaryBitmap(HybridBinarizer(source)),
            BinaryBitmap(GlobalHistogramBinarizer(source)),
            BinaryBitmap(HybridBinarizer(inverted)),
            BinaryBitmap(GlobalHistogramBinarizer(inverted))
        )

        for (candidate in candidates) {
            try {
                val result = reader.decodeWithState(candidate)
                if (!result.text.isNullOrBlank()) {
                    return result.text
                }
            } catch (_: NotFoundException) {
                // Try next binarizer / inversion mode
            } catch (_: ChecksumException) {
                // Try next binarizer / inversion mode
            } catch (_: FormatException) {
                // Try next binarizer / inversion mode
            } finally {
                reader.reset()
            }
        }
        return null
    }
}
