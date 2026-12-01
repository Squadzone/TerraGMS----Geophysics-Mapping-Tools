package id.terragmt.indonesia;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Persistent Android Foreground Service for real-time BMKG earthquake monitoring.
 * Survives WebView suspension and Doze mode across Android 10 (API 29) - Android 16 (API 36).
 */
public class EarthquakeMonitorService extends Service {

    public static final String PREFS_NAME = "terragmt_alert_prefs";
    public static final String ACTION_START_MONITOR = "id.terragmt.indonesia.ACTION_START_MONITOR";
    public static final String ACTION_STOP_MONITOR = "id.terragmt.indonesia.ACTION_STOP_MONITOR";

    public static final String CHANNEL_MONITOR = "terragmt_monitor_channel";
    public static final String CHANNEL_ALERT = "terragmt_quake_alert_channel";
    private static final int MONITOR_NOTIF_ID = 41001;

    public static volatile boolean isRunning = false;

    private ScheduledExecutorService scheduler;
    private ScheduledFuture<?> pollTask;
    private final Set<String> seenIds = new HashSet<>();
    private boolean firstRunSeeded = false;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannels();
        scheduler = Executors.newSingleThreadScheduledExecutor();
        loadSeenIds();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_MONITOR.equals(intent.getAction())) {
            stopMonitoring();
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", false)) {
            stopMonitoring();
            return START_NOT_STICKY;
        }

        try {
            Notification ongoing = buildOngoingNotification(prefs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(MONITOR_NOTIF_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(MONITOR_NOTIF_ID, ongoing);
            }
            isRunning = true;
        } catch (Exception e) {
            isRunning = false;
            stopSelf();
            return START_NOT_STICKY;
        }

        schedulePolling(prefs.getInt("intervalSec", 30));
        return START_STICKY;
    }

    private void schedulePolling(int intervalSec) {
        if (pollTask != null && !pollTask.isCancelled()) {
            pollTask.cancel(false);
        }
        int safeSec = Math.max(15, Math.min(300, intervalSec));
        pollTask = scheduler.scheduleWithFixedDelay(
                this::checkBmkgRealtime,
                2,
                safeSec,
                TimeUnit.SECONDS
        );
    }

    private void stopMonitoring() {
        isRunning = false;
        if (pollTask != null) {
            pollTask.cancel(true);
            pollTask = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        stopMonitoring();
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        if (pollTask != null) {
            pollTask.cancel(true);
        }
        if (scheduler != null) {
            scheduler.shutdownNow();
        }
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean("enabled", false)) {
            Intent restartIntent = new Intent(getApplicationContext(), EarthquakeMonitorService.class);
            restartIntent.setAction(ACTION_START_MONITOR);
            PendingIntent pendingIntent = PendingIntent.getService(
                    getApplicationContext(),
                    1002,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE
            );
            AlarmManager alarmManager = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (alarmManager != null) {
                alarmManager.set(
                        AlarmManager.ELAPSED_REALTIME_WAKEUP,
                        SystemClock.elapsedRealtime() + 3000,
                        pendingIntent
                );
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel monitorChannel = new NotificationChannel(
                CHANNEL_MONITOR,
                "Pemantauan Seismik BMKG",
                NotificationManager.IMPORTANCE_LOW
        );
        monitorChannel.setDescription("Menjaga pemantauan gempa real-time TerraGMS tetap aktif di latar belakang.");
        monitorChannel.setShowBadge(false);
        nm.createNotificationChannel(monitorChannel);

        NotificationChannel alertChannel = new NotificationChannel(
                CHANNEL_ALERT,
                "Peringatan Gempa Real-Time",
                NotificationManager.IMPORTANCE_HIGH
        );
        alertChannel.setDescription("Notifikasi instan saat gempabumi terdeteksi di wilayah atau radius GPS Anda.");
        alertChannel.enableVibration(true);
        alertChannel.setVibrationPattern(new long[]{0, 260, 100, 260, 100, 420});
        alertChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        alertChannel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), attrs);
        nm.createNotificationChannel(alertChannel);
    }

    private Notification buildOngoingNotification(SharedPreferences prefs) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String mode = prefs.getString("mode", "both");
        double minMag = Double.longBitsToDouble(prefs.getLong("minMagBits", Double.doubleToRawLongBits(4.5)));
        int radiusKm = prefs.getInt("radiusKm", 250);
        String scope = "region".equals(mode)
                ? "Region Peta Dipilih"
                : ("gps-radius".equals(mode) ? "Radius " + radiusKm + " km GPS" : "Region + Radius " + radiusKm + " km");

        return new NotificationCompat.Builder(this, CHANNEL_MONITOR)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("TerraGMS · Pemantauan BMKG Aktif")
                .setContentText(String.format(Locale.US, "M ≥ %.1f · %s", minMag, scope))
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(pi)
                .build();
    }

    private void checkBmkgRealtime() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        PowerManager.WakeLock wl = null;
        if (pm != null) {
            wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TerraGMT:BmkgPollLock");
            wl.acquire(15_000L);
        }

        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            if (!prefs.getBoolean("enabled", false)) return;

            String feed = prefs.getString("feed", "ql");
            String urlStr = "ql".equals(feed)
                    ? "https://bmkg-content-inatews.storage.googleapis.com/lastQL.json"
                    : "https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json";

            String rawJson = httpGet(urlStr);
            if (rawJson == null || rawJson.isEmpty()) return;

            String mode = prefs.getString("mode", "both");
            double west = getDouble(prefs, "west", 94.0);
            double east = getDouble(prefs, "east", 142.0);
            double south = getDouble(prefs, "south", -12.0);
            double north = getDouble(prefs, "north", 7.0);
            double userLat = getDouble(prefs, "userLat", 3.59);
            double userLon = getDouble(prefs, "userLon", 98.67);
            int radiusKm = prefs.getInt("radiusKm", 250);
            double minMag = getDouble(prefs, "minMag", 4.5);
            int maxDepth = prefs.getInt("maxDepth", 300);

            boolean isInitialSeed = !firstRunSeeded;
            firstRunSeeded = true;

            if ("ql".equals(feed)) {
                JSONObject root = new JSONObject(rawJson);
                JSONArray features = root.optJSONArray("features");
                if (features == null) return;
                int limit = Math.min(features.length(), 15);
                for (int i = 0; i < limit; i++) {
                    JSONObject f = features.optJSONObject(i);
                    if (f == null) continue;
                    JSONObject props = f.optJSONObject("properties");
                    JSONObject geom = f.optJSONObject("geometry");
                    if (props == null || geom == null) continue;
                    JSONArray coords = geom.optJSONArray("coordinates");
                    if (coords == null || coords.length() < 2) continue;

                    double lon = coords.optDouble(0, Double.NaN);
                    double lat = coords.optDouble(1, Double.NaN);
                    double mag = parseDoubleSafe(props.optString("mag", "0"), 0.0);
                    double depth = parseDoubleSafe(props.optString("depth", "10"), 10.0);
                    String place = props.optString("place", "Wilayah Indonesia");
                    String time = props.optString("time", "");
                    String id = props.optString("id", lon + "_" + lat + "_" + time);

                    if (Double.isNaN(lon) || Double.isNaN(lat)) continue;
                    handleCandidate(id, lat, lon, mag, depth, place, time, isInitialSeed,
                            mode, west, east, south, north, userLat, userLon, radiusKm, minMag, maxDepth);
                }
            } else {
                JSONObject root = new JSONObject(rawJson);
                JSONObject info = root.optJSONObject("Infogempa");
                JSONObject g = info != null ? info.optJSONObject("gempa") : null;
                if (g == null) return;
                String coordsStr = g.optString("Coordinates", "");
                String[] parts = coordsStr.split(",");
                if (parts.length < 2) return;
                double lat = parseDoubleSafe(parts[0].trim(), Double.NaN);
                double lon = parseDoubleSafe(parts[1].trim(), Double.NaN);
                double mag = parseDoubleSafe(g.optString("Magnitude", "0"), 0);
                double depth = parseDoubleSafe(g.optString("Kedalaman", "10").replaceAll("[^0-9.]", ""), 10);
                String place = g.optString("Wilayah", "Indonesia");
                String time = g.optString("DateTime", "");
                String id = "tews-" + time + "-" + lat + "-" + lon;
                if (Double.isNaN(lon) || Double.isNaN(lat)) return;
                handleCandidate(id, lat, lon, mag, depth, place, time, isInitialSeed,
                        mode, west, east, south, north, userLat, userLon, radiusKm, minMag, maxDepth);
            }

            saveSeenIds();
        } catch (Exception ignored) {
            // Keep service alive cleanly on transient network failures
        } finally {
            if (wl != null && wl.isHeld()) {
                try {
                    wl.release();
                } catch (Exception ignored) {}
            }
        }
    }

    private void handleCandidate(
            String id, double lat, double lon, double mag, double depth,
            String place, String time, boolean isInitialSeed,
            String mode, double west, double east, double south, double north,
            double userLat, double userLon, int radiusKm, double minMag, int maxDepth
    ) {
        if (seenIds.contains(id)) return;
        seenIds.add(id);

        if (isInitialSeed) return;
        if (mag < minMag || depth > maxDepth) return;

        boolean inRegion = lon >= west && lon <= east && lat >= south && lat <= north;
        double distKm = haversineKm(userLat, userLon, lat, lon);
        boolean inRadius = distKm <= radiusKm;

        boolean match;
        if ("region".equals(mode)) {
            match = inRegion;
        } else if ("gps-radius".equals(mode)) {
            match = inRadius;
        } else {
            match = inRegion || inRadius;
        }

        if (!match) return;

        String title = String.format(Locale.US, "GEMPA M %.1f · %s", mag, place);
        String body = String.format(
                Locale.US,
                "Kedalaman %.0f km · Jarak %.0f km dari koordinat Anda · %s",
                depth, distKm, time
        );
        postQuakeAlertNotification(title, body, id.hashCode());
    }

    public static void postStaticAlertNotification(Context ctx, String title, String body, int id) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                ctx,
                id,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notif = new NotificationCompat.Builder(ctx, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        nm.notify(id, notif);
    }

    private void postQuakeAlertNotification(String title, String body, int id) {
        postStaticAlertNotification(this, title, body, id);
    }

    private static String httpGet(String urlStr) throws Exception {
        URL url = new URL(urlStr);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        conn.setRequestProperty("User-Agent", "TerraGMT-Indonesia-Android/1.0");
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            conn.disconnect();
            return null;
        }
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        } finally {
            conn.disconnect();
        }
        return sb.toString();
    }

    private static double haversineKm(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    private static double parseDoubleSafe(String s, double fallback) {
        try {
            return Double.parseDouble(s);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static double getDouble(SharedPreferences prefs, String key, double def) {
        return Double.longBitsToDouble(prefs.getLong(key + "Bits", Double.doubleToRawLongBits(def)));
    }

    private void loadSeenIds() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        Set<String> stored = prefs.getStringSet("seenIds", null);
        if (stored != null) {
            seenIds.addAll(stored);
            if (!seenIds.isEmpty()) firstRunSeeded = true;
        }
    }

    private void saveSeenIds() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        Set<String> trimmed = new HashSet<>();
        int count = 0;
        for (String s : seenIds) {
            trimmed.add(s);
            if (++count >= 60) break;
        }
        prefs.edit().putStringSet("seenIds", trimmed).apply();
    }
}
