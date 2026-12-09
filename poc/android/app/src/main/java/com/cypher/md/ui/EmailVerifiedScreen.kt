package com.cypher.md.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.cypher.md.ui.theme.CypherColors
import com.cypher.md.ui.theme.CypherShapes
import com.cypher.md.ui.theme.CypherType

@Composable
internal fun EmailVerifiedScreen(email: String, status: String, busy: Boolean, onContinue: () -> Unit, onSwitch: () -> Unit) {
    AuthStatusLayout(
        title = "Email verified", eyebrow = "CYPHER MD · ACCOUNT VERIFIED", badge = Icons.Filled.Verified,
        subtitle = {
            Text(buildAnnotatedString {
                append("Your address ")
                withStyle(CypherType.monoMd.toSpanStyle().copy(color = CypherColors.OnSurface)) { append(email) }
                append(" is confirmed and ready.")
            }, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant, textAlign = TextAlign.Center)
        },
        footer = { FooterLink("Want to switch accounts?", "Sign in", onSwitch, enabled = !busy) }
    ) {
        Row(Modifier.fillMaxWidth().background(CypherColors.SurfaceContainer, CypherShapes.md)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md).padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.CheckCircle, null, Modifier.size(18.dp), tint = CypherColors.Success)
            Column(Modifier.weight(1f)) {
                Text("Account status", style = CypherType.titleMd, color = CypherColors.OnSurface)
                Text(status, style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
            Pill("VERIFIED", fg = CypherColors.OnSuccessContainer, bg = CypherColors.SuccessContainer)
        }
        PrimaryButton(if (busy) "Checking account…" else "Continue to Bot Node", enabled = !busy, onClick = onContinue)
    }
}
