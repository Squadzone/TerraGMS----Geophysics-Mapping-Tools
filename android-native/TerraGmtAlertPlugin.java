package id.terragmt.indonesia;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Capacitor plugin bridging TerraGMT web UI with Android ForegroundService,
 * battery optimization exemption, Android 13-16 notification permissions,
 * and MediaStore PNG/SVG file export.
 */
@CapacitorPlugin(name = "TerraGmtAlert")
public class TerraGmtAlertPlugin extends Plugin {

    private static final int REQ_NOTIF_PERM = 51001;

    @PluginMethod
    public void syncConfig(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(
                EarthquakeMonitorService.PREFS_NAME, Context.MODE_PRIVATE);

        boolean enabled = call.getBoolean("enabled", false);
        String mode = call.getString("mode", "both");
        String feed = call.getString("feed", "ql");
        double west = call.getDouble("west", 94.0);
        double east = call.getDouble("east", 142.0);
        double south = call.getDouble("south", -12.0);
        double north = call.getDouble("north", 7.0);
        double userLat = call.getDouble("userLat", 3.59);
        double userLon = call.getDouble("userLon", 98.67);
        int radiusKm = call.getInt("radiusKm", 250);
        double minMag = call.getDouble("minMag", 4.5);
        int maxDepth = call.getInt("maxDepth", 300);
        int intervalSec = call.getInt("intervalSec", 30);

        prefs.edit()
                .putBoolean("enabled", enabled)
                .putString("mode", mode)
                .putString("feed", feed)
                .putLong("westBits", Double.doubleToRawLongBits(west))
                .putLong("eastBits", Double.doubleToRawLongBits(east))
                .putLong("southBits", Double.doubleToRawLongBits(south))
                .putLong("northBits", Double.doubleToRawLongBits(north))
                .putLong("userLatBits", Double.doubleToRawLongBits(userLat))
                .putLong("userLonBits", Double.doubleToRawLongBits(userLon))
                .putInt("radiusKm", radiusKm)
                .putLong("minMagBits", Double.doubleToRawLongBits(minMag))
                .putInt("maxDepth", maxDepth)
                .putInt("intervalSec", intervalSec)
                .apply();

        try {
            Intent serviceIntent = new Intent(ctx, EarthquakeMonitorService.class);
            if (enabled) {
                serviceIntent.setAction(EarthquakeMonitorService.ACTION_START_MONITOR);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ctx.startForegroundService(serviceIntent);
                } else {
                    ctx.startService(serviceIntent);
                }
            } else {
                serviceIntent.setAction(EarthquakeMonitorService.ACTION_STOP_MONITOR);
                ctx.stopService(serviceIntent);
            }
        } catch (Exception ignored) {
            // Prevent crash on Android 12-16 if foreground service start is restricted
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("serviceRunning", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void getServiceStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoringBattery = false;
        if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            ignoringBattery = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        boolean notifGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifGranted = ContextCompat.checkSelfPermission(
                    ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }

        JSObject ret = new JSObject();
        ret.put("isNativeAndroid", true);
        ret.put("serviceRunning", EarthquakeMonitorService.isRunning);
        ret.put("ignoringBatteryOptimizations", ignoringBattery);
        ret.put("notificationGranted", notifGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBatteryOptimizationExemption(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                try {
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                } catch (Exception e) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(fallback);
                    } catch (Exception ignored) {
                        // Ignore on devices without battery optimization settings screen
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context ctx = getContext();
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            granted = ContextCompat.checkSelfPermission(
                    ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            if (!granted && getActivity() != null) {
                ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIF_PERM
                );
            }
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void triggerTestNotification(PluginCall call) {
        String title = call.getString("title", "Uji Peringatan Gempa TerraGMS");
        String body = call.getString("body", "Notifikasi native Android aktif dan siap memantau BMKG real-time.");
        EarthquakeMonitorService.postStaticAlertNotification(
                getContext(),
                title,
                body,
                (int) (System.currentTimeMillis() % 100000)
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveExportFile(PluginCall call) {
        String fileName = call.getString("fileName", "TerraGMS_" + System.currentTimeMillis() + ".png");
        String mimeType = call.getString("mimeType", "image/png");
        String data = call.getString("data");
        boolean isText = Boolean.TRUE.equals(call.getBoolean("isText", false));

        if (data == null || data.isEmpty()) {
            call.reject("Data export kosong");
            return;
        }

        try {
            byte[] fileBytes;
            if (isText) {
                fileBytes = data.getBytes(StandardCharsets.UTF_8);
            } else {
                String base64Part = data.contains(",") ? data.substring(data.indexOf(",") + 1) : data;
                fileBytes = Base64.decode(base64Part, Base64.DEFAULT);
            }

            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            boolean isImage = mimeType.startsWith("image/") && !mimeType.contains("svg");

            Uri collectionUri;
            String relativePath;
            if (isImage) {
                collectionUri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                relativePath = Environment.DIRECTORY_PICTURES + "/TerraGMS";
            } else {
                collectionUri = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                relativePath = Environment.DIRECTORY_DOWNLOADS + "/TerraGMS";
            }

            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri fileUri = resolver.insert(collectionUri, values);
            if (fileUri == null) {
                call.reject("Gagal membuat file di penyimpanan Android");
                return;
            }

            try (OutputStream out = resolver.openOutputStream(fileUri)) {
                if (out == null) {
                    call.reject("Gagal menulis file");
                    return;
                }
                out.write(fileBytes);
            }

            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(fileUri, values, null, null);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("path", relativePath + "/" + fileName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Gagal menyimpan file: " + e.getMessage(), e);
        }
    }
}
