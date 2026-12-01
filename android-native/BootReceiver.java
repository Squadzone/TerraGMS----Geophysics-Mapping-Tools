package id.terragmt.indonesia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

/**
 * Restarts BMKG EarthquakeMonitorService automatically after device reboot or APK update
 * when real-time monitoring is enabled.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(
                EarthquakeMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", false)) {
            return;
        }

        Intent serviceIntent = new Intent(context, EarthquakeMonitorService.class);
        serviceIntent.setAction(EarthquakeMonitorService.ACTION_START_MONITOR);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
        } catch (Exception ignored) {
            // Android 15+ may restrict dataSync FGS on boot unless battery optimization is exempted
        }
    }
}
