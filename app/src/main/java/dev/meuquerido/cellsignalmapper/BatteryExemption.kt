package dev.meuquerido.cellsignalmapper

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource

/**
 * True while the app is under battery optimization. With the screen off on battery, Android then
 * pauses the logger despite its wake lock, so the app asks to be exempted when logging starts.
 */
fun batteryExemptionDue(context: Context): Boolean =
    !context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

/**
 * The screen where the person exempts the app: the system's battery optimization list, or the
 * app's own settings page on phones where nothing opens that list.
 */
fun batteryExemptionSettings(context: Context): Intent {
    val list = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
    if (list.resolveActivity(context.packageManager) != null) return list
    return Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
}

/** Explains why the app should run without battery optimization; logging has already started. */
@Composable
fun BatteryExemptionDialog(onOpenSettings: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = onOpenSettings) {
                Text(stringResource(R.string.battery_exemption_open))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.not_now))
            }
        },
        text = { Text(stringResource(R.string.battery_exemption_text)) }
    )
}
