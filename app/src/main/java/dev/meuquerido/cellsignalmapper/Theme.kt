package dev.meuquerido.cellsignalmapper

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.dp

/**
 * Material's scheme from [palette]. Dialogs take their container from `surfaceContainerHigh`, so
 * they are [Palette.face] cards like the screen's.
 */
private fun colorScheme(palette: Palette, dark: Boolean) = with(palette) {
    if (dark) {
        darkColorScheme(
            primary = teal, onPrimary = onTeal, secondary = inkSoft, background = mist,
            onBackground = ink, surface = face, onSurface = ink, onSurfaceVariant = inkSoft,
            surfaceContainerHigh = face, error = sos,
        )
    } else {
        lightColorScheme(
            primary = teal, onPrimary = onTeal, secondary = inkSoft, background = mist,
            onBackground = ink, surface = face, onSurface = ink, onSurfaceVariant = inkSoft,
            surfaceContainerHigh = face, error = sos,
        )
    }
}

/** Dialogs use `extraLarge`: the 20 dp corners of the screen's large cards. */
private val CardShapes = Shapes(extraLarge = RoundedCornerShape(20.dp))

/** [LightPalette], or [DarkPalette] when [darkTheme], which follows the phone. */
@Composable
fun CellSignalMapperTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val palette = if (darkTheme) DarkPalette else LightPalette
    CompositionLocalProvider(LocalPalette provides palette) {
        MaterialTheme(
            colorScheme = colorScheme(palette, darkTheme),
            shapes = CardShapes,
            typography = Typography,
            content = content
        )
    }
}
