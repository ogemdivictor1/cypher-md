package com.cypher.md.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cypher.md.R

/**
 * Full design-token palette taken from the Stitch / Material 3 export
 * (the HTML mockups in ui-implementation). This is the single source of truth for color.
 */
object CypherColors {
    val Primary = Color(0xFFFF6B00)
    val OnPrimary = Color(0xFF140700)
    val PrimaryContainer = Color(0xFF3B1800)
    val OnPrimaryContainer = Color(0xFFFFB693)

    val Secondary = Color(0xFFFFB693)
    val OnSecondary = Color(0xFF351000)
    val SecondaryContainer = Color(0xFF261B16)
    val OnSecondaryContainer = Color(0xFFFFDBCC)

    val Tertiary = Color(0xFF38BDF8)
    val OnTertiary = Color(0xFF041E2B)
    val TertiaryContainer = Color(0xFF0C2D3E)
    val OnTertiaryContainer = Color(0xFFBAE6FD)

    val Success = Color(0xFF10B981)
    val OnSuccess = Color(0xFF022C22)
    val SuccessContainer = Color(0xFF063729)
    val OnSuccessContainer = Color(0xFF6EE7B7)

    val Warning = Color(0xFFF59E0B)
    val OnWarning = Color(0xFF1F1200)
    val WarningContainer = Color(0xFF382304)
    val OnWarningContainer = Color(0xFFFDE68A)

    val Error = Color(0xFFF87171)
    val OnError = Color(0xFF2D0606)
    val ErrorContainer = Color(0xFF3F1215)
    val OnErrorContainer = Color(0xFFFECACA)

    val Background = Color(0xFF0B0D12)
    val OnBackground = Color(0xFFF3F5F9)

    val SurfaceLowest = Color(0xFF07080C)
    val SurfaceLow = Color(0xFF12151E)
    val SurfaceContainer = Color(0xFF181C28)
    val SurfaceHigh = Color(0xFF202636)
    val SurfaceHighest = Color(0xFF2A3145)

    val OnSurface = Color(0xFFF3F5F9)
    val OnSurfaceVariant = Color(0xFF9BA3B8)
    val Outline = Color(0xFF5D667E)
    val OutlineVariant = Color(0xFF262C3D)

    // Backwards-compatible aliases used across older code.
    val Orange = Primary
    val Black = Background
    val Panel = SurfaceLow
    val Panel2 = SurfaceContainer
    val Border = OutlineVariant
    val Text = OnSurface
    val Muted = OnSurfaceVariant
    val Green = Success
    val Red = Error
    val OnOrange = OnPrimary
}

val SpaceGrotesk = FontFamily(
    Font(R.font.space_grotesk, FontWeight.Normal),
    Font(R.font.space_grotesk, FontWeight.Medium),
    Font(R.font.space_grotesk, FontWeight.SemiBold),
    Font(R.font.space_grotesk, FontWeight.Bold),
)

val Ubuntu = FontFamily(
    Font(R.font.ubuntu_regular, FontWeight.Normal),
    Font(R.font.ubuntu_medium, FontWeight.Medium),
    Font(R.font.ubuntu_bold, FontWeight.Bold),
)

val SpaceMono = FontFamily(
    Font(R.font.space_mono_regular, FontWeight.Normal),
    Font(R.font.space_mono_bold, FontWeight.Bold),
)

/** Named text styles matching the design token scale. */
object CypherType {
    val displayLg = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.Bold,
        fontSize = 34.sp, lineHeight = 40.sp, letterSpacing = (-0.75).sp
    )
    val displayLgMobile = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.Bold,
        fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp
    )
    val headlineLg = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.Bold,
        fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.3).sp
    )
    val headlineMd = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 20.sp, lineHeight = 26.sp, letterSpacing = (-0.2).sp
    )
    val titleLg = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 17.sp, lineHeight = 22.sp, letterSpacing = (-0.1).sp
    )
    val titleMd = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp, lineHeight = 20.sp
    )
    val bodyLg = TextStyle(
        fontFamily = Ubuntu, fontWeight = FontWeight.Normal,
        fontSize = 15.sp, lineHeight = 22.sp
    )
    val bodyMd = TextStyle(
        fontFamily = Ubuntu, fontWeight = FontWeight.Normal,
        fontSize = 14.sp, lineHeight = 20.sp
    )
    val bodySm = TextStyle(
        fontFamily = Ubuntu, fontWeight = FontWeight.Normal,
        fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.1.sp
    )
    val labelLg = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp, lineHeight = 18.sp, letterSpacing = 0.2.sp
    )
    val labelMd = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.3.sp
    )
    val labelSm = TextStyle(
        fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.4.sp
    )
    val monoMd = TextStyle(
        fontFamily = SpaceMono, fontWeight = FontWeight.Bold,
        fontSize = 13.sp, lineHeight = 18.sp
    )
    val monoSm = TextStyle(
        fontFamily = SpaceMono, fontWeight = FontWeight.Normal,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.2.sp
    )
}

object CypherShapes {
    val sm = RoundedCornerShape(6.dp)
    val def = RoundedCornerShape(10.dp)
    val md = RoundedCornerShape(12.dp)
    val lg = RoundedCornerShape(16.dp)
    val xl = RoundedCornerShape(24.dp)
    val pill = RoundedCornerShape(999.dp)
}

private val DarkColors = darkColorScheme(
    primary = CypherColors.Primary,
    onPrimary = CypherColors.OnPrimary,
    primaryContainer = CypherColors.PrimaryContainer,
    onPrimaryContainer = CypherColors.OnPrimaryContainer,
    secondary = CypherColors.Secondary,
    onSecondary = CypherColors.OnSecondary,
    secondaryContainer = CypherColors.SecondaryContainer,
    onSecondaryContainer = CypherColors.OnSecondaryContainer,
    tertiary = CypherColors.Tertiary,
    onTertiary = CypherColors.OnTertiary,
    tertiaryContainer = CypherColors.TertiaryContainer,
    onTertiaryContainer = CypherColors.OnTertiaryContainer,
    background = CypherColors.Background,
    onBackground = CypherColors.OnBackground,
    surface = CypherColors.Background,
    onSurface = CypherColors.OnSurface,
    surfaceVariant = CypherColors.SurfaceContainer,
    onSurfaceVariant = CypherColors.OnSurfaceVariant,
    surfaceContainerLowest = CypherColors.SurfaceLowest,
    surfaceContainerLow = CypherColors.SurfaceLow,
    surfaceContainer = CypherColors.SurfaceContainer,
    surfaceContainerHigh = CypherColors.SurfaceHigh,
    surfaceContainerHighest = CypherColors.SurfaceHighest,
    outline = CypherColors.Outline,
    outlineVariant = CypherColors.OutlineVariant,
    error = CypherColors.Error,
    onError = CypherColors.OnError,
    errorContainer = CypherColors.ErrorContainer,
    onErrorContainer = CypherColors.OnErrorContainer
)

private val CypherTypography = Typography(
    displayLarge = CypherType.displayLg,
    headlineLarge = CypherType.headlineLg,
    headlineMedium = CypherType.headlineMd,
    titleLarge = CypherType.titleLg,
    titleMedium = CypherType.titleMd,
    bodyLarge = CypherType.bodyLg,
    bodyMedium = CypherType.bodyMd,
    bodySmall = CypherType.bodySm,
    labelLarge = CypherType.labelLg,
    labelMedium = CypherType.labelMd,
    labelSmall = CypherType.labelSm
)

private val CypherMaterialShapes = Shapes(
    extraSmall = CypherShapes.sm,
    small = CypherShapes.def,
    medium = CypherShapes.md,
    large = CypherShapes.lg,
    extraLarge = CypherShapes.xl
)

@Composable
fun CypherTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = DarkColors,
        typography = CypherTypography,
        shapes = CypherMaterialShapes,
        content = content
    )
}
