import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  Compass,
  LocateFixed,
  MapPin,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AlertRuleConfig,
  AlertTargetMode,
  BmkgFeedType,
  EarthquakeAlertItem,
  EarthquakeEvent,
  RegionBounds,
} from '../types/geophysics';
import { formatCoord } from '../utils/geodesy';
import {
  getNativeAlertStatus,
  requestNativeBatteryExemption,
  requestNativeNotificationAccess,
  type NativeServiceStatus,
} from '../utils/nativeAlertBridge';
import { requestWebNotificationPermission } from '../utils/seismicAlertEngine';

interface EarthquakeAlertPanelProps {
  alertConfig: AlertRuleConfig;
  region: RegionBounds;
  regionName: string;
  alerts: EarthquakeAlertItem[];
  isCheckingNow: boolean;
  lastCheckedAt: string | null;
  onUpdateAlertConfig: (patch: Partial<AlertRuleConfig>) => void;
  onCheckNow: () => void;
  onSimulateAlert: () => void;
  onMarkAllRead: () => void;
  onClearAlerts: () => void;
  onFocusEarthquake: (eq: EarthquakeEvent) => void;
}

const TARGET_MODES: Array<{ id: AlertTargetMode; label: string }> = [
  { id: 'region', label: 'Region Peta' },
  { id: 'gps-radius', label: 'Radius GPS' },
  { id: 'both', label: 'Region + GPS' },
];

const POLL_INTERVALS = [
  { sec: 15, label: '15 dtk' },
  { sec: 30, label: '30 dtk' },
  { sec: 60, label: '1 mnt' },
  { sec: 120, label: '2 mnt' },
];

const FEED_OPTIONS: Array<{ id: BmkgFeedType; label: string }> = [
  { id: 'ql', label: 'InaTEWS QL' },
  { id: 'terkini', label: 'M ≥ 5.0' },
  { id: 'dirasakan', label: 'Dirasakan' },
];

export const EarthquakeAlertPanel: React.FC<EarthquakeAlertPanelProps> = ({
  alertConfig,
  region,
  regionName,
  alerts,
  isCheckingNow,
  lastCheckedAt,
  onUpdateAlertConfig,
  onCheckNow,
  onSimulateAlert,
  onMarkAllRead,
  onClearAlerts,
  onFocusEarthquake,
}) => {
  const [nativeStatus, setNativeStatus] = useState<NativeServiceStatus>({
    isNativeAndroid: false,
    serviceRunning: false,
    ignoringBatteryOptimizations: false,
    notificationGranted: false,
  });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const refreshStatus = async () => {
    const status = await getNativeAlertStatus();
    setNativeStatus(status);
  };

  useEffect(() => {
    refreshStatus();
  }, [alertConfig.enabled]);

  const handleRequestNotifications = async () => {
    if (nativeStatus.isNativeAndroid) {
      await requestNativeNotificationAccess();
    } else {
      await requestWebNotificationPermission();
    }
    setTimeout(refreshStatus, 400);
  };

  const handleRequestBatteryExemption = async () => {
    await requestNativeBatteryExemption();
    setTimeout(refreshStatus, 800);
  };

  const handleAcquireGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Geolokasi tidak didukung perangkat.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateAlertConfig({
          userLat: Number(pos.coords.latitude.toFixed(4)),
          userLon: Number(pos.coords.longitude.toFixed(4)),
          hasGpsFix: true,
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsError(err.message || 'Gagal membaca GPS perangkat');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const unreadCount = alerts.filter((a) => !a.read).length;

  return (
    <div className="flex flex-col gap-4 p-4 max-w-5xl mx-auto w-full">
      {/* 01. Status Pemantauan Real-Time & Layanan Latar Belakang Android */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
              <BellRing
                className={`w-4 h-4 shrink-0 ${
                  alertConfig.enabled ? 'text-[#B91C1C] dark:text-red-400' : 'text-[#1E40AF] dark:text-blue-400'
                }`}
              />
              <span>Monitor Gempabumi Real-Time (BMKG)</span>
            </div>
            <div className="mt-1 text-xs font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
              {alertConfig.enabled ? (
                <span className="text-[#1E40AF] dark:text-blue-400 font-semibold">
                  Aktif ({alertConfig.pollIntervalSec}s)
                </span>
              ) : (
                <span>Nonaktif</span>
              )}
              {lastCheckedAt && (
                <>
                  <span className="mx-1.5">·</span>
                  <span>Update {lastCheckedAt.slice(11, 19)} UTC</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              const next = !alertConfig.enabled;
              if (next && !nativeStatus.notificationGranted) {
                await handleRequestNotifications();
              }
              onUpdateAlertConfig({ enabled: next });
            }}
            className={`min-h-[42px] px-4 rounded text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
              alertConfig.enabled
                ? 'bg-[#B91C1C] hover:bg-red-800 border-[#B91C1C] text-white'
                : 'bg-[#1E40AF] hover:bg-[#1E3A8A] border-[#1E40AF] dark:bg-blue-600 dark:hover:bg-blue-700 text-white'
            }`}
          >
            {alertConfig.enabled ? 'Matikan Monitor' : 'Aktifkan Monitor'}
          </button>
        </div>

        {(nativeStatus.isNativeAndroid || !nativeStatus.notificationGranted) && (
          <div className="border-t border-[#CBD2D9] dark:border-[#2B3544] pt-2.5 flex flex-wrap gap-2">
            {!nativeStatus.notificationGranted && (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="min-h-[36px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF]"
              >
                Izinkan Notifikasi
              </button>
            )}
            {nativeStatus.isNativeAndroid && !nativeStatus.ignoringBatteryOptimizations && (
              <button
                type="button"
                onClick={handleRequestBatteryExemption}
                className="min-h-[36px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#B91C1C]"
              >
                Kecualikan Optimasi Baterai
              </button>
            )}
          </div>
        )}
      </section>

      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="text-sm font-semibold text-[#111827] dark:text-[#E6EDF3] flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
          <span>Cakupan Wilayah &amp; Ambang Peringatan</span>
        </div>

        <div>
          <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-1.5">
            Mode Target Pemantauan
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded bg-[#ECEDE8] dark:bg-[#10151B] border border-[#CBD2D9] dark:border-[#2B3544]">
            {TARGET_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateAlertConfig({ targetMode: m.id })}
                className={`min-h-[38px] rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  alertConfig.targetMode === m.id
                    ? 'bg-white dark:bg-[#1B222C] text-[#1E40AF] dark:text-blue-400 border border-[#CBD2D9] dark:border-[#2B3544]'
                    : 'text-[#4B5563] dark:text-[#8B949E]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Monitored Map Region Summary */}
        {(alertConfig.targetMode === 'region' || alertConfig.targetMode === 'both') && (
          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#4B5563] dark:text-[#8B949E]">
              Region Aktif: <strong className="text-[#111827] dark:text-[#E6EDF3]">{regionName}</strong>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E]">
              {region.west.toFixed(1)}°–{region.east.toFixed(1)}°E / {region.south.toFixed(1)}°–
              {region.north.toFixed(1)}°
            </span>
          </div>
        )}

        {/* User GPS Coordinate & Radius */}
        {(alertConfig.targetMode === 'gps-radius' || alertConfig.targetMode === 'both') && (
          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[#111827] dark:text-[#E6EDF3] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#B91C1C] dark:text-red-400" />
                <span>Koordinat Referensi User</span>
                {alertConfig.hasGpsFix && (
                  <span className="font-mono text-[11px] text-[#1E40AF] dark:text-blue-400">
                    · GPS Terkunci
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleAcquireGps}
                disabled={gpsLoading}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                <span>{gpsLoading ? 'Membaca GPS…' : 'Ambil GPS Saat Ini'}</span>
              </button>
            </div>

            {gpsError && <div className="text-[11px] text-[#B91C1C] dark:text-red-400">{gpsError}</div>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[#4B5563] dark:text-[#8B949E]">Bujur (Lon)</span>
                <input
                  type="number"
                  step="0.001"
                  value={alertConfig.userLon}
                  onChange={(e) =>
                    onUpdateAlertConfig({ userLon: Number(e.target.value), hasGpsFix: false })
                  }
                  className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 font-mono tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[#4B5563] dark:text-[#8B949E]">Lintang (Lat)</span>
                <input
                  type="number"
                  step="0.001"
                  value={alertConfig.userLat}
                  onChange={(e) =>
                    onUpdateAlertConfig({ userLat: Number(e.target.value), hasGpsFix: false })
                  }
                  className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 font-mono tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[#4B5563] dark:text-[#8B949E]">
                  Radius Alert ({alertConfig.radiusKm} km)
                </span>
                <select
                  value={alertConfig.radiusKm}
                  onChange={(e) => onUpdateAlertConfig({ radiusKm: Number(e.target.value) })}
                  className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 font-mono"
                >
                  <option value={50}>50 km (Lokal)</option>
                  <option value={100}>100 km</option>
                  <option value={250}>250 km (Regional)</option>
                  <option value={500}>500 km</option>
                  <option value={1000}>1000 km</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Thresholds & Polling Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-2">
            <div>
              <div className="flex justify-between mb-0.5">
                <span className="text-[#4B5563] dark:text-[#8B949E]">Magnitudo Minimum</span>
                <span className="font-mono tabular-nums font-semibold text-[#B91C1C] dark:text-red-400">
                  M {alertConfig.minMag.toFixed(1)}+
                </span>
              </div>
              <input
                type="range"
                min={3.0}
                max={7.0}
                step={0.5}
                value={alertConfig.minMag}
                onChange={(e) => onUpdateAlertConfig({ minMag: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between mb-0.5">
                <span className="text-[#4B5563] dark:text-[#8B949E]">Kedalaman Maksimum</span>
                <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                  {alertConfig.maxDepth} km
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={700}
                step={50}
                value={alertConfig.maxDepth}
                onChange={(e) => onUpdateAlertConfig({ maxDepth: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>

          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-2.5">
            <div>
              <div className="text-[#4B5563] dark:text-[#8B949E] mb-1">Feed BMKG</div>
              <div className="grid grid-cols-3 gap-1">
                {FEED_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdateAlertConfig({ feed: f.id })}
                    className={`min-h-[32px] rounded text-[11px] font-medium border transition-colors ${
                      alertConfig.feed === f.id
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[#4B5563] dark:text-[#8B949E] mb-1">Interval Polling</div>
              <div className="grid grid-cols-4 gap-1">
                {POLL_INTERVALS.map((p) => (
                  <button
                    key={p.sec}
                    type="button"
                    onClick={() => onUpdateAlertConfig({ pollIntervalSec: p.sec })}
                    className={`min-h-[32px] rounded font-mono text-[11px] border transition-colors ${
                      alertConfig.pollIntervalSec === p.sec
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sound, Vibrate & Immediate Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateAlertConfig({ soundEnabled: !alertConfig.soundEnabled })}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded border text-xs font-medium ${
                alertConfig.soundEnabled
                  ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                  : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
              }`}
            >
              {alertConfig.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>Suara Alarm: {alertConfig.soundEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => onUpdateAlertConfig({ vibrateEnabled: !alertConfig.vibrateEnabled })}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded border text-xs font-medium ${
                alertConfig.vibrateEnabled
                  ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                  : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
              }`}
            >
              <span>Getar: {alertConfig.vibrateEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCheckNow}
              disabled={isCheckingNow}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingNow ? 'animate-spin' : ''}`} />
              <span>{isCheckingNow ? 'Memeriksa…' : 'Cek BMKG Sekarang'}</span>
            </button>

            <button
              type="button"
              onClick={onSimulateAlert}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded bg-[#B91C1C] hover:bg-red-800 text-xs font-semibold text-white transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Uji Notifikasi &amp; Alarm</span>
            </button>
          </div>
        </div>
      </section>

      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            Log Peringatan Gempa ({alerts.length})
            {unreadCount > 0 && (
              <span className="ml-2 font-mono text-xs text-[#B91C1C] dark:text-red-400">
                · {unreadCount} baru
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF]"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Tandai Dibaca</span>
              </button>
            )}
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={onClearAlerts}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#4B5563] dark:text-[#8B949E] hover:text-[#B91C1C] dark:hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan</span>
              </button>
            )}
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-5 text-center text-xs text-[#4B5563] dark:text-[#8B949E]">
            Belum ada peringatan tercatat.
          </div>
        ) : (
          <div className="divide-y divide-[#CBD2D9] dark:divide-[#2B3544] border border-[#CBD2D9] dark:border-[#2B3544] rounded overflow-hidden bg-[#ECEDE8] dark:bg-[#10151B]">
            {alerts.map((item) => {
              const eq = item.event;
              const isSevere = eq.mag >= 6.0;
              const isModerate = eq.mag >= 5.0;
              return (
                <div
                  key={item.id}
                  className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    !item.read ? 'bg-[#B91C1C]/5 dark:bg-red-500/10' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          isSevere
                            ? 'text-[#B91C1C] dark:text-red-400'
                            : isModerate
                            ? 'text-[#B45309] dark:text-amber-400'
                            : 'text-[#1E40AF] dark:text-blue-400'
                        }`}
                      >
                        M {eq.mag.toFixed(1)}
                      </span>
                      <span className="font-semibold text-[#111827] dark:text-[#E6EDF3] truncate">
                        {eq.place}
                      </span>
                      <span className="font-mono text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                        · {item.matchedBy === 'both'
                          ? 'Region & GPS'
                          : item.matchedBy === 'gps-radius'
                          ? 'Radius GPS'
                          : item.matchedBy === 'test'
                          ? 'Simulasi Uji'
                          : 'Region Peta'}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                      <span>
                        {formatCoord(eq.lat, 'lat')}, {formatCoord(eq.lon, 'lon')}
                      </span>
                      <span>Kedalaman {eq.depth} km</span>
                      {item.distanceKm !== undefined && (
                        <span>
                          Jarak {item.distanceKm.toFixed(0)} km (Az {item.backAzimuthDeg ?? 0}°)
                        </span>
                      )}
                      {item.pgaGal !== undefined && (
                        <span className="text-[#B45309] dark:text-amber-400">
                          PGA {item.pgaGal.toFixed(1)} gal · MMI {item.mmiEstimate}
                        </span>
                      )}
                      <span>{eq.time.slice(0, 19).replace('T', ' ')} UTC</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onFocusEarthquake(eq)}
                    className="min-h-[36px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] whitespace-nowrap shrink-0"
                  >
                    Fokus di Peta
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
