package dev.meuquerido.cellsignalmapper

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * The Neblina colors. Every text color reads at 4.5:1 or more on the mist, the hills and the
 * cards it sits on.
 */
data class Palette(
    /** The screen's background, the mist above the hills; also `@color/mist` in `colors.xml`. */
    val mist: Color,
    /** The hill bands, far to near, and the pines on them. */
    val hillFar: Color,
    val hillMiddle: Color,
    val hillNear: Color,
    val pine: Color,
    val ink: Color,
    val inkSoft: Color,
    val inkMuted: Color,
    val birdInk: Color,
    /** The accent: the button ring, links and signal bars. */
    val teal: Color,
    /** Text and icons on [teal]. */
    val onTeal: Color,
    /** Emergency calls only; never the accent. */
    val sos: Color,
    /** The round button's face, and dialogs. */
    val face: Color,
    /** Cards: [face] at 85 % opacity. */
    val card: Color,
    /** The recording pill: [face] at 70 % opacity. */
    val pill: Color,
    val divider: Color,
    /** A signal bar that is not lit. */
    val barOff: Color,
)

val LightPalette = Palette(
    mist = Color(0xFFE6ECEA),
    hillFar = Color(0xFFD6E0DD),
    hillMiddle = Color(0xFFC6D3CF),
    hillNear = Color(0xFFB3C4BF),
    pine = Color(0xFF9FB3AD),
    ink = Color(0xFF1F2B2C),
    inkSoft = Color(0xFF3F4F50),
    inkMuted = Color(0xFF5C6B6C),
    birdInk = Color(0xFF4B5D5E),
    teal = Color(0xFF2E6468),
    onTeal = Color.White,
    sos = Color(0xFFB5541E),
    face = Color.White,
    card = Color(0xD9FFFFFF),
    pill = Color(0xB3FFFFFF),
    divider = Color(0xFFE1E8E6),
    barOff = Color(0xFFC6D3CF),
)

/** The same hills at night: dark mist, light ink, a lighter teal and sos. */
val DarkPalette = Palette(
    mist = Color(0xFF121A1B),
    hillFar = Color(0xFF1A2526),
    hillMiddle = Color(0xFF213032),
    hillNear = Color(0xFF283A3C),
    pine = Color(0xFF34494B),
    ink = Color(0xFFE3EBE9),
    inkSoft = Color(0xFFBCCAC8),
    inkMuted = Color(0xFF93A3A2),
    birdInk = Color(0xFF7F9392),
    teal = Color(0xFF7FB8BB),
    onTeal = Color(0xFF0F2224),
    sos = Color(0xFFF08A55),
    face = Color(0xFF1E2A2B),
    card = Color(0xD91E2A2B),
    pill = Color(0xB31E2A2B),
    divider = Color(0xFF2C3A3B),
    barOff = Color(0xFF3A4C4E),
)

internal val LocalPalette = staticCompositionLocalOf { LightPalette }

/** The palette [CellSignalMapperTheme] picks: [DarkPalette] when the phone is in dark mode. */
val Neblina: Palette
    @Composable
    @ReadOnlyComposable
    get() = LocalPalette.current
