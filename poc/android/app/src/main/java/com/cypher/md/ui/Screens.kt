package com.cypher.md.ui

import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.Upload
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.Dp
import com.cypher.md.BuildConfig
import com.cypher.md.ui.theme.CypherColors
import com.cypher.md.ui.theme.CypherShapes
import com.cypher.md.ui.theme.CypherType
import com.cypher.md.ui.theme.SpaceMono
import kotlinx.coroutines.delay
import kotlin.math.max

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

@Composable
fun ProfileScreen(
    name: String,
    email: String,
    planId: String,
    daysLeft: Long,
    planExpiresAt: Long,
    payments: List<Payment>,
    posts: PublishedFeed<Announcement>,
    offers: PublishedFeed<Sale>,
    premiumActive: Boolean,
    googleLinked: Boolean,
    accountMessage: String,
    onLinkGoogle: () -> Unit,
    onOpenPlans: () -> Unit,
    onOpenPromos: () -> Unit,
    onOpenAnnouncements: () -> Unit,
    onLogout: () -> Unit
) {
    val planName = PLAN_LABELS[planId] ?: "Premium"
    val totalDays = when (planId) {
        TRIAL_PLAN_ID -> TRIAL_DAYS
        else -> PLANS.find { it.id == planId }?.days ?: 30
    }.toFloat()
    val progress = (daysLeft.toFloat() / totalDays).coerceIn(0f, 1f)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Profile", style = CypherType.headlineLg, color = CypherColors.OnSurface, modifier = Modifier.weight(1f))
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CypherShapes.md)
                    .background(CypherColors.SurfaceContainer)
                    .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md)
                    .clickable { onLogout() },
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Filled.Logout, contentDescription = "Sign out", tint = CypherColors.OnSurface, modifier = Modifier.size(19.dp))
            }
        }

        Spacer(Modifier.height(16.dp))

        Panel(background = CypherColors.SurfaceLow) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier.size(56.dp).clip(CircleShape).background(CypherColors.Primary),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = (email.firstOrNull() ?: 'U').uppercase(),
                            style = CypherType.headlineMd,
                            color = CypherColors.OnPrimary
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(name, style = CypherType.titleLg, color = CypherColors.OnSurface)
                            Spacer(Modifier.width(4.dp))
                            Icon(Icons.Filled.Verified, contentDescription = null, tint = CypherColors.Primary, modifier = Modifier.size(16.dp))
                        }
                        Text(
                            text = "$email · ${Build.MODEL}",
                            style = CypherType.monoSm,
                            color = CypherColors.OnSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(CypherShapes.md)
                        .background(CypherColors.SurfaceContainer)
                        .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md)
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = if (premiumActive) "ACTIVE LICENSE" else "LICENSE EXPIRED",
                            style = CypherType.labelMd,
                            color = CypherColors.OnSurfaceVariant,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = if (premiumActive) "$daysLeft days left" else "0 days left",
                            style = CypherType.monoMd,
                            color = if (premiumActive) CypherColors.Primary else CypherColors.Error
                        )
                    }
                    LinearProgressIndicator(
                        progress = { progress },
                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(CypherShapes.pill),
                        color = if (premiumActive) CypherColors.Primary else CypherColors.Error,
                        trackColor = CypherColors.SurfaceHighest
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = if (premiumActive) "All bot modules unlocked" else "Renew to unlock the bot",
                            style = CypherType.bodySm,
                            color = CypherColors.OnSurfaceVariant,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = "Extend Plan",
                            style = CypherType.labelMd,
                            color = CypherColors.Primary,
                            modifier = Modifier.clip(CypherShapes.sm).clickable { onOpenPlans() }.padding(4.dp)
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatTile("SLOTS", "1 / 2", Modifier.weight(1f))
                    StatTile("PAYMENTS", "${payments.size}", Modifier.weight(1f))
                    StatTile("BUILD", BuildConfig.VERSION_NAME.removeSuffix("-poc"), Modifier.weight(1f))
                }
            }
        }

        Spacer(Modifier.height(18.dp))

        SectionTitle("Announcements", actionLabel = "View all", onAction = onOpenAnnouncements)
        Spacer(Modifier.height(8.dp))
        FeedNotice(posts, "No announcements yet.")
        posts.items.take(2).forEach { announcement ->
            AnnouncementPreviewRow(announcement, onOpenAnnouncements)
            Spacer(Modifier.height(8.dp))
        }

        Spacer(Modifier.height(4.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Sales for you", style = CypherType.titleLg, color = CypherColors.OnSurface, modifier = Modifier.weight(1f))
            Text(
                "View all",
                style = CypherType.labelMd,
                color = CypherColors.Primary,
                modifier = Modifier.clip(CypherShapes.sm).clickable { onOpenPromos() }.padding(4.dp)
            )
        }
        Spacer(Modifier.height(8.dp))
        FeedNotice(offers, "No active promos right now.")
        offers.items.take(2).forEach { sale ->
            PromoRow(sale, onOpenPlans)
            Spacer(Modifier.height(8.dp))
        }

        Spacer(Modifier.height(4.dp))
        Text("Account", style = CypherType.titleLg, color = CypherColors.OnSurface)
        Spacer(Modifier.height(8.dp))

        Panel {
            AccountRow(
                Icons.Filled.CalendarToday,
                "Plan & payment",
                if (premiumActive) "${PLAN_LABELS[planId] ?: planName} · $daysLeft days left" else "Expired",
                onClick = onOpenPlans
            )
            HorizontalDivider(color = CypherColors.OutlineVariant)
            AccountRow(
                Icons.Filled.Smartphone,
                "Active device",
                Build.MODEL,
                trailing = { Pill("BOUND", fg = CypherColors.OnSuccessContainer, bg = CypherColors.SuccessContainer) }
            )
            HorizontalDivider(color = CypherColors.OutlineVariant)
            AccountRow(
                Icons.Filled.History,
                "Payment history",
                if (payments.isEmpty()) "No payments yet" else "${payments.size} payment · ${money(payments.sumOf { it.amount })}"
            )
            HorizontalDivider(color = CypherColors.OutlineVariant)
            AccountRow(Icons.Filled.Info, "App version", "v${BuildConfig.VERSION_NAME}")

            HorizontalDivider(color = CypherColors.OutlineVariant)
            AccountRow(Icons.Filled.Verified, "Sign-in methods", if (googleLinked) "Google and email/password" else "Link Google to this email", onClick = if (googleLinked) null else onLinkGoogle)
            if (accountMessage.isNotEmpty()) Text(accountMessage, modifier = Modifier.padding(14.dp), style = CypherType.bodySm, color = CypherColors.OnSurface)
        }

        Spacer(Modifier.height(10.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(CypherShapes.lg)
                .background(CypherColors.SurfaceLow)
                .border(1.dp, CypherColors.OutlineVariant, CypherShapes.lg)
                .clickable { onLogout() }
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconSquare(Icons.Filled.Logout, fg = CypherColors.OnErrorContainer, bg = CypherColors.ErrorContainer)
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text("Log out", style = CypherType.titleMd, color = CypherColors.OnErrorContainer)
                Text("Sign out on this phone", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
            Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = CypherColors.OnSurfaceVariant, modifier = Modifier.size(18.dp))
        }

        Spacer(Modifier.height(28.dp))
    }
}

@Composable
private fun AnnouncementPreviewRow(announcement: Announcement, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.lg)
            .background(CypherColors.SurfaceLow)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.lg)
            .clickable { onClick() }
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        ArtworkBanner(
            artKey = announcement.art,
            category = announcement.category,
            modifier = Modifier.width(64.dp).height(48.dp),
            corner = 8.dp
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(announcement.title, style = CypherType.titleMd, color = CypherColors.OnSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(formatDate(announcement.createdAt), style = CypherType.monoSm, color = CypherColors.OnSurfaceVariant)
        }
    }
}

@Composable
private fun PromoRow(sale: Sale, onOpenPlans: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.lg)
            .background(CypherColors.SurfaceLow)
            .border(1.dp, CypherColors.Primary.copy(alpha = 0.4f), CypherShapes.lg)
            .clickable { onOpenPlans() }
    ) {
        ArtworkBanner(
            artKey = sale.art,
            category = AnnouncementCategory.PROMO,
            modifier = Modifier.fillMaxWidth().height(96.dp),
            corner = 0.dp
        )
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("${sale.percentOff}%", style = CypherType.headlineMd, color = CypherColors.Primary, modifier = Modifier.width(50.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(sale.label, style = CypherType.titleMd, color = CypherColors.OnSurface)
                Text("Ends in ${daysUntil(sale.endsAt)}d · ${sale.subtitle}", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
            Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = CypherColors.OnSurfaceVariant, modifier = Modifier.size(18.dp))
        }
    }
}

// ---------------------------------------------------------------------------
// Plans & payment
// ---------------------------------------------------------------------------

@Composable
fun PlansScreen(offers: PublishedFeed<Sale>, onBack: () -> Unit) {
    var selectedId by remember { mutableStateOf(PLANS.first { it.highlight }.id) }
    val selected = PLANS.find { it.id == selectedId } ?: PLANS[1]
    val sale = bestSaleFor(selected.id, offers.items)
    val amount = discountedPrice(selected, sale)
    val full = selected.price

    Column(modifier = Modifier.fillMaxSize().background(CypherColors.Background)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CypherShapes.md)
                    .background(CypherColors.SurfaceContainer)
                    .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md)
                    .clickable { onBack() },
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = CypherColors.OnSurface, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
            Text("Plans & payment", style = CypherType.titleLg, color = CypherColors.OnSurface, modifier = Modifier.weight(1f))
            Pill(
                text = "SECURE",
                fg = CypherColors.OnSurfaceVariant,
                bg = CypherColors.SurfaceContainer,
                border = CypherColors.OutlineVariant,
                leading = { Icon(Icons.Filled.Lock, contentDescription = null, tint = CypherColors.Success, modifier = Modifier.size(12.dp)) }
            )
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
        ) {
            Text("Choose a plan", style = CypherType.displayLgMobile, color = CypherColors.OnSurface)
            Spacer(Modifier.height(4.dp))
            Text(
                "All plans unlock every bot feature. Only the duration changes.",
                style = CypherType.bodyMd,
                color = CypherColors.OnSurfaceVariant
            )
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf("24/7 Android Node", "42+ Plugins", "Priority Support").forEach { value ->
                    Pill(value, fg = CypherColors.OnSurface, bg = CypherColors.SurfaceLow, border = CypherColors.OutlineVariant)
                }
            }
            Spacer(Modifier.height(14.dp))

            FeedNotice(offers, "")
            if (sale != null) {
                SaleBanner(sale)
                Spacer(Modifier.height(12.dp))
            }

            PLANS.forEach { plan ->
                PlanCard(
                    plan = plan,
                    sale = bestSaleFor(plan.id, offers.items),
                    selected = plan.id == selectedId,
                    onClick = { selectedId = plan.id }
                )
                Spacer(Modifier.height(10.dp))
            }

            Spacer(Modifier.height(6.dp))
            Panel {
                Column(modifier = Modifier.padding(14.dp)) {
                    KeyValueRow("Plan", selected.name, mono = false)
                    KeyValueRow("Price", money(full))
                    if (sale != null) {
                        KeyValueRow("Discount", "-${money(full - amount)}", CypherColors.Success)
                    }
                    HorizontalDivider(color = CypherColors.OutlineVariant, modifier = Modifier.padding(vertical = 8.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Total", style = CypherType.titleLg, color = CypherColors.OnSurface)
                        Text(money(amount), style = CypherType.headlineMd, color = CypherColors.Primary)
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
        }

        Column(modifier = Modifier.fillMaxWidth().background(CypherColors.SurfaceLow)) {
            HorizontalDivider(color = CypherColors.OutlineVariant)
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                PrimaryButton(
                    text = "Payments coming soon",
                    icon = Icons.Filled.Lock, enabled = false
                ) {}
                Text(
                    "Renewal will be available when Paystack is connected.",
                    style = CypherType.monoSm,
                    color = CypherColors.OnSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }

}

@Composable
private fun PlanCard(plan: Plan, sale: Sale?, selected: Boolean, onClick: () -> Unit) {
    val price = discountedPrice(plan, sale)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.lg)
            .background(if (selected) CypherColors.SurfaceContainer else CypherColors.SurfaceLow)
            .border(if (selected) 2.dp else 1.dp, if (selected) CypherColors.Primary else CypherColors.OutlineVariant, CypherShapes.lg)
            .clickable { onClick() }
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(20.dp)
                .clip(CircleShape)
                .border(2.dp, if (selected) CypherColors.Primary else CypherColors.Outline, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            if (selected) {
                Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(CypherColors.Primary))
            }
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(plan.name, style = CypherType.titleLg, color = CypherColors.OnSurface)
                if (plan.badge != null) {
                    Spacer(Modifier.width(6.dp))
                    val popular = plan.highlight
                    Pill(
                        text = plan.badge,
                        fg = if (popular) CypherColors.OnPrimary else CypherColors.OnWarningContainer,
                        bg = if (popular) CypherColors.Primary else CypherColors.WarningContainer
                    )
                }
            }
            Text(plan.tagline, style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(money(price), style = CypherType.monoMd, color = CypherColors.OnSurface)
            if (sale != null) {
                Text(
                    money(plan.price),
                    style = CypherType.monoSm,
                    color = CypherColors.OnSurfaceVariant,
                    textDecoration = TextDecoration.LineThrough
                )
            }
        }
    }
}

@Composable
private fun SaleBanner(sale: Sale) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.md)
            .background(CypherColors.PrimaryContainer.copy(alpha = 0.5f))
            .border(1.dp, CypherColors.Primary.copy(alpha = 0.4f), CypherShapes.md)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text("${sale.percentOff}%", style = CypherType.headlineMd, color = CypherColors.Primary, modifier = Modifier.width(52.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(sale.label, style = CypherType.titleMd, color = CypherColors.OnSurface)
            Text("Ends in ${daysUntil(sale.endsAt)}d · auto-applied", style = CypherType.bodySm, color = CypherColors.OnPrimaryContainer)
        }
        Pill("APPLIED", fg = CypherColors.OnSuccessContainer, bg = CypherColors.SuccessContainer, border = CypherColors.Success.copy(alpha = 0.3f))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CheckoutSheet(
    plan: Plan,
    amount: Int,
    sale: Sale?,
    onDismiss: () -> Unit,
    onPurchased: (Plan) -> Unit,
    onDone: () -> Unit
) {
    var stage by remember { mutableStateOf("form") }

    LaunchedEffect(stage) {
        if (stage == "processing") {
            delay(1200)
            onPurchased(plan)
            stage = "success"
            delay(1400)
            onDone()
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = CypherColors.SurfaceContainer,
        contentColor = CypherColors.OnSurface
    ) {
        Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) {
            when (stage) {
                "form" -> {
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("Secure checkout", style = CypherType.titleLg, color = CypherColors.OnSurface)
                        Spacer(Modifier.weight(1f))
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Filled.Close, contentDescription = "Close", tint = CypherColors.OnSurface)
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    KeyValueRow("Plan", plan.name, mono = false)
                    KeyValueRow("Total", money(amount), CypherColors.Primary, bold = true)
                    if (sale != null) {
                        KeyValueRow("Sale", "${sale.label} · ${sale.percentOff}% off", CypherColors.Success)
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(
                        "You'll be redirected to Paystack's secure checkout. Paystack handles card, 3DS and OTP; the plan activates as soon as payment is confirmed.",
                        style = CypherType.bodyMd,
                        color = CypherColors.OnSurfaceVariant
                    )
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton("Continue to secure checkout") { stage = "processing" }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Demo preview. In production this opens Android Custom Tabs.",
                        style = CypherType.monoSm,
                        color = CypherColors.OnSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(18.dp))
                }
                "processing" -> {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CircularProgressIndicator(color = CypherColors.Primary)
                        Spacer(Modifier.height(14.dp))
                        Text("Opening secure checkout…", style = CypherType.titleMd, color = CypherColors.OnSurface)
                        Spacer(Modifier.height(4.dp))
                        Text("Confirming your payment, then activating your plan.", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
                    }
                }
                "success" -> {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Box(
                            modifier = Modifier
                                .size(56.dp)
                                .clip(CircleShape)
                                .background(CypherColors.SuccessContainer)
                                .border(1.dp, CypherColors.Success.copy(alpha = 0.4f), CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Filled.Check, contentDescription = null, tint = CypherColors.Success, modifier = Modifier.size(28.dp))
                        }
                        Spacer(Modifier.height(12.dp))
                        Text("Plan activated", style = CypherType.titleLg, color = CypherColors.OnSurface)
                        Spacer(Modifier.height(4.dp))
                        Text("${plan.name} added. Days left update immediately.", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Sales & promos
// ---------------------------------------------------------------------------

@Composable
fun PromosScreen(offers: PublishedFeed<Sale>, onOpenPlans: () -> Unit) {
    val sales = offers.items
    val soonestDays = sales.minOfOrNull { daysUntil(it.endsAt) } ?: 0L

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Sales & promos", style = CypherType.headlineLg, color = CypherColors.OnSurface)
                Text("Published offers for your plans", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
            Pill(
                text = "${sales.size} OFFERS",
                fg = CypherColors.OnPrimaryContainer,
                bg = CypherColors.PrimaryContainer,
                border = CypherColors.Primary.copy(alpha = 0.3f),
                leading = { Dot(CypherColors.Primary) }
            )
        }
        Spacer(Modifier.height(16.dp))

        FeedNotice(offers, "No active promos right now.")
        if (sales.isNotEmpty()) ArtworkBanner(
            artKey = sales.firstOrNull()?.art ?: "",
            category = AnnouncementCategory.PROMO,
            modifier = Modifier.fillMaxWidth().height(190.dp),
            corner = 24.dp,
            scrim = true
        ) {
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Pill("UP TO ${sales.maxOf { it.percentOff }}% OFF", fg = CypherColors.OnPrimary, bg = CypherColors.Primary)
                    Pill("Ends in ${soonestDays}d", fg = CypherColors.OnSurface, bg = CypherColors.SurfaceLowest.copy(alpha = 0.9f))
                }
                Text("Flash Node Deals", style = CypherType.displayLgMobile, color = CypherColors.OnSurface)
                Text(
                    "View the eligible plans and end dates below.",
                    style = CypherType.bodySm,
                    color = CypherColors.OnSurfaceVariant
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        sales.forEach { sale ->
            PromoDealCard(sale, onOpenPlans)
            Spacer(Modifier.height(12.dp))
        }

        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun CountdownLabel(endsAt: Long) {
    var now by remember(endsAt) { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(endsAt) {
        while (true) {
            now = System.currentTimeMillis()
            if (now >= endsAt) break
            delay(1000L)
        }
    }
    val left = (endsAt - now).coerceAtLeast(0L) / 1000L
    val d = left / 86400L
    val h = (left % 86400L) / 3600L
    val m = (left % 3600L) / 60L
    val s = left % 60L
    val text = when {
        left <= 0L -> "Ended"
        d > 0 -> "Ends in ${d}d ${h}h ${m}m"
        h > 0 -> "Ends in ${h}h ${m}m ${s}s"
        else -> "Ends in ${m}m ${s}s"
    }
    Text(text, style = CypherType.monoSm, color = CypherColors.OnSurfaceVariant)
}

@Composable
private fun PromoDealCard(sale: Sale, onOpenPlans: () -> Unit) {
    val plan = PLANS.find { it.id == sale.appliesTo }
    val accent = CypherColors.Primary

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.lg)
            .background(CypherColors.SurfaceContainer)
            .border(1.dp, accent.copy(alpha = 0.4f), CypherShapes.lg)
    ) {
        ArtworkBanner(
            artKey = sale.art,
            category = AnnouncementCategory.PROMO,
            modifier = Modifier.fillMaxWidth().height(110.dp),
            corner = 0.dp
        )
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(sale.label, style = CypherType.headlineMd, color = CypherColors.OnSurface)
                    Text("Eligible: ${sale.subtitle}", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
                    CountdownLabel(sale.endsAt)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text("${sale.percentOff}%", style = CypherType.displayLgMobile, color = accent)
                    Text("OFF", style = CypherType.labelSm, color = CypherColors.OnSurfaceVariant)
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Pill(
                    text = if (sale.maxUses > 0) "${sale.uses} of ${sale.maxUses} buyers" else "Unlimited buyers",
                    fg = CypherColors.OnSurface,
                    bg = CypherColors.SurfaceLow,
                    border = CypherColors.OutlineVariant
                )
                if (sale.maxUses > 0) Pill(
                    text = "${(sale.maxUses - sale.uses).coerceAtLeast(0)} left",
                    fg = CypherColors.OnPrimaryContainer,
                    bg = CypherColors.PrimaryContainer
                )
            }

            if (plan != null) KeyValueRow(plan.name, money(discountedPrice(plan, sale)), accent)
            PrimaryButton("View eligible plans", icon = Icons.AutoMirrored.Filled.ArrowForward, onClick = onOpenPlans)
        }
    }
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

@Composable
fun AnnouncementsScreen(
    posts: PublishedFeed<Announcement>,
    offers: PublishedFeed<Sale>,
    onOpenPlans: () -> Unit,
    onOpenPromos: () -> Unit
) {
    var filter by remember { mutableStateOf<AnnouncementCategory?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Announcements", style = CypherType.headlineLg, color = CypherColors.OnSurface)
                Text("Updates from CYPHER MD", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
        }

        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            FilterChip("All", filter == null) { filter = null }
            FilterChip("Releases", filter == AnnouncementCategory.RELEASE) { filter = AnnouncementCategory.RELEASE }
            FilterChip("Promos", filter == AnnouncementCategory.PROMO) { filter = AnnouncementCategory.PROMO }
            FilterChip("System", filter == AnnouncementCategory.MAINTENANCE) { filter = AnnouncementCategory.MAINTENANCE }
        }

        if (filter == null || filter == AnnouncementCategory.PROMO) {
            Spacer(Modifier.height(14.dp))
            SectionTitle("Sales & promos", actionLabel = "View all", onAction = onOpenPromos)
            Spacer(Modifier.height(8.dp))
            FeedNotice(offers, "No active promos right now.")
            val shownOffers = if (filter == AnnouncementCategory.PROMO) offers.items else offers.items.take(2)
            shownOffers.forEach { sale ->
                PromoRow(sale, onOpenPlans)
                Spacer(Modifier.height(8.dp))
            }
            Spacer(Modifier.height(6.dp))
            HorizontalDivider(color = CypherColors.OutlineVariant)
        }

        Spacer(Modifier.height(14.dp))
        FeedNotice(posts, "No announcements yet.")
        val visible = posts.items.filter { filter == null || it.category == filter }
        if (posts.items.isNotEmpty() && visible.isEmpty()) Text("No posts in this category.", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
        visible.forEach { announcement ->
            AnnouncementCard(announcement)
            Spacer(Modifier.height(10.dp))
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun FeedNotice(feed: PublishedFeed<*>, empty: String) {
    val text = feed.hint ?: empty.takeIf { feed.items.isEmpty() }
    if (!text.isNullOrEmpty()) Text(text, style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
    feed.retry?.let { GhostButton("Retry", onClick = it) }
}

@Composable
private fun FilterChip(text: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(CypherShapes.pill)
            .background(if (selected) CypherColors.Primary else CypherColors.SurfaceContainer)
            .then(if (selected) Modifier else Modifier.border(1.dp, CypherColors.OutlineVariant, CypherShapes.pill))
            .clickable { onClick() }
            .padding(horizontal = 14.dp, vertical = 7.dp)
    ) {
        Text(
            text,
            style = CypherType.labelMd,
            color = if (selected) CypherColors.OnPrimary else CypherColors.OnSurfaceVariant
        )
    }
}

@Composable
private fun AnnouncementCard(announcement: Announcement) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(CypherShapes.lg)
            .background(CypherColors.SurfaceLow)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.lg)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            when (announcement.category) {
                AnnouncementCategory.RELEASE -> Pill(
                    announcement.category.label,
                    fg = CypherColors.OnTertiaryContainer, bg = CypherColors.TertiaryContainer
                )
                AnnouncementCategory.PROMO -> Pill(
                    announcement.category.label,
                    fg = CypherColors.OnPrimaryContainer, bg = CypherColors.PrimaryContainer
                )
                AnnouncementCategory.MAINTENANCE -> Pill(
                    announcement.category.label,
                    fg = CypherColors.OnWarningContainer, bg = CypherColors.WarningContainer
                )
            }
            Spacer(Modifier.weight(1f))
            Text(formatDate(announcement.createdAt), style = CypherType.monoSm, color = CypherColors.OnSurfaceVariant)
        }
        Text(announcement.title, style = CypherType.titleLg, color = CypherColors.OnSurface)
        ArtworkBanner(
            artKey = announcement.art,
            category = announcement.category,
            modifier = Modifier.fillMaxWidth().height(150.dp)
        )
        Text(announcement.message, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant)
    }
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

/** Renders an artwork image embedded in the APK (drawable `art_<key>`) with text drawn on top. */
@Composable
private fun ArtworkBanner(
    artKey: String,
    category: AnnouncementCategory,
    modifier: Modifier = Modifier,
    corner: Dp = 12.dp,
    scrim: Boolean = false,
    content: @Composable BoxScope.() -> Unit = {}
) {
    val context = LocalContext.current
    val key = artKey.ifBlank { category.name.lowercase() }.trim().lowercase()
    val resId = remember(key) {
        context.resources.getIdentifier("art_$key", "drawable", context.packageName)
    }
    Box(modifier = modifier.clip(RoundedCornerShape(corner))) {
        if (resId != 0) {
            Image(
                painter = painterResource(resId),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize()
            )
            if (scrim) Box(
                modifier = Modifier.matchParentSize().background(
                    Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.72f)))
                )
            )
        } else {
            Box(modifier = Modifier.matchParentSize().background(Brush.linearGradient(announcementGradient(category))))
            Icon(
                imageVector = announcementIcon(category),
                contentDescription = null,
                tint = Color.White.copy(alpha = 0.14f),
                modifier = Modifier.align(Alignment.BottomEnd).size(120.dp).padding(8.dp)
            )
        }
        content()
    }
}

private fun announcementGradient(category: AnnouncementCategory): List<Color> = when (category) {
    AnnouncementCategory.RELEASE -> listOf(Color(0xFF12405A), Color(0xFF0C2D3E))
    AnnouncementCategory.PROMO -> listOf(Color(0xFF6B2A00), Color(0xFF3B1800))
    AnnouncementCategory.MAINTENANCE -> listOf(Color(0xFF4A3406), Color(0xFF382304))
}

private fun announcementIcon(category: AnnouncementCategory): ImageVector = when (category) {
    AnnouncementCategory.RELEASE -> Icons.Filled.Campaign
    AnnouncementCategory.PROMO -> Icons.Filled.LocalOffer
    AnnouncementCategory.MAINTENANCE -> Icons.Filled.Build
}

@Composable
fun LogoutScreen(onCancel: () -> Unit, onLogout: () -> Unit) {
    Box(modifier = Modifier.fillMaxSize().background(CypherColors.Background), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(68.dp)
                    .clip(CircleShape)
                    .background(CypherColors.SurfaceContainer)
                    .border(1.dp, CypherColors.OutlineVariant, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Filled.Logout, contentDescription = null, tint = CypherColors.OnSurface, modifier = Modifier.size(26.dp))
            }
            Text("Log out of CYPHER MD?", style = CypherType.headlineMd, color = CypherColors.OnSurface)
            Text(
                "Your plan and device binding stay on the account. You can sign back in anytime.",
                style = CypherType.bodyMd,
                color = CypherColors.OnSurfaceVariant,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(6.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(CypherShapes.md)
                    .background(CypherColors.ErrorContainer)
                    .border(1.dp, CypherColors.Error.copy(alpha = 0.4f), CypherShapes.md)
                    .clickable { onLogout() },
                contentAlignment = Alignment.Center
            ) {
                Text("Log out", style = CypherType.labelLg, color = CypherColors.OnErrorContainer)
            }
            GhostButton("Cancel") { onCancel() }
        }
    }
}
