# Panduan Kompilasi Android APK Mandiri via GitHub Actions

Repositori ini telah dikonfigurasi untuk membangun file `.apk` Android **Release bertanda tangan tetap** (**TerraGMS-Android-APK**) secara otomatis di GitHub Actions menggunakan **Node.js 22 LTS**, **Java 21 (Temurin)**, **Capacitor 8**, serta target **Android 10 (API 29) hingga Android 16 (API 36)**, dengan `CapacitorHttp` aktif dan **Native Foreground Service** anti-kill untuk pemantauan gempabumi BMKG real-time.

## Agar APK Bisa Langsung Di-Update Tanpa Uninstall

Android mewajibkan dua syarat agar APK versi baru bisa menimpa (Update) aplikasi lama tanpa menghapus data:
1. **Signing Keystore yang sama di setiap build** — Workflow kini menggunakan `assembleRelease` dengan keystore `android-native/signing/terragms-release.p12` (alias `terragms`) alih-alih `debug.keystore` acak.
2. **Nomor `versionCode` selalu bertambah** — Workflow otomatis menghitung `versionCode = 100 + github.run_number` dan `versionName = 1.0.0-b<run_number>` pada setiap build GitHub Actions.

> **Catatan Migrasi Pertama Kali:** Jika di HP sebelumnya terpasang versi `app-debug.apk` lama, hapus (`uninstall`) versi debug tersebut **satu kali saja** sebelum memasang `TerraGMS-v...-release.apk`. Untuk semua update rilis berikutnya, cukup instal langsung menimpa aplikasi yang ada.

## Pengaturan GitHub Secret (Wajib 1 Kali)

Agar password keystore tidak tertulis secara terbuka di kode, tambahkan secret berikut di GitHub:
1. Buka repositori GitHub Anda → **Settings** → **Secrets and variables** → **Actions**.
2. Klik **New repository secret**.
3. Isi Name: `ANDROID_KEYSTORE_PASSWORD` dan Value dengan password keystore Anda (opsional: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` jika ingin mengganti keystore).

## Langkah Build APK di GitHub

1. Push repositori ini ke GitHub (branch `main` atau `master`).
2. Buka tab **Actions** pada repositori GitHub Anda.
3. Workflow **Build Android Native APK** akan berjalan otomatis (atau klik **Run workflow** secara manual).
4. Setelah selesai, unduh **TerraGMS-Android-APK** (`TerraGMS-v1.0.0-bN.apk`) dari bagian **Artifacts** lalu instal/update di perangkat Android 10–16 Anda.

## Spesifikasi Toolchain & Anti-Kill Latar Belakang

- `actions/checkout@v5` dan `actions/setup-node@v5` dengan **Node.js 22 LTS** (kompatibel dengan Capacitor 8 dan `@capacitor/assets`).
- `actions/setup-java@v5` dengan **Java 21 (Temurin)** tanpa prematch cache sebelum proyek `android/` dibuat oleh `npx cap add android`.
- Konfigurasi menggunakan `capacitor.config.json` agar `@capacitor/cli` tidak gagal saat parsing TypeScript/ESM.
- Target Android SDK: `minSdkVersion = 29` (Android 10) hingga `compileSdkVersion = 36` / `targetSdkVersion = 36` (Android 16) dengan `android.suppressUnsupportedCompileSdk=36`.
- **Native EarthquakeMonitorService**: `ForegroundService` (`foregroundServiceType="dataSync"`) dengan polling langsung `HttpURLConnection` ke InaTEWS/BMKG, `WakeLock` parsial, `BootReceiver` setelah restart HP (`BOOT_COMPLETED` & `MY_PACKAGE_REPLACED`), `onTaskRemoved` auto-restart via `AlarmManager`, serta tombol bebas optimasi baterai langsung dari menu **Peringatan**.
- Izin Android otomatis ditambahkan ke `AndroidManifest.xml`: `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`, `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `WRITE_EXTERNAL_STORAGE` (<= Android 10), `READ_EXTERNAL_STORAGE` (<= Android 12), dan `READ_MEDIA_IMAGES`.
