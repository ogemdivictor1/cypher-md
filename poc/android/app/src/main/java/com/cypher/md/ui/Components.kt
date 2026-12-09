package com.cypher.md.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cypher.md.ui.theme.CypherColors
import com.cypher.md.ui.theme.CypherShapes
import com.cypher.md.ui.theme.CypherType
import com.cypher.md.ui.theme.SpaceMono

enum class Tab { Node, Updates, Promos, Profile }

private data class NavItem(val tab: Tab, val label: String, val on: ImageVector, val off: ImageVector)

private val NAV_ITEMS = listOf(
    NavItem(Tab.Node, "Node", Icons.Filled.Dns, Icons.Outlined.Dns),
    NavItem(Tab.Updates, "Updates", Icons.Filled.Campaign, Icons.Outlined.Campaign),
    NavItem(Tab.Promos, "Promos", Icons.Filled.LocalOffer, Icons.Outlined.LocalOffer),
    NavItem(Tab.Profile, "Profile", Icons.Filled.Person, Icons.Outlined.Person)
)

@Composable
fun BottomNavBar(current: Tab, onSelect: (Tab) -> Unit) {
    Column(modifier = Modifier.fillMaxWidth().background(CypherColors.SurfaceLow)) {
        HorizontalDivider(color = CypherColors.OutlineVariant)
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            NAV_ITEMS.forEach { item ->
                val selected = current == item.tab
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .clip(CypherShapes.md)
                        .background(if (selected) CypherColors.PrimaryContainer else Color.Transparent)
                        .clickable { onSelect(item.tab) }
                        .padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Icon(
                        imageVector = if (selected) item.on else item.off,
                        contentDescription = item.label,
                        tint = if (selected) CypherColors.OnPrimaryContainer else CypherColors.OnSurfaceVariant,
                        modifier = Modifier.size(21.dp)
                    )
                    Text(
                        text = item.label,
                        style = CypherType.labelSm,
                        color = if (selected) CypherColors.OnPrimaryContainer else CypherColors.OnSurfaceVariant
                    )
                }
            }
        }
    }
}

@Composable
fun PrimaryButton(
    text: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(52.dp)
            .clip(CypherShapes.md)
            .background(if (enabled) CypherColors.Primary else CypherColors.SurfaceHigh)
            .clickable(enabled = enabled) { onClick() },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = CypherColors.OnPrimary, modifier = Modifier.size(19.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(
            text = text,
            style = CypherType.labelLg,
            color = if (enabled) CypherColors.OnPrimary else CypherColors.OnSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun GhostButton(
    text: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    border: Color = CypherColors.OutlineVariant,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(CypherShapes.md)
            .background(CypherColors.SurfaceLow)
            .border(1.dp, border, CypherShapes.md)
            .clickable(enabled = enabled) { onClick() },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = CypherColors.OnSurfaceVariant, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = CypherType.labelLg, color = CypherColors.OnSurfaceVariant)
    }
}

@Composable
fun Pill(
    text: String,
    modifier: Modifier = Modifier,
    fg: Color = CypherColors.OnSurfaceVariant,
    bg: Color = CypherColors.SurfaceContainer,
    border: Color? = null,
    leading: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = modifier
            .clip(CypherShapes.pill)
            .background(bg)
            .then(if (border != null) Modifier.border(1.dp, border, CypherShapes.pill) else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        if (leading != null) leading()
        Text(text, style = CypherType.labelSm, color = fg)
    }
}

@Composable
fun Dot(color: Color, size: Dp = 8.dp) {
    Box(modifier = Modifier.size(size).clip(CypherShapes.pill).background(color))
}

@Composable
fun IconSquare(
    icon: ImageVector,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    fg: Color = CypherColors.OnPrimaryContainer,
    bg: Color = CypherColors.PrimaryContainer
) {
    Box(
        modifier = modifier
            .size(size)
            .clip(CypherShapes.md)
            .background(bg),
        contentAlignment = Alignment.Center
    ) {
        Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(size * 0.5f))
    }
}

@Composable
fun SectionTitle(
    title: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(title, style = CypherType.titleLg, color = CypherColors.OnSurface, modifier = Modifier.weight(1f))
        if (actionLabel != null && onAction != null) {
            Text(
                text = actionLabel,
                style = CypherType.labelMd,
                color = CypherColors.Primary,
                modifier = Modifier.clip(CypherShapes.sm).clickable { onAction() }.padding(4.dp)
            )
        }
    }
}

@Composable
fun Panel(
    modifier: Modifier = Modifier,
    background: Color = CypherColors.SurfaceLow,
    border: Color? = CypherColors.OutlineVariant,
    corner: Dp = 16.dp,
    content: @Composable () -> Unit
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(corner))
            .background(background)
            .then(if (border != null) Modifier.border(1.dp, border, RoundedCornerShape(corner)) else Modifier)
    ) {
        content()
    }
}

@Composable
fun StatTile(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(CypherShapes.md)
            .background(CypherColors.SurfaceLowest)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md)
            .padding(horizontal = 10.dp, vertical = 9.dp)
            .fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Text(label, style = CypherType.labelSm, color = CypherColors.OnSurfaceVariant)
        Text(value, style = CypherType.monoMd, color = CypherColors.OnSurface)
    }
}

/** Gradient banner that stands in for the remote marketing imagery in the mocks. */
@Composable
fun BannerArt(
    colors: List<Color>,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    corner: Dp = 12.dp,
    content: @Composable (BoxScope.() -> Unit)? = null
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(corner))
            .background(Brush.linearGradient(colors))
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = Color.White.copy(alpha = 0.14f),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .size(120.dp)
                .padding(8.dp)
        )
        content?.invoke(this)
    }
}

typealias BoxScope = androidx.compose.foundation.layout.BoxScope

@Composable
fun KeyValueRow(
    label: String,
    value: String,
    valueColor: Color = CypherColors.OnSurface,
    mono: Boolean = true,
    bold: Boolean = false
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant)
        Text(
            text = value,
            style = when {
                bold -> CypherType.titleLg
                mono -> CypherType.monoMd
                else -> CypherType.titleMd
            },
            color = valueColor,
            fontWeight = if (bold) FontWeight.Bold else null
        )
    }
}

@Composable
fun AccountRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: (() -> Unit)? = null,
    danger: Boolean = false,
    trailing: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = onClick != null) { onClick?.invoke() }
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconSquare(
            icon = icon,
            size = 40.dp,
            fg = if (danger) CypherColors.OnErrorContainer else CypherColors.OnPrimaryContainer,
            bg = if (danger) CypherColors.ErrorContainer else CypherColors.PrimaryContainer
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = CypherType.titleMd, color = if (danger) CypherColors.OnErrorContainer else CypherColors.OnSurface)
            Text(subtitle, style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
        }
        if (trailing != null) trailing()
    }
}

@Composable
fun Mono(text: String, modifier: Modifier = Modifier, color: Color = CypherColors.OnSurface, bold: Boolean = false) {
    Text(
        text = text,
        modifier = modifier,
        color = color,
        fontFamily = SpaceMono,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        fontSize = CypherType.monoSm.fontSize,
        lineHeight = CypherType.monoSm.lineHeight
    )
}
