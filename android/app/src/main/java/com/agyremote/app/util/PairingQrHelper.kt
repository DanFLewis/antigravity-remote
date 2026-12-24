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
import com.google.zxing.LuminanceSource
import com.google.zxing.FormatException
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.net.URLDecoder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

object PairingQrHelper {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val qrHints: Map<DecodeHintType, Any> = mapOf(
        DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
        DecodeHintType.TRY_HARDER to true
    )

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
            val attempts = listOf(2048, 1200, 800)
            val reader = MultiFormatReader().apply { setHints(qrHints) }

            for (maxDim in attempts) {
                val bitmap = decodeBitmapAtMaxDim(context, uri, maxDim) ?: continue
                try {
                    val decoded = tryDecodeBitmap(reader, bitmap)
                    if (!decoded.isNullOrBlank()) {
                        return@withContext Result.success(decoded)
                    }
                } finally {
                    bitmap.recycle()
                }
            }

            // Fallback for monospace terminal fonts whose cell aspect ratio isn't strictly 2:1
            val baseForScale = decodeBitmapAtMaxDim(context, uri, 1200)
            if (baseForScale != null) {
                try {
                    val heightScales = listOf(0.85f, 1.15f, 0.72f)
                    for (scaleY in heightScales) {
                        val targetH = max(64, (baseForScale.height * scaleY).roundToInt())
                        val scaled = Bitmap.createScaledBitmap(
                            baseForScale,
                            baseForScale.width,
                            targetH,
                            true
                        )
                        try {
                            val decoded = tryDecodeBitmap(reader, scaled)
                            if (!decoded.isNullOrBlank()) {
                                return@withContext Result.success(decoded)
                            }
                        } finally {
                            if (scaled !== baseForScale) {
                                scaled.recycle()
                            }
                        }
                    }
                } finally {
                    baseForScale.recycle()
                }
            }

            Result.failure(
                IllegalArgumentException(
                    "No QR code found in that image. For terminal screenshots, crop around the QR code with a small border—or paste the Web / iOS PWA link (#token=...) into Bridge URL."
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

    private fun tryDecodeBitmap(reader: MultiFormatReader, bitmap: Bitmap): String? {
        val width = bitmap.width
        val height = bitmap.height
        val pixels = IntArray(width * height)
        bitmap.getPixels(pixels, 0, width, 0, 0, width, height)

        // 1. Direct RGB decode (normal + inverted for dark-mode terminal screenshots)
        val rgbSource = RGBLuminanceSource(width, height, pixels)
        tryDecodeSource(reader, rgbSource)?.let { return it }
        tryDecodeSource(reader, rgbSource.invert())?.let { return it }

        // 2. Build luminance plane for terminal-screenshot conditioning (padding + gap bridging)
        val luma = toLumaBytes(pixels)
        val stretched = contrastStretch(luma)
        val bg = sampleCornerBackground(stretched, width, height)

        // Quiet-zone padded (helps tightly cropped qrcode-terminal screenshots with 1-module border)
        val pad = max(16, (min(width, height) * 0.14f).roundToInt())
        val padded = padLuma(stretched, width, height, pad, bg)
        val paddedW = width + pad * 2
        val paddedH = height + pad * 2
        tryDecodeLuma(reader, padded, paddedW, paddedH)?.let { return it }

        // 3. Vertical morphological close (bridges thin horizontal line-height gaps in terminal QR blocks)
        if (max(paddedW, paddedH) <= 1600) {
            val radius = if (min(width, height) >= 500) 2 else 1
            val bridgedBright = verticalCloseBright(padded, paddedW, paddedH, radius)
            tryDecodeLuma(reader, bridgedBright, paddedW, paddedH)?.let { return it }

            val bridgedDark = verticalCloseDark(padded, paddedW, paddedH, radius)
            tryDecodeLuma(reader, bridgedDark, paddedW, paddedH)?.let { return it }
        }

        return null
    }

    private fun tryDecodeLuma(
        reader: MultiFormatReader,
        luma: ByteArray,
        width: Int,
        height: Int
    ): String? {
        val source = PlanarYUVLuminanceSource(luma, width, height, 0, 0, width, height, false)
        tryDecodeSource(reader, source)?.let { return it }
        tryDecodeSource(reader, source.invert())?.let { return it }
        return null
    }

    private fun tryDecodeSource(reader: MultiFormatReader, source: LuminanceSource): String? {
        val candidates = listOf(
            BinaryBitmap(HybridBinarizer(source)),
            BinaryBitmap(GlobalHistogramBinarizer(source))
        )
        for (candidate in candidates) {
            try {
                val result = reader.decodeWithState(candidate)
                if (!result.text.isNullOrBlank()) {
                    return result.text
                }
            } catch (_: NotFoundException) {
                // Try next binarizer
            } catch (_: ChecksumException) {
                // Try next binarizer
            } catch (_: FormatException) {
                // Try next binarizer
            } finally {
                reader.reset()
            }
        }
        return null
    }

    private fun toLumaBytes(pixels: IntArray): ByteArray {
        val out = ByteArray(pixels.size)
        for (i in pixels.indices) {
            val c = pixels[i]
            val r = (c shr 16) and 0xFF
            val g = (c shr 8) and 0xFF
            val b = c and 0xFF
            val lum = (r * 77 + g * 150 + b * 29) shr 8
            out[i] = lum.toByte()
        }
        return out
    }

    private fun contrastStretch(luma: ByteArray): ByteArray {
        var minVal = 255
        var maxVal = 0
        for (b in luma) {
            val v = b.toInt() and 0xFF
            if (v < minVal) minVal = v
            if (v > maxVal) maxVal = v
        }
        val span = maxVal - minVal
        if (span < 20 || (minVal <= 10 && maxVal >= 245)) {
            return luma
        }
        val out = ByteArray(luma.size)
        for (i in luma.indices) {
            val v = luma[i].toInt() and 0xFF
            val scaled = ((v - minVal) * 255 / span).coerceIn(0, 255)
            out[i] = scaled.toByte()
        }
        return out
    }

    private fun sampleCornerBackground(luma: ByteArray, width: Int, height: Int): Int {
        val coords = listOf(
            0 to 0,
            (width - 1) to 0,
            0 to (height - 1),
            (width - 1) to (height - 1)
        )
        var sum = 0
        for ((x, y) in coords) {
            sum += luma[y * width + x].toInt() and 0xFF
        }
        return (sum / coords.size).coerceIn(0, 255)
    }

    private fun padLuma(
        src: ByteArray,
        width: Int,
        height: Int,
        pad: Int,
        fillValue: Int
    ): ByteArray {
        val dstW = width + pad * 2
        val dstH = height + pad * 2
        val dst = ByteArray(dstW * dstH) { fillValue.toByte() }
        for (y in 0 until height) {
            System.arraycopy(src, y * width, dst, (y + pad) * dstW + pad, width)
        }
        return dst
    }

    // Morphological close for bright modules on dark background (fills thin dark row gaps)
    private fun verticalCloseBright(
        src: ByteArray,
        width: Int,
        height: Int,
        radius: Int
    ): ByteArray {
        val dilated = ByteArray(src.size)
        for (y in 0 until height) {
            val y0 = max(0, y - radius)
            val y1 = min(height - 1, y + radius)
            val rowOffset = y * width
            for (x in 0 until width) {
                var best = 0
                for (yy in y0..y1) {
                    val v = src[yy * width + x].toInt() and 0xFF
                    if (v > best) best = v
                }
                dilated[rowOffset + x] = best.toByte()
            }
        }
        val eroded = ByteArray(src.size)
        for (y in 0 until height) {
            val y0 = max(0, y - radius)
            val y1 = min(height - 1, y + radius)
            val rowOffset = y * width
            for (x in 0 until width) {
                var best = 255
                for (yy in y0..y1) {
                    val v = dilated[yy * width + x].toInt() and 0xFF
                    if (v < best) best = v
                }
                eroded[rowOffset + x] = best.toByte()
            }
        }
        return eroded
    }

    // Morphological close for dark modules on bright background (fills thin bright row gaps)
    private fun verticalCloseDark(
        src: ByteArray,
        width: Int,
        height: Int,
        radius: Int
    ): ByteArray {
        val eroded = ByteArray(src.size)
        for (y in 0 until height) {
            val y0 = max(0, y - radius)
            val y1 = min(height - 1, y + radius)
            val rowOffset = y * width
            for (x in 0 until width) {
                var best = 255
                for (yy in y0..y1) {
                    val v = src[yy * width + x].toInt() and 0xFF
                    if (v < best) best = v
                }
                eroded[rowOffset + x] = best.toByte()
            }
        }
        val dilated = ByteArray(src.size)
        for (y in 0 until height) {
            val y0 = max(0, y - radius)
            val y1 = min(height - 1, y + radius)
            val rowOffset = y * width
            for (x in 0 until width) {
                var best = 0
                for (yy in y0..y1) {
                    val v = eroded[yy * width + x].toInt() and 0xFF
                    if (v > best) best = v
                }
                dilated[rowOffset + x] = best.toByte()
            }
        }
        return dilated
    }
}
