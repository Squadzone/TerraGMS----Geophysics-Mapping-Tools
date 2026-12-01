# Panduan Kompilasi Android APK Mandiri via GitHub Actions

Repositori ini telah dikonfigurasi untuk membangun file `.apk` Android mandiri (**TerraGMS-Android-APK**) secara otomatis di GitHub Actions menggunakan **Node.js 22 LTS**, **Java 21 (Temurin)**, **Capacitor 8**, serta target **Android 10 (API 29) hingga Android 16 (API 36)**, dengan `CapacitorHttp` aktif dan **Native Foreground Service** anti-kill untuk pemantauan gempabumi BMKG real-time.

## Langkah Build APK di GitHub

1. Push repositori ini ke GitHub (branch `main` atau `master`).
2. Buka tab **Actions** pada repositori GitHub Anda.
3. Workflow **Build Android Native APK** akan berjalan otomatis (atau klik **Run workflow** secara manual).
4. Setelah selesai, unduh **TerraGMS-Android-APK** (`app-debug.apk`) dari bagian **Artifacts** lalu instal di perangkat Android 10–16 Anda.

## Spesifikasi Toolchain & Anti-Kill Latar Belakang

- `actions/checkout@v4` dan `actions/setup-node@v4` dengan **Node.js 22 LTS** (kompatibel dengan Capacitor 8 dan `@capacitor/assets`).
- `actions/setup-java@v4` dengan **Java 21 (Temurin)** tanpa prematch cache sebelum proyek `android/` dibuat oleh `npx cap add android`.
- Konfigurasi menggunakan `capacitor.config.json` agar `@capacitor/cli` tidak gagal saat parsing TypeScript/ESM.
- Target Android SDK: `minSdkVersion = 29` (Android 10) hingga `compileSdkVersion = 36` / `targetSdkVersion = 36` (Android 16) dengan `android.suppressUnsupportedCompileSdk=36`.
- **Native EarthquakeMonitorService**: `ForegroundService` (`foregroundServiceType="dataSync"`) dengan polling langsung `HttpURLConnection` ke InaTEWS/BMKG, `WakeLock` parsial, `BootReceiver` setelah restart HP, `onTaskRemoved` auto-restart via `AlarmManager`, serta tombol bebas optimasi baterai langsung dari menu **Peringatan**.
- Izin Android otomatis ditambahkan ke `AndroidManifest.xml`: `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`, `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, dan `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
