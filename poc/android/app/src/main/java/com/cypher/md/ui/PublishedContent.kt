package com.cypher.md.ui

import android.util.Log
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.cypher.md.auth.AccountBackend
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Query
import kotlinx.coroutines.delay

data class PublishedFeed<T>(val items: List<T> = emptyList(), val hint: String? = "Loading…", val retry: (() -> Unit)? = null)

private const val FEED_LIMIT = 30L

/** Share one bounded subscription per visible feed. No polling, bot-service listener or signed-out reads. */
@Composable
private fun <T> rememberFeed(uid: String, enabled: Boolean, name: String, query: (FirebaseFirestore) -> Query,
                             decode: (DocumentSnapshot) -> T?): PublishedFeed<T> {
    val context = LocalContext.current.applicationContext
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var attempt by remember(uid, name) { mutableIntStateOf(0) }
    var feed by remember(uid, enabled, attempt) { mutableStateOf(PublishedFeed<T>()) }
    DisposableEffect(uid, enabled, name, attempt, lifecycle) {
        var registration: ListenerRegistration? = null
        var generation = 0
        fun stop() { generation++; registration?.remove(); registration = null }
        val observer = object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                val backend = AccountBackend.get(context)
                if (backend == null || backend.auth.currentUser?.uid != uid) {
                    feed = PublishedFeed(hint = "Sign in to load $name."); return
                }
                val ticket = ++generation
                registration = query(backend.db).limit(FEED_LIMIT).addSnapshotListener(MetadataChanges.INCLUDE) { snapshot, err ->
                    if (ticket != generation || backend.auth.currentUser?.uid != uid) return@addSnapshotListener
                    if (err != null) {
                        Log.e("CYPHER-FEED", "Listen to $name: ${err.code}: ${err.message}", err)
                        feed = PublishedFeed(hint = "Could not load $name (${err.code}).", retry = { attempt++ })
                    } else if (snapshot != null) {
                        val rows = snapshot.documents.mapNotNull(decode)
                        feed = PublishedFeed(rows, if (snapshot.metadata.isFromCache) "Waiting for a server update…" else null)
                    }
                }
            }
            override fun onStop(owner: LifecycleOwner) = stop()
        }
        if (enabled) lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer); stop() }
    }
    return feed
}

@Composable
internal fun rememberPosts(uid: String, enabled: Boolean) = rememberFeed(uid, enabled, "announcements", { db ->
    db.collection("announcements").whereEqualTo("active", true).orderBy("createdAt", Query.Direction.DESCENDING)
}) { doc ->
    val d = doc.data ?: return@rememberFeed null
    val message = (d["message"] as? String)?.takeIf { it.isNotBlank() } ?: return@rememberFeed null
    val time = (d["createdAt"] as? Timestamp)?.toDate()?.time ?: return@rememberFeed null
    val category = AnnouncementCategory.entries.find { it.name.equals(d["category"] as? String, ignoreCase = true) } ?: AnnouncementCategory.RELEASE
    val art = (d["artkey"] as? String)?.takeIf { it.isNotBlank() } ?: ""
    Announcement(doc.id, (d["title"] as? String)?.takeIf { it.isNotBlank() } ?: "CYPHER MD update", message, category, time, art)
}

@Composable
internal fun rememberOffers(uid: String, enabled: Boolean): PublishedFeed<Sale> {
    val raw = rememberFeed(uid, enabled, "promos", { db -> db.collection("promos").whereEqualTo("active", true)
        .whereGreaterThan("expiresAt", Timestamp.now()).orderBy("expiresAt") }) { doc ->
        val d = doc.data ?: return@rememberFeed null
        val end = (d["expiresAt"] as? Timestamp)?.toDate()?.time ?: return@rememberFeed null
        saleFromFields(doc.id, d, end)
    }
    var now by remember(raw.items) { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(raw.items) {
        while (true) {
            now = System.currentTimeMillis()
            val next = raw.items.map { it.endsAt }.filter { it > now }.minOrNull() ?: break
            delay((next - now).coerceAtLeast(1L))
        }
    }
    return raw.copy(items = raw.items.filter { it.endsAt > now })
}
