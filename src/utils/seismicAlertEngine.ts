import type {
  AlertRuleConfig,
  EarthquakeAlertItem,
  EarthquakeEvent,
  RegionBounds,
} from '../types/geophysics';
import { bearingDeg, haversineKm } from './geodesy';

export const DEFAULT_ALERT_CONFIG: AlertRuleConfig = {
  enabled: false,
  targetMode: 'both',
  feed: 'ql',
  minMag: 4.5,
  maxDepth: 300,
  radiusKm: 250,
  userLon: 98.67,
  userLat: 3.59,
  hasGpsFix: false,
  pollIntervalSec: 30,
  soundEnabled: true,
  vibrateEnabled: true,
  systemNotifEnabled: true,
};

/**
 * Fukushima & Tanaka (1990) Peak Ground Acceleration (gal) + Wald et al. MMI estimate.
 */
export function computePgaMmi(
  mag: number,
  epiKm: number,
  depthKm: number
): { pgaGal: number; mmiEstimate: number } {
  const hypoKm = Math.max(5, Math.sqrt(epiKm * epiKm + depthKm * depthKm));
  const log10Pga =
    0.41 * mag - Math.log10(hypoKm + 0.032 * Math.pow(10, 0.41 * mag)) - 0.0034 * hypoKm + 1.3;
  const pgaGal = Math.max(0.01, Math.pow(10, log10Pga));
  const mmiRaw = 2.2 * Math.log10(Math.max(0.1, pgaGal)) + 1.0;
  const mmiEstimate = Math.min(10, Math.max(1, Math.round(mmiRaw)));
  return { pgaGal, mmiEstimate };
}

export function isInsideRegion(eq: EarthquakeEvent, region: RegionBounds): boolean {
  return (
    eq.lon >= region.west &&
    eq.lon <= region.east &&
    eq.lat >= region.south &&
    eq.lat <= region.north
  );
}

export function evaluateAlertMatch(
  eq: EarthquakeEvent,
  rule: AlertRuleConfig,
  region: RegionBounds
): {
  matched: boolean;
  matchedBy: 'region' | 'gps-radius' | 'both' | null;
  distanceKm: number;
  backAzimuthDeg: number;
  pgaGal: number;
  mmiEstimate: number;
} {
  const distanceKm = haversineKm(rule.userLon, rule.userLat, eq.lon, eq.lat);
  const backAzimuthDeg = Math.round(bearingDeg(rule.userLon, rule.userLat, eq.lon, eq.lat));
  const { pgaGal, mmiEstimate } = computePgaMmi(eq.mag, distanceKm, eq.depth);

  if (eq.mag < rule.minMag || eq.depth > rule.maxDepth) {
    return { matched: false, matchedBy: null, distanceKm, backAzimuthDeg, pgaGal, mmiEstimate };
  }

  const inReg = isInsideRegion(eq, region);
  const inRadius = distanceKm <= rule.radiusKm;

  if (rule.targetMode === 'region') {
    return {
      matched: inReg,
      matchedBy: inReg ? 'region' : null,
      distanceKm,
      backAzimuthDeg,
      pgaGal,
      mmiEstimate,
    };
  }
  if (rule.targetMode === 'gps-radius') {
    return {
      matched: inRadius,
      matchedBy: inRadius ? 'gps-radius' : null,
      distanceKm,
      backAzimuthDeg,
      pgaGal,
      mmiEstimate,
    };
  }

  const matched = inReg || inRadius;
  const matchedBy = inReg && inRadius ? 'both' : inReg ? 'region' : inRadius ? 'gps-radius' : null;
  return { matched, matchedBy, distanceKm, backAzimuthDeg, pgaGal, mmiEstimate };
}

export function buildAlertItem(
  eq: EarthquakeEvent,
  rule: AlertRuleConfig,
  matchedBy: EarthquakeAlertItem['matchedBy'],
  metrics?: {
    distanceKm?: number;
    backAzimuthDeg?: number;
    pgaGal?: number;
    mmiEstimate?: number;
  }
): EarthquakeAlertItem {
  const dist = metrics?.distanceKm ?? haversineKm(rule.userLon, rule.userLat, eq.lon, eq.lat);
  const az =
    metrics?.backAzimuthDeg ?? Math.round(bearingDeg(rule.userLon, rule.userLat, eq.lon, eq.lat));
  const pgaMmi =
    metrics?.pgaGal !== undefined && metrics?.mmiEstimate !== undefined
      ? { pgaGal: metrics.pgaGal, mmiEstimate: metrics.mmiEstimate }
      : computePgaMmi(eq.mag, dist, eq.depth);

  return {
    id: `alert-${eq.id}-${Date.now()}`,
    event: eq,
    detectedAt: new Date().toISOString(),
    matchedBy,
    distanceKm: dist,
    backAzimuthDeg: az,
    pgaGal: pgaMmi.pgaGal,
    mmiEstimate: pgaMmi.mmiEstimate,
    read: false,
  };
}

/**
 * Synthesizes a clean observatory seismic alert tone via Web Audio API (no external audio assets needed).
 */
export function playSeismicAlertTone(mag: number): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const isCritical = mag >= 5.5;
    const notes = isCritical ? [784, 988, 784, 1046.5] : [659.25, 880];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isCritical ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);

      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.14);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.15);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Audio playback blocked before user gesture
  }
}

export function triggerDeviceVibration(mag: number): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (mag >= 5.5) {
        navigator.vibrate([260, 100, 260, 100, 420]);
      } else {
        navigator.vibrate([180, 90, 220]);
      }
    }
  } catch {
    // Ignore vibration errors
  }
}

export async function requestWebNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendWebNotification(title: string, body: string, tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: tag || 'terragmt-seismic-alert',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    });
  } catch {
    // Some Android WebViews require ServiceWorkerRegistration.showNotification
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.showNotification(title, {
            body,
            tag: tag || 'terragmt-seismic-alert',
            icon: '/pwa-192x192.png',
          });
        })
        .catch(() => {});
    }
  }
}
