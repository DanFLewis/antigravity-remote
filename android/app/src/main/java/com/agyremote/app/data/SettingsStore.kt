package com.agyremote.app.data

import android.content.Context
import com.agyremote.app.model.PairingPayload

class SettingsStore(context: Context) {
    private val prefs = context.getSharedPreferences("agy_remote_prefs", Context.MODE_PRIVATE)

    fun getPairing(): PairingPayload? {
        val url = prefs.getString(KEY_URL, null)?.trim().orEmpty()
        val token = prefs.getString(KEY_TOKEN, null)?.trim().orEmpty()
        if (url.isEmpty() || token.isEmpty()) return null
        val host = prefs.getString(KEY_HOST, "Windows Desktop") ?: "Windows Desktop"
        return PairingPayload(url = url, token = token, hostName = host)
    }

    fun savePairing(pairing: PairingPayload) {
        prefs.edit()
            .putString(KEY_URL, pairing.url.trim().trimEnd('/'))
            .putString(KEY_TOKEN, pairing.token.trim())
            .putString(KEY_HOST, pairing.hostName.ifBlank { "Windows Desktop" })
            .apply()
    }

    fun clearPairing() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val KEY_URL = "bridge_url"
        private const val KEY_TOKEN = "bridge_token"
        private const val KEY_HOST = "bridge_host"
    }
}
