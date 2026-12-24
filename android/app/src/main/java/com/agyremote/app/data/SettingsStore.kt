package com.agyremote.app.data

import android.content.Context
import com.agyremote.app.model.PairingPayload
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

class SettingsStore(context: Context) {
    private val prefs = context.getSharedPreferences("agy_remote_prefs", Context.MODE_PRIVATE)
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private fun normalizeUrl(url: String): String = url.trim().trimEnd('/')

    private fun normalize(pairing: PairingPayload): PairingPayload = pairing.copy(
        url = normalizeUrl(pairing.url),
        token = pairing.token.trim(),
        hostName = pairing.hostName.trim().ifBlank { "Desktop Bridge" }
    )

    fun getSavedHosts(): List<PairingPayload> {
        val raw = prefs.getString(KEY_SAVED_HOSTS, null)
        if (!raw.isNullOrBlank()) {
            val decoded = runCatching {
                json.decodeFromString<List<PairingPayload>>(raw)
                    .map { normalize(it) }
                    .filter { it.url.isNotBlank() && it.token.isNotBlank() }
            }.getOrDefault(emptyList())
            if (decoded.isNotEmpty()) return decoded
        }

        val legacyUrl = prefs.getString(KEY_URL, null)?.trim()?.trimEnd('/').orEmpty()
        val legacyToken = prefs.getString(KEY_TOKEN, null)?.trim().orEmpty()
        if (legacyUrl.isEmpty() || legacyToken.isEmpty()) return emptyList()
        val legacyHost = prefs.getString(KEY_HOST, "Desktop Bridge")?.trim().orEmpty()
            .ifBlank { "Desktop Bridge" }
        val migrated = listOf(PairingPayload(url = legacyUrl, token = legacyToken, hostName = legacyHost))
        persistHosts(migrated, migrated.first())
        return migrated
    }

    fun getActiveHost(): PairingPayload? {
        val hosts = getSavedHosts()
        if (hosts.isEmpty()) return null
        val activeUrl = prefs.getString(KEY_ACTIVE_URL, null)?.let { normalizeUrl(it) }
        return if (!activeUrl.isNullOrBlank()) {
            hosts.firstOrNull { it.url.equals(activeUrl, ignoreCase = true) } ?: hosts.first()
        } else {
            hosts.first()
        }
    }

    fun getPairing(): PairingPayload? = getActiveHost()

    fun saveAndActivateHost(pairing: PairingPayload): List<PairingPayload> {
        val normalized = normalize(pairing)
        val existing = getSavedHosts()
        val updated = if (existing.any { it.url.equals(normalized.url, ignoreCase = true) }) {
            existing.map { if (it.url.equals(normalized.url, ignoreCase = true)) normalized else it }
        } else {
            existing + normalized
        }
        persistHosts(updated, normalized)
        return updated
    }

    fun savePairing(pairing: PairingPayload) {
        saveAndActivateHost(pairing)
    }

    fun setActiveHost(url: String): PairingPayload? {
        val target = normalizeUrl(url)
        val hosts = getSavedHosts()
        val found = hosts.firstOrNull { it.url.equals(target, ignoreCase = true) } ?: return null
        persistHosts(hosts, found)
        return found
    }

    fun removeHost(url: String): Pair<List<PairingPayload>, PairingPayload?> {
        val target = normalizeUrl(url)
        val currentActiveUrl = getActiveHost()?.url
        val remaining = getSavedHosts().filterNot { it.url.equals(target, ignoreCase = true) }
        val nextActive = when {
            remaining.isEmpty() -> null
            currentActiveUrl != null && currentActiveUrl.equals(target, ignoreCase = true) -> remaining.first()
            currentActiveUrl != null -> remaining.firstOrNull { it.url.equals(currentActiveUrl, ignoreCase = true) }
                ?: remaining.first()
            else -> remaining.first()
        }
        persistHosts(remaining, nextActive)
        return remaining to nextActive
    }

    fun clearPairing() {
        prefs.edit().clear().apply()
    }

    private fun persistHosts(hosts: List<PairingPayload>, active: PairingPayload?) {
        val editor = prefs.edit()
        if (hosts.isEmpty()) {
            editor.remove(KEY_SAVED_HOSTS)
                .remove(KEY_ACTIVE_URL)
                .remove(KEY_URL)
                .remove(KEY_TOKEN)
                .remove(KEY_HOST)
        } else {
            editor.putString(KEY_SAVED_HOSTS, json.encodeToString(hosts))
            if (active != null) {
                editor.putString(KEY_ACTIVE_URL, active.url)
                    .putString(KEY_URL, active.url)
                    .putString(KEY_TOKEN, active.token)
                    .putString(KEY_HOST, active.hostName)
            }
        }
        editor.apply()
    }

    companion object {
        private const val KEY_SAVED_HOSTS = "saved_hosts_json"
        private const val KEY_ACTIVE_URL = "active_host_url"
        private const val KEY_URL = "bridge_url"
        private const val KEY_TOKEN = "bridge_token"
        private const val KEY_HOST = "bridge_host"
    }
}
