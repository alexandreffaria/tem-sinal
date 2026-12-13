package dev.meuquerido.cellsignalmapper

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

/** With the phone in dark mode, the screen and its dialogs are dark: only text and lines are light. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w400dp-h866dp-night-xxhdpi")
class DarkThemeTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    /** The share of the screen's and the dialog's pixels that are light, with the theme dark or not. */
    private fun lightShares(darkTheme: Boolean): List<Double> {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CellSignalMapperTheme(darkTheme) {
                MainScreen(LoggerUiState(), null, {}, {}, {}, {}, { it(null) })
                SharingDialog(onDismiss = {})
            }
        }
        compose.mainClock.advanceTimeByFrame()
        val windows = listOfNotNull(compose.activity.window.decorView, ShadowDialog.getLatestDialog()?.window?.decorView)
        assertEquals(2, windows.size)
        return windows.map { window -> compose.runOnUiThread { lightShare(draw(window)) } }
    }

    private fun draw(view: View): Bitmap =
        Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }

    /** Light: brighter than the middle grey, as every light surface is and no dark one. */
    private fun lightShare(image: Bitmap): Double {
        val pixels = IntArray(image.width * image.height)
        image.getPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
        return pixels.count { Color.luminance(it) > 0.5f }.toDouble() / pixels.size
    }

    @Test
    fun darkModeHasNoLightSurfaces() {
        assertTrue(lightShares(darkTheme = true).all { it < 0.1 })
    }

    @Test
    fun lightModeIsLight() {
        assertTrue(lightShares(darkTheme = false).all { it > 0.5 })
    }
}
