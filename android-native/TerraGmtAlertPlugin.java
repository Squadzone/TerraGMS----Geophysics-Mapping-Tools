package id.terragmt.indonesia;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Capacitor plugin bridging TerraGMT web UI with Android ForegroundService,
 * battery optimization exemption, Android 10-16 notification/storage permissions,
 * and MediaStore PNG/SVG/CSV file export.
 */
@CapacitorPlugin(
        name = "TerraGmtAlert",
        permissions = {
                @Permission(
                        strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE },
                        alias = "storage"
                ),
                @Permission(
                        strings = { Manifest.permission.READ_MEDIA_IMAGES },
                        alias = "mediaImages"
                )
        }
)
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
        // Android 10 (API 29) and some OEM ROMs require WRITE_EXTERNAL_STORAGE runtime grant
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q) {
            if (getPermissionState("storage") != PermissionState.GRANTED) {
                requestPermissionForAlias("storage", call, "handleStoragePermissionAndSave");
                return;
            }
        }
        performSaveExportFile(call);
    }

    @PermissionCallback
    private void handleStoragePermissionAndSave(PluginCall call) {
        // Even if denied on scoped-storage devices, attempt MediaStore / app-external fallback
        performSaveExportFile(call);
    }

    private void showNativeToast(String message) {
        if (getActivity() != null) {
            getActivity().runOnUiThread(() ->
                    Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show()
            );
        }
    }

    private void performSaveExportFile(PluginCall call) {
        String rawName = call.getString("fileName", "TerraGMS_" + System.currentTimeMillis() + ".png");
        String mimeType = call.getString("mimeType", "image/png");
        String data = call.getString("data");
        boolean isText = Boolean.TRUE.equals(call.getBoolean("isText", false));

        if (data == null || data.isEmpty()) {
            call.reject("Data export kosong");
            return;
        }

        // Ensure unique filename to avoid MediaStore UNIQUE constraint errors on Android 11-16
        String fileName = makeUniqueFileName(rawName);

        byte[] fileBytes;
        try {
            if (isText) {
                fileBytes = data.getBytes(StandardCharsets.UTF_8);
            } else {
                String base64Part = data.contains(",") ? data.substring(data.indexOf(",") + 1) : data;
                fileBytes = Base64.decode(base64Part, Base64.DEFAULT);
            }
        } catch (Throwable t) {
            call.reject("Gagal memproses data file: " + t.getMessage());
            return;
        }

        boolean isImage = mimeType.startsWith("image/") && !mimeType.contains("svg");
        Context ctx = getContext();
        ContentResolver resolver = ctx.getContentResolver();

        // Tier 1: Primary MediaStore collection (Android 10 - 16)
        try {
            ContentValues values = new ContentValues();
            Uri collectionUri;
            String relativePath;

            if (isImage) {
                collectionUri = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                        ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                        : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                relativePath = Environment.DIRECTORY_PICTURES + "/TerraGMS";
            } else {
                collectionUri = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                        ? MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                        : MediaStore.Files.getContentUri("external");
                relativePath = Environment.DIRECTORY_DOWNLOADS + "/TerraGMS";
            }

            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            }

            Uri fileUri = resolver.insert(collectionUri, values);
            if (fileUri != null) {
                try (OutputStream out = resolver.openOutputStream(fileUri)) {
                    if (out != null) {
                        out.write(fileBytes);
                        out.flush();
                    }
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(fileUri, values, null, null);
                }

                String savedPath = relativePath + "/" + fileName;
                showNativeToast("Tersimpan: " + savedPath);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("path", savedPath);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
            // Fall through to Tier 2
        }

        // Tier 2: Direct MediaStore root insert without custom subfolder / IS_PENDING (OEM ROM compatibility)
        try {
            ContentValues fallbackValues = new ContentValues();
            fallbackValues.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            fallbackValues.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            Uri rootUri = isImage
                    ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    : MediaStore.Files.getContentUri("external");
            Uri inserted = resolver.insert(rootUri, fallbackValues);
            if (inserted != null) {
                try (OutputStream out = resolver.openOutputStream(inserted)) {
                    if (out != null) {
                        out.write(fileBytes);
                        out.flush();
                    }
                }
                String savedPath = (isImage ? "Pictures/" : "Downloads/") + fileName;
                showNativeToast("Tersimpan: " + savedPath);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("path", savedPath);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
            // Fall through to Tier 3
        }

        // Tier 3: Public directory / App-specific external directory + MediaScanner
        try {
            String dirType = isImage ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
            File baseDir = ctx.getExternalFilesDir(dirType);
            if (baseDir == null) {
                baseDir = ctx.getFilesDir();
            }
            File outDir = new File(baseDir, "TerraGMS");
            if (!outDir.exists()) {
                outDir.mkdirs();
            }
            File outFile = new File(outDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(fileBytes);
                fos.flush();
            }
            MediaScannerConnection.scanFile(
                    ctx,
                    new String[]{outFile.getAbsolutePath()},
                    new String[]{mimeType},
                    null
            );

            String savedPath = outFile.getAbsolutePath();
            showNativeToast("File tersimpan di folder aplikasi: " + fileName);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("path", savedPath);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Gagal menyimpan file (periksa izin penyimpanan): " + e.getMessage(), e);
        }
    }

    private static String makeUniqueFileName(String fileName) {
        int dot = fileName.lastIndexOf('.');
        String suffix = "_" + (System.currentTimeMillis() % 100000);
        if (dot > 0) {
            return fileName.substring(0, dot) + suffix + fileName.substring(dot);
        }
        return fileName + suffix;
    }
}
