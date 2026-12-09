package com.cypher.md.auth

import java.net.URI
import java.net.URLDecoder

/** Extract only the reset action from this project's HTTPS Hosting link. Firebase verifies the code. */
internal fun passwordResetCode(link: String, host: String): String? {
    if (link.length > 16_384) return null
    fun trusted(uri: URI) = uri.scheme.equals("https", true) && uri.host.equals(host, true) &&
        uri.rawUserInfo == null && uri.port in listOf(-1, 443)
    fun parameter(uri: URI, name: String): String? = uri.rawQuery.orEmpty().split('&')
        .filter { it.substringBefore('=') == name }.singleOrNull()
        ?.substringAfter('=', "")?.let { URLDecoder.decode(it, "UTF-8") }
    return try {
        val outer = URI.create(link)
        if (!trusted(outer) || outer.rawPath.trimEnd('/') != "/__/auth/links") return null
        val nested = parameter(outer, "link")
        val action = if (nested == null) outer else URI.create(nested).also {
            if (!trusted(it) || it.rawPath.trimEnd('/') != "/__/auth/action") return null
        }
        if (parameter(action, "mode") == "resetPassword") parameter(action, "oobCode")?.takeIf { it.isNotBlank() } else null
    } catch (_: IllegalArgumentException) { null }
}
