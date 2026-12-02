import type { AlertRuleConfig, RegionBounds } from '../types/geophysics';

export interface NativeServiceStatus {
  isNativeAndroid: boolean;
  serviceRunning: boolean;
  ignoringBatteryOptimizations: boolean;
  notificationGranted: boolean;
}

interface TerraGmtAlertPluginApi {
  syncConfig(options: {
    enabled: boolean;
    mode: string;
    feed: string;
    west: number;
    east: number;
    south: number;
    north: number;
    userLat: number;
    userLon: number;
    radiusKm: number;
    minMag: number;
    maxDepth: number;
    intervalSec: number;
    soundEnabled: boolean;
    vibrateEnabled: boolean;
  }): Promise<{ ok: boolean; serviceRunning: boolean }>;
  getServiceStatus(): Promise<NativeServiceStatus>;
  requestBatteryOptimizationExemption(): Promise<{ requested: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  triggerTestNotification(options: { title: string; body: string }): Promise<{ ok: boolean }>;
  saveExportFile(options: {
    fileName: string;
    mimeType: string;
    data: string;
    isText?: boolean;
  }): Promise<{ ok: boolean; path?: string }>;
}

function getCapacitorBridge(): {
  isNative: boolean;
  plugin: TerraGmtAlertPluginApi | null;
} {
  if (typeof window === 'undefined') {
    return { isNative: false, plugin: null };
  }
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        getPlatform?: () => string;
        Plugins?: Record<string, unknown>;
      };
    }
  ).Capacitor;

  const isNative = Boolean(
    cap?.isNativePlatform?.() || cap?.getPlatform?.() === 'android'
  );
  const plugin = (cap?.Plugins?.TerraGmtAlert as TerraGmtAlertPluginApi | undefined) ?? null;
  return { isNative, plugin };
}

export function isNativeAndroidRuntime(): boolean {
  return getCapacitorBridge().isNative;
}

export async function syncNativeAlertConfig(
  rule: AlertRuleConfig,
  region: RegionBounds
): Promise<boolean> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) return false;
  try {
    const res = await plugin.syncConfig({
      enabled: rule.enabled,
      mode: rule.targetMode,
      feed: rule.feed,
      west: region.west,
      east: region.east,
      south: region.south,
      north: region.north,
      userLat: rule.userLat,
      userLon: rule.userLon,
      radiusKm: rule.radiusKm,
      minMag: rule.minMag,
      maxDepth: rule.maxDepth,
      intervalSec: rule.pollIntervalSec,
      soundEnabled: rule.soundEnabled,
      vibrateEnabled: rule.vibrateEnabled,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function getNativeAlertStatus(): Promise<NativeServiceStatus> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) {
    const notifGranted =
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission === 'granted'
        : false;
    return {
      isNativeAndroid: false,
      serviceRunning: false,
      ignoringBatteryOptimizations: false,
      notificationGranted: notifGranted,
    };
  }
  try {
    return await plugin.getServiceStatus();
  } catch {
    return {
      isNativeAndroid: true,
      serviceRunning: false,
      ignoringBatteryOptimizations: false,
      notificationGranted: false,
    };
  }
}

export async function requestNativeBatteryExemption(): Promise<boolean> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) return false;
  try {
    const res = await plugin.requestBatteryOptimizationExemption();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export async function requestNativeNotificationAccess(): Promise<boolean> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) return false;
  try {
    const res = await plugin.requestNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function triggerNativeNotification(title: string, body: string): Promise<boolean> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) return false;
  try {
    const res = await plugin.triggerTestNotification({ title, body });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function saveNativeExportFile(
  fileName: string,
  mimeType: string,
  data: string,
  isText = false
): Promise<{ ok: boolean; path?: string; error?: string }> {
  const { isNative, plugin } = getCapacitorBridge();
  if (!isNative || !plugin) {
    return { ok: false, error: 'Bridge Android tidak aktif' };
  }
  try {
    const res = await plugin.saveExportFile({
      fileName,
      mimeType,
      data,
      isText,
    });
    return { ok: Boolean(res?.ok), path: res?.path };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menyimpan file di Android',
    };
  }
}
