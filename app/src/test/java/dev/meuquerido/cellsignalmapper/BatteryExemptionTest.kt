package dev.meuquerido.cellsignalmapper

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class BatteryExemptionTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun exempt(ignoring: Boolean) = shadowOf(context.getSystemService(PowerManager::class.java))
        .setIgnoringBatteryOptimizations(context.packageName, ignoring)

    @Test
    fun asksOnlyWhileUnderBatteryOptimization() {
        exempt(false)
        assertTrue(batteryExemptionDue(context))

        exempt(true)
        assertFalse(batteryExemptionDue(context))
    }

    @Test
    fun opensTheBatteryOptimizationListWhenThePhoneHasOne() {
        val settings = ComponentName("com.android.settings", "BatteryOptimization")
        shadowOf(context.packageManager).apply {
            addActivityIfNotPresent(settings)
            val filter = IntentFilter(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            filter.addCategory(Intent.CATEGORY_DEFAULT)
            addIntentFilterForActivity(settings, filter)
        }

        assertEquals(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS, batteryExemptionSettings(context).action)
    }

    @Test
    fun opensTheAppSettingsWithoutThatList() {
        val intent = batteryExemptionSettings(context)

        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, intent.action)
        assertEquals("package:${context.packageName}", intent.dataString)
    }
}
