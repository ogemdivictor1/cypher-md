package com.cypher.md.ui

import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.ceil

const val DAY_MS = 24L * 60 * 60 * 1000L
const val TRIAL_DAYS = 30
const val TRIAL_PLAN_ID = "free_30d"

data class Plan(
    val id: String,
    val name: String,
    val days: Int,
    val price: Int,
    val tagline: String,
    val highlight: Boolean = false,
    val badge: String? = null
)

data class Sale(
    val id: String,
    val label: String,
    val percentOff: Int,
    val appliesTo: String,
    val endsAt: Long,
    val subtitle: String = "",
    val art: String = "",
    val uses: Int = 0,
    val maxUses: Int = 0
)

enum class AnnouncementCategory(val label: String) {
    RELEASE("RELEASE"),
    PROMO("PROMO"),
    MAINTENANCE("MAINTENANCE")
}

data class Announcement(
    val id: String,
    val title: String,
    val message: String,
    val category: AnnouncementCategory,
    val createdAt: Long,
    val art: String = ""
)

data class Payment(
    val planName: String,
    val amount: Int,
    val date: Long
)

val PLANS = listOf(
    Plan("day_1", "1 Day", 1, 100, "Quick top-up · 24 hours"),
    Plan("week_7", "7 Days", 7, 600, "Short run · 7 days"),
    Plan("biweek_14", "14 Days", 14, 1100, "Two weeks · 14 days"),
    Plan("month_30", "30 Days", 30, 2000, "Most popular · 30 days", highlight = true, badge = "POPULAR"),
    Plan("year_365", "365 Days", 365, 15000, "Full year · save 59%", badge = "BEST VALUE")
)

val PLAN_LABELS = mapOf(
    TRIAL_PLAN_ID to "Free trial",
    "day_1" to "1 Day",
    "week_7" to "7 Days",
    "biweek_14" to "14 Days",
    "month_30" to "30 Days",
    "year_365" to "365 Days",
    "premium" to "Premium"
)

internal fun saleFromFields(code: String, data: Map<String, Any>, end: Long): Sale? {
    val label = (data["label"] as? String)?.takeIf { it.isNotBlank() } ?: return null
    val percent = data["percentOff"] as? Long ?: return null
    val plan = data["appliesTo"] as? String ?: return null
    val limit = data.getOrDefault("maxUses", 0L) as? Long ?: return null
    val uses = data.getOrDefault("uses", 0L) as? Long ?: return null
    if (data["active"] != true || percent !in 1L..100L || limit < 0 || uses < 0 || (limit > 0 && uses >= limit)) return null
    val target = if (plan == "all") "All plans" else PLANS.find { it.id == plan }?.name ?: return null
    val art = (data["artkey"] as? String)?.takeIf { it.isNotBlank() } ?: ""
    return Sale(code, label, percent.toInt(), plan, end, target, art, uses.toInt(), limit.toInt())
}

fun formatDate(ms: Long): String =
    SimpleDateFormat("MMM dd, yyyy", Locale.getDefault()).format(Date(ms))

fun money(amount: Int): String =
    "₦" + NumberFormat.getIntegerInstance(Locale.US).format(amount)

fun daysUntil(ms: Long): Long =
    maxOf(0L, ceil((ms - System.currentTimeMillis()).toDouble() / DAY_MS).toLong())

fun bestSaleFor(planId: String, offers: List<Sale>, now: Long = System.currentTimeMillis()): Sale? =
    offers.filter { it.endsAt > now && (it.appliesTo == "all" || it.appliesTo == planId) }
        .maxByOrNull { it.percentOff }

fun discountedPrice(plan: Plan, sale: Sale?): Int = if (sale == null) plan.price else plan.price * (100 - sale.percentOff) / 100
