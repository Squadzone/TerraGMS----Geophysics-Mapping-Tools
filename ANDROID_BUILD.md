# Panduan Kompilasi Android APK Mandiri via GitHub Actions

Repositori ini telah dikonfigurasi untuk membangun file `.apk` Android mandiri (**TerraGMT-Indonesia-APK**) secara otomatis di GitHub Actions menggunakan **Node.js 24**, **Java 21 (Temurin)**, **Capacitor 8**, serta target **Android 10 (API 29) hingga Android 16 (API 36)**, dengan `CapacitorHttp` aktif dan **Native Foreground Service** anti-kill untuk pemantauan gempabumi BMKG real-time.

## Langkah Build APK di GitHub

1. Push repositori ini ke GitHub (branch `main` atau `master`).
2. Buka tab **Actions** pada repositori GitHub Anda.
3. Workflow **Build Android Native APK** akan berjalan otomatis (atau klik **Run workflow** secara manual).
4. Setelah selesai, unduh **TerraGMT-Indonesia-APK** (`app-debug.apk`) dari bagian **Artifacts** lalu instal di perangkat Android 10–16 Anda.

## Spesifikasi Toolchain & Anti-Kill Latar Belakang

- `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` di level workflow untuk memastikan seluruh action runner berjalan di atas **Node.js 24**.
- `actions/checkout@v5` dan `actions/setup-node@v5` dengan `node-version: '24'`.
- `actions/setup-java@v4` dengan `java-version: '21'` dan caching Gradle.
- Target Android SDK: `minSdkVersion = 29` (Android 10) hingga `compileSdkVersion = 36` / `targetSdkVersion = 36` (Android 16) dengan dukungan edge-to-edge safe area.
- **Native EarthquakeMonitorService**: `ForegroundService` (`foregroundServiceType="dataSync"`) dengan polling langsung `HttpURLConnection` ke InaTEWS/BMKG, `WakeLock` parsial, `BootReceiver` setelah restart HP, `onTaskRemoved` auto-restart via `AlarmManager`, serta tombol bebas optimasi baterai langsung dari menu **Peringatan**.
- Izin Android otomatis ditambahkan ke `AndroidManifest.xml`: `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`, `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, dan `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
