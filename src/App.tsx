import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Compass,
  Download,
  FileDown,
  Info,
  Magnet,
  Map as MapIcon,
  Moon,
  SlidersHorizontal,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import appIconImg from './assets/images/terragms_emblem.png';
import { CrossSectionPanel } from './components/CrossSectionPanel';
import { EarthquakeAlertPanel } from './components/EarthquakeAlertPanel';
import { FieldSurveyPanel } from './components/FieldSurveyPanel';
import { FocalMechanismStudio } from './components/FocalMechanismStudio';
import { MagneticDimPanel } from './components/MagneticDimPanel';
import {
  MapViewport,
  type MapInteractionMode,
  type MapViewportHandle,
} from './components/MapViewport';
import { ParameterPanel } from './components/ParameterPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SplashScreen } from './components/SplashScreen';
import { REGION_PRESETS } from './data/presets';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type {
  AlertRuleConfig,
  BmkgFeedType,
  CrossSectionLine,
  EarthquakeAlertItem,
  EarthquakeEvent,
  FieldWaypoint,
  FocalMechanism,
  MapConfig,
  RegionPreset,
  RulerMeasure,
} from './types/geophysics';
import { fetchBmkgLive } from './utils/bmkgClient';
import { computeFocalSolution } from './utils/focalMechanism';
import { formatCoord } from './utils/geodesy';
import {
  isNativeAndroidRuntime,
  syncNativeAlertConfig,
  triggerNativeNotification,
} from './utils/nativeAlertBridge';
import {
  buildAlertItem,
  DEFAULT_ALERT_CONFIG,
  evaluateAlertMatch,
  playSeismicAlertTone,
  sendWebNotification,
  triggerDeviceVibration,
} from './utils/seismicAlertEngine';

type WorkspaceTab = 'map' | 'params' | 'meca' | 'mag' | 'profile' | 'survey' | 'alerts';

const DEFAULT_PRESET = REGION_PRESETS[0];
const WAYPOINTS_STORAGE_KEY = 'terragmt_waypoints_v2';
const ALERT_CONFIG_STORAGE_KEY = 'terragmt_alert_config_v1';
const ALERT_HISTORY_STORAGE_KEY = 'terragmt_alert_history_v2';

function loadSavedWaypoints(): FieldWaypoint[] {
  try {
    localStorage.removeItem('terragmt_waypoints_v1');
    const raw = localStorage.getItem(WAYPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedAlertConfig(): AlertRuleConfig {
  try {
    const raw = localStorage.getItem(ALERT_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_ALERT_CONFIG;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_ALERT_CONFIG, ...parsed };
  } catch {
    return DEFAULT_ALERT_CONFIG;
  }
}

function loadSavedAlerts(): EarthquakeAlertItem[] {
  try {
    localStorage.removeItem('terragmt_alert_history_v1');
    const raw = localStorage.getItem(ALERT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 80) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const mapRef = useRef<MapViewportHandle | null>(null);
  const isOnline = useOnlineStatus();

  const [isDarkTheme, setIsDarkTheme] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('map');
  const [showParamDrawer, setShowParamDrawer] = useState(false);
  const [showMobilePresets, setShowMobilePresets] = useState(false);
  const [showBottomDock, setShowBottomDock] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ msg: string; isError: boolean } | null>(null);
  const [mobileSurveySubTab, setMobileSurveySubTab] = useState<'field' | 'profile'>('field');
  const [desktopBottomTab, setDesktopBottomTab] = useState<
    'profile' | 'survey' | 'catalog' | 'none'
  >('none');

  const [config, setConfig] = useState<MapConfig>({
    title: DEFAULT_PRESET.name,
    presetId: DEFAULT_PRESET.id,
    basemap: 'esri-satellite',
    region: { ...DEFAULT_PRESET.region },
    projection: DEFAULT_PRESET.projection,
    frameStyle: 'fancy',
    cpt: 'etopo1',
    showTopography: false,
    hillshade: false,
    sunAzimuth: 315,
    sunAltitude: 45,
    exaggeration: 1.5,
    showContours: false,
    showCoastlines: false,
    showBorders: false,
    showPlateBoundaries: false,
    showGrid: false,
    showColorbar: false,
    showScaleBar: false,
    showSeismicity: false,
    showFocalMechanisms: false,
    showWaypoints: false,
    minMag: 3.0,
    maxDepth: 650,
    eqScale: 1.0,
    paperDark: false,
  });

  const [earthquakes, setEarthquakes] = useState<EarthquakeEvent[]>([]);
  const [mechanisms, setMechanisms] = useState<FocalMechanism[]>([]);
  const [crossSection, setCrossSection] = useState<CrossSectionLine>({
    enabled: false,
    ...DEFAULT_PRESET.crossSection,
  });

  const [waypoints, setWaypoints] = useState<FieldWaypoint[]>(loadSavedWaypoints);
  const [ruler, setRuler] = useState<RulerMeasure>({
    enabled: false,
    lon1: 105.5,
    lat1: -6.5,
    lon2: 110.4,
    lat2: -7.8,
  });

  const [bmkgFeed, setBmkgFeed] = useState<BmkgFeedType>('ql');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const [selectedEq, setSelectedEq] = useState<EarthquakeEvent | null>(null);
  const [showIsoseismal, setShowIsoseismal] = useState(false);
  const [selectedMeca, setSelectedMeca] = useState<FocalMechanism | null>(null);
  const [interactionMode, setInteractionMode] = useState<MapInteractionMode>('inspect');
  const [pendingMecaDraft, setPendingMecaDraft] = useState<Omit<
    FocalMechanism,
    'id' | 'lon' | 'lat'
  > | null>(null);
  const [pendingWaypointDraft, setPendingWaypointDraft] = useState<Omit<
    FieldWaypoint,
    'id' | 'lon' | 'lat' | 'time'
  > | null>(null);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isFetchingBmkg, setIsFetchingBmkg] = useState(false);
  const [hasUserFetchedBmkg, setHasUserFetchedBmkg] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [bmkgStatus, setBmkgStatus] = useState<{
    type: 'idle' | 'ok' | 'error';
    message: string;
  }>({ type: 'idle', message: '' });

  // Real-time earthquake alert state (region & GPS radius monitoring)
  const [alertConfig, setAlertConfig] = useState<AlertRuleConfig>(loadSavedAlertConfig);
  const [alerts, setAlerts] = useState<EarthquakeAlertItem[]>(loadSavedAlerts);
  const [isCheckingAlert, setIsCheckingAlert] = useState(false);
  const [lastAlertCheckAt, setLastAlertCheckAt] = useState<string | null>(null);
  const [liveBannerAlert, setLiveBannerAlert] = useState<EarthquakeAlertItem | null>(null);
  const seenAlertEventIdsRef = useRef<Set<string>>(new Set());
  const alertBaselineInitializedRef = useRef(false);
  const alertsRef = useRef<EarthquakeAlertItem[]>(alerts);
  alertsRef.current = alerts;
  const regionRef = useRef(config.region);
  regionRef.current = config.region;

  useEffect(() => {
    if (waypoints.length > 0) {
      setConfig((prev) => (prev.showWaypoints ? prev : { ...prev, showWaypoints: true }));
    }
    // Only check saved waypoints on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WAYPOINTS_STORAGE_KEY, JSON.stringify(waypoints));
    } catch {
      // Ignore storage quota errors
    }
  }, [waypoints]);

  useEffect(() => {
    try {
      localStorage.setItem(ALERT_CONFIG_STORAGE_KEY, JSON.stringify(alertConfig));
    } catch {
      // Ignore storage quota errors
    }
  }, [alertConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(ALERT_HISTORY_STORAGE_KEY, JSON.stringify(alerts.slice(0, 80)));
    } catch {
      // Ignore storage quota errors
    }
  }, [alerts]);

  // Sync alert rules to Android Native ForegroundService (when running inside Android APK)
  useEffect(() => {
    syncNativeAlertConfig(alertConfig, config.region);
  }, [alertConfig, config.region]);

  const toggleAppTheme = () => {
    const next = !isDarkTheme;
    setIsDarkTheme(next);
    document.documentElement.classList.toggle('dark', next);
    setConfig((prev) => ({
      ...prev,
      paperDark: next,
    }));
  };

  const updateConfig = useCallback((patch: Partial<MapConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateAlertConfig = useCallback((patch: Partial<AlertRuleConfig>) => {
    setAlertConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const dispatchSeismicNotification = useCallback(
    async (item: EarthquakeAlertItem, rule: AlertRuleConfig) => {
      if (rule.soundEnabled) {
        playSeismicAlertTone(item.event.mag);
      }
      if (rule.vibrateEnabled) {
        triggerDeviceVibration(item.event.mag);
      }
      if (rule.systemNotifEnabled) {
        const title = `Gempa M ${item.event.mag.toFixed(1)} · ${item.event.place}`;
        const distText = item.distanceKm !== undefined ? `${item.distanceKm.toFixed(0)} km` : '—';
        const azText = item.backAzimuthDeg !== undefined ? `Az ${item.backAzimuthDeg}°` : '';
        const mmiText = item.mmiEstimate !== undefined ? `MMI ~${item.mmiEstimate}` : '';
        const body = `Kedalaman ${item.event.depth.toFixed(0)} km · Jarak ${distText}${
          azText ? ` (${azText})` : ''
        }${mmiText ? ` · ${mmiText}` : ''}`;
        if (isNativeAndroidRuntime()) {
          await triggerNativeNotification(title, body);
        } else {
          sendWebNotification(title, body, item.id);
        }
      }
      setLiveBannerAlert(item);
    },
    []
  );

  const checkBmkgForAlerts = useCallback(
    async (isManualCheck = false) => {
      setIsCheckingAlert(true);
      try {
        // Fetch Indonesia-wide live feed first so GPS radius outside viewport is also caught
        const indonesiaBounds = REGION_PRESETS[0].region;
        const events = await fetchBmkgLive(
          indonesiaBounds,
          alertConfig.feed,
          false,
          Math.max(650, alertConfig.maxDepth)
        );
        setLastAlertCheckAt(new Date().toISOString());

        if (events.length === 0) return;

        // Keep live map catalog fresh too
        setEarthquakes((prev) => {
          const mapById = new Map<string, EarthquakeEvent>();
          events.forEach((ev) => mapById.set(ev.id, ev));
          prev.forEach((ev) => {
            if (!mapById.has(ev.id)) mapById.set(ev.id, ev);
          });
          return Array.from(mapById.values()).slice(0, 300);
        });

        // First baseline pass prevents spamming historical events on initial startup
        if (!alertBaselineInitializedRef.current && !isManualCheck) {
          events.forEach((ev) => seenAlertEventIdsRef.current.add(ev.id));
          alertBaselineInitializedRef.current = true;
          return;
        }
        alertBaselineInitializedRef.current = true;

        const newlyMatched: EarthquakeAlertItem[] = [];
        for (const ev of events) {
          const alreadySeen = seenAlertEventIdsRef.current.has(ev.id);
          seenAlertEventIdsRef.current.add(ev.id);

          // On automatic polling only alert unseen events; on manual check check top 5 recent too
          if (alreadySeen && !isManualCheck) continue;

          const evaluation = evaluateAlertMatch(ev, alertConfig, regionRef.current);
          if (evaluation.matched && evaluation.matchedBy) {
            const existsInLog = alertsRef.current.some((a) => a.event.id === ev.id);
            if (!existsInLog) {
              newlyMatched.push(
                buildAlertItem(ev, alertConfig, evaluation.matchedBy, {
                  distanceKm: evaluation.distanceKm,
                  backAzimuthDeg: evaluation.backAzimuthDeg,
                  pgaGal: evaluation.pgaGal,
                  mmiEstimate: evaluation.mmiEstimate,
                })
              );
            }
          }
          if (isManualCheck && newlyMatched.length >= 3) break;
        }

        if (newlyMatched.length > 0) {
          setAlerts((prev) => [...newlyMatched, ...prev].slice(0, 80));
          await dispatchSeismicNotification(newlyMatched[0], alertConfig);
        }
      } catch {
        // Silent retry on next interval
      } finally {
        setIsCheckingAlert(false);
      }
    },
    [alertConfig, dispatchSeismicNotification]
  );

  const handleSimulateAlert = useCallback(async () => {
    const sampleEq =
      earthquakes.find((e) => e.mag >= alertConfig.minMag) ||
      earthquakes[0] || {
        id: `sim-${Date.now()}`,
        lon: alertConfig.userLon + 0.45,
        lat: alertConfig.userLat - 0.35,
        depth: 18,
        mag: Math.max(5.2, alertConfig.minMag),
        time: new Date().toISOString(),
        place: 'Simulasi Zona Subduksi Aktif',
        source: 'BMKG-QL' as const,
      };

    const evalRes = evaluateAlertMatch(sampleEq, alertConfig, config.region);
    const simItem = buildAlertItem(
      { ...sampleEq, id: `sim-${Date.now()}`, time: new Date().toISOString() },
      alertConfig,
      evalRes.matchedBy || alertConfig.targetMode,
      {
        distanceKm: evalRes.distanceKm,
        backAzimuthDeg: evalRes.backAzimuthDeg,
        pgaGal: evalRes.pgaGal,
        mmiEstimate: evalRes.mmiEstimate,
      }
    );
    setAlerts((prev) => [simItem, ...prev].slice(0, 80));
    await dispatchSeismicNotification(simItem, alertConfig);
  }, [alertConfig, config.region, dispatchSeismicNotification, earthquakes]);

  const fetchBmkgForRegion = useCallback(
    async (
      region: MapConfig['region'],
      feed: BmkgFeedType,
      verified: boolean,
      maxDepth: number
    ) => {
      setIsFetchingBmkg(true);
      setBmkgStatus({ type: 'idle', message: '' });
      try {
        const events = await fetchBmkgLive(region, feed, verified, maxDepth);
        if (events.length === 0) {
          setBmkgStatus({ type: 'ok', message: '0 event BMKG di wilayah ini' });
        } else {
          setEarthquakes(events);
          setBmkgStatus({ type: 'ok', message: `${events.length} event BMKG live` });
          if (!alertBaselineInitializedRef.current) {
            events.forEach((ev) => seenAlertEventIdsRef.current.add(ev.id));
            alertBaselineInitializedRef.current = true;
          }
        }
      } catch (err) {
        setBmkgStatus({
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal mengambil data BMKG',
        });
      } finally {
        setIsFetchingBmkg(false);
        setIsInitialLoading(false);
      }
    },
    []
  );

  // Auto-load live BMKG Indonesia seismicity on initial startup
  useEffect(() => {
    fetchBmkgForRegion(DEFAULT_PRESET.region, 'ql', false, 650);
  }, [fetchBmkgForRegion]);

  // Background web polling interval while foreground tab is active
  useEffect(() => {
    if (!alertConfig.enabled) return;
    const intervalMs = Math.max(15, alertConfig.pollIntervalSec) * 1000;
    const timer = setInterval(() => {
      checkBmkgForAlerts(false);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [alertConfig.enabled, alertConfig.pollIntervalSec, checkBmkgForAlerts]);

  const handleSelectPreset = useCallback(
    (preset: RegionPreset) => {
      setConfig((prev) => ({
        ...prev,
        title: preset.name,
        presetId: preset.id,
        region: { ...preset.region },
        projection: preset.projection,
      }));
      setCrossSection((prev) => ({
        ...prev,
        ...preset.crossSection,
      }));
      setSelectedEq(null);
      setSelectedMeca(null);
      fetchBmkgForRegion(preset.region, bmkgFeed, verifiedOnly, config.maxDepth);
    },
    [bmkgFeed, verifiedOnly, config.maxDepth, fetchBmkgForRegion]
  );

  const handleRegionChange = useCallback(
    (west: number, east: number, south: number, north: number) => {
      setConfig((prev) => ({
        ...prev,
        region: { west, east, south, north },
      }));
    },
    []
  );

  const handleResetRegion = useCallback(() => {
    const preset = REGION_PRESETS.find((p) => p.id === config.presetId) || DEFAULT_PRESET;
    setConfig((prev) => ({
      ...prev,
      region: { ...preset.region },
    }));
  }, [config.presetId]);

  const handleFetchBmkg = (feedOverride?: BmkgFeedType) => {
    setHasUserFetchedBmkg(true);
    setConfig((prev) => ({ ...prev, showSeismicity: true }));
    fetchBmkgForRegion(
      config.region,
      feedOverride ?? bmkgFeed,
      verifiedOnly,
      config.maxDepth
    );
  };

  const handleImportCsv = (rawCsv: string): number => {
    const lines = rawCsv.split(/\r?\n/);
    const imported: EarthquakeEvent[] = [];
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const parts = trimmed.split(/[,\t;\s]+/);
      if (parts.length < 4) return;
      const lon = Number(parts[0]);
      const lat = Number(parts[1]);
      const depth = Number(parts[2]);
      const mag = Number(parts[3]);
      const place = parts.slice(4).join(' ') || `Event Survei #${idx + 1}`;
      if ([lon, lat, depth, mag].some((n) => Number.isNaN(n))) return;
      imported.push({
        id: `csv-${Date.now()}-${idx}`,
        lon,
        lat,
        depth: Math.max(0, depth),
        mag,
        time: new Date().toISOString(),
        place,
        source: 'Custom',
      });
    });

    if (imported.length > 0) {
      setHasUserFetchedBmkg(true);
      setEarthquakes((prev) => [...imported, ...prev]);
      setConfig((prev) => ({ ...prev, showSeismicity: true }));
    }
    return imported.length;
  };

  useEffect(() => {
    if (!exportNotice) return;
    const t = window.setTimeout(() => setExportNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [exportNotice]);

  const handleExportPng = async () => {
    if (isExportingPng) return;
    setIsExportingPng(true);
    try {
      await mapRef.current?.exportPng();
    } catch (err) {
      setExportNotice({
        msg: err instanceof Error ? err.message : 'Ekspor PNG gagal dijalankan.',
        isError: true,
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportSvg = async () => {
    if (isExportingPng) return;
    setIsExportingPng(true);
    try {
      await mapRef.current?.exportSvg();
    } catch (err) {
      setExportNotice({
        msg: err instanceof Error ? err.message : 'Ekspor SVG gagal dijalankan.',
        isError: true,
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleMapPickCoord = (lon: number, lat: number) => {
    if (interactionMode === 'pick-transect-a') {
      setCrossSection((prev) => ({ ...prev, enabled: true, lon1: lon, lat1: lat }));
      setInteractionMode('pick-transect-b');
      return;
    }
    if (interactionMode === 'pick-transect-b') {
      setCrossSection((prev) => ({ ...prev, enabled: true, lon2: lon, lat2: lat }));
      setInteractionMode('inspect');
      return;
    }
    if (interactionMode === 'place-meca' && pendingMecaDraft) {
      const created: FocalMechanism = {
        ...pendingMecaDraft,
        id: `meca-${Date.now()}`,
        lon,
        lat,
      };
      setMechanisms((prev) => [...prev, created]);
      setSelectedMeca(created);
      setConfig((prev) => ({ ...prev, showFocalMechanisms: true }));
      setPendingMecaDraft(null);
      setInteractionMode('inspect');
      return;
    }
    if (interactionMode === 'pick-waypoint' && pendingWaypointDraft) {
      const created: FieldWaypoint = {
        ...pendingWaypointDraft,
        id: `wp-${Date.now()}`,
        lon,
        lat,
        time: new Date().toISOString(),
      };
      setWaypoints((prev) => [created, ...prev]);
      setConfig((prev) => ({ ...prev, showWaypoints: true }));
      setPendingWaypointDraft(null);
      setInteractionMode('inspect');
      return;
    }
    if (interactionMode === 'pick-ruler-1') {
      setRuler((prev) => ({ ...prev, enabled: true, lon1: lon, lat1: lat }));
      setInteractionMode('pick-ruler-2');
      return;
    }
    if (interactionMode === 'pick-ruler-2') {
      setRuler((prev) => ({ ...prev, enabled: true, lon2: lon, lat2: lat }));
      setInteractionMode('inspect');
    }
  };

  const visibleEarthquakes = useMemo(
    () =>
      earthquakes
        .filter((e) => e.mag >= config.minMag && e.depth <= config.maxDepth)
        .sort((a, b) => b.mag - a.mag),
    [earthquakes, config.minMag, config.maxDepth]
  );

  const regionCenter = useMemo(
    () => ({
      lon: (config.region.west + config.region.east) / 2,
      lat: (config.region.south + config.region.north) / 2,
    }),
    [config.region]
  );

  const selectedMecaSol = useMemo(
    () =>
      selectedMeca
        ? computeFocalSolution(selectedMeca.strike, selectedMeca.dip, selectedMeca.rake)
        : null,
    [selectedMeca]
  );

  const unreadAlertsCount = useMemo(
    () => alerts.reduce((acc, item) => acc + (item.read ? 0 : 1), 0),
    [alerts]
  );

  return (
    <div className="h-screen h-[100dvh] flex flex-col bg-[#F5F6F3] dark:bg-[#141920] text-[#111827] dark:text-[#E6EDF3] overflow-hidden">
      <SplashScreen isLoading={isInitialLoading} />
      {/* Top Navigation Bar — Archival Cartographic Sheet / Technical Graphite */}
      <header className="pt-safe shrink-0 border-b border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] z-30">
        <div className="min-h-12 lg:min-h-13 px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="/"
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#111827] dark:text-[#E6EDF3] whitespace-nowrap shrink-0"
        >
          <img
            src={appIconImg}
            alt="TerraGMS"
            width={30}
            height={30}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded border border-[#CBD2D9] dark:border-[#2B3544] object-cover shrink-0"
          />
          <span>
            TerraGMS
            <span className="hidden md:inline font-medium text-sm text-[#4B5563] dark:text-[#8B949E]">
              {' '}
              — Geophysical Mapping Studio
            </span>
          </span>
        </a>

        {/* Zone 2: Desktop Single-Line Navigation Links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'map', label: 'Peta' },
              { id: 'meca', label: 'Focal Lab' },
              { id: 'mag', label: 'MAG' },
              { id: 'profile', label: 'Penampang' },
              { id: 'survey', label: 'Survei' },
              { id: 'alerts', label: 'Peringatan' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            const isAlertTab = item.id === 'alerts';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (isAlertTab && unreadAlertsCount > 0) {
                    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
                  }
                }}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  active
                    ? isAlertTab
                      ? 'border-[#B91C1C] dark:border-red-400 text-[#111827] dark:text-[#E6EDF3]'
                      : 'border-[#1E40AF] dark:border-blue-400 text-[#111827] dark:text-[#E6EDF3]'
                    : 'border-transparent text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
                }`}
              >
                <span>{item.label}</span>
                {isAlertTab && unreadAlertsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#B91C1C] text-white font-mono text-[10px] leading-none">
                    {unreadAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="lg:hidden">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            aria-label="Tentang aplikasi"
            className="inline-flex items-center gap-1.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] px-2.5 py-2 text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
          >
            <Info className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
            <span className="hidden sm:inline">About</span>
          </button>
          {activeTab === 'map' && (
            <button
              type="button"
              onClick={handleExportPng}
              disabled={isExportingPng}
              className="inline-flex items-center gap-1.5 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingPng ? 'Mengekspor…' : 'Ekspor PNG'}</span>
            </button>
          )}
        </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
        {/* Desktop Left Parameter Column (Starts OFF until user toggles Parameter) */}
        {showParamDrawer && (
          <aside className="hidden lg:flex lg:flex-col w-[350px] shrink-0 border-r border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] overflow-y-auto">
            <div className="px-4 py-2.5 border-b border-[#CBD2D9] dark:border-[#2B3544] flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#4B5563] dark:text-[#8B949E]">
                Kontrol Peta &amp; BMKG
              </span>
              <div className="flex items-center gap-1.5">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={handleExportSvg}
                  disabled={isExportingPng}
                  title="Ekspor SVG"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 disabled:opacity-50 whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>SVG</span>
                </button>
                <button
                  type="button"
                  onClick={toggleAppTheme}
                  aria-label="Ubah tema warna"
                  className="w-8 h-8 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E] hover:border-[#1E40AF] dark:hover:border-blue-400"
                >
                  {isDarkTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowParamDrawer(false)}
                  aria-label="Tutup menu parameter"
                  className="w-8 h-8 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <ParameterPanel
              config={config}
              bmkgFeed={bmkgFeed}
              verifiedOnly={verifiedOnly}
              isFetchingBmkg={isFetchingBmkg}
              bmkgStatus={bmkgStatus}
              eventCount={earthquakes.length}
              visibleCount={visibleEarthquakes.length}
              onUpdateConfig={updateConfig}
              onSelectPreset={handleSelectPreset}
              onChangeBmkgFeed={setBmkgFeed}
              onChangeVerifiedOnly={setVerifiedOnly}
              onFetchBmkg={handleFetchBmkg}
              onImportCsv={handleImportCsv}
            />
          </aside>
        )}

        {/* Primary Viewport Stage */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Mobile Quick Preset & Theme Ribbon (Starts OFF until user activates Preset) */}
          {activeTab === 'map' && showMobilePresets && (
            <div className="lg:hidden flex items-center gap-1.5 px-3 py-2 border-b border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={toggleAppTheme}
                aria-label="Ubah tema"
                className="w-9 h-9 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E] shrink-0"
              >
                {isDarkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              {REGION_PRESETS.slice(0, 6).map((p) => {
                const active = config.presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p)}
                    className={`px-3 py-1.5 min-h-[36px] rounded border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Workspace Content */}
          {activeTab === 'map' && (
            <div key="tab-map" className="tab-panel-enter flex-1 flex flex-col min-h-0 relative">
              <div className="flex-1 relative min-h-[260px] w-full">
                <MapViewport
                  ref={mapRef}
                  config={config}
                  earthquakes={earthquakes}
                  mechanisms={mechanisms}
                  crossSection={crossSection}
                  waypoints={waypoints}
                  ruler={ruler}
                  interactionMode={interactionMode}
                  selectedEqId={selectedEq?.id || null}
                  selectedEq={selectedEq}
                  showIsoseismal={showIsoseismal}
                  hasUserFetchedBmkg={hasUserFetchedBmkg}
                  selectedMecaId={selectedMeca?.id || null}
                  onRegionChange={handleRegionChange}
                  onResetRegion={handleResetRegion}
                  onUpdateConfig={updateConfig}
                  onSelectEarthquake={(eq) => {
                    setSelectedEq(eq);
                    if (eq) setShowMobilePresets(false);
                  }}
                  onToggleIsoseismal={() => setShowIsoseismal((v) => !v)}
                  onSelectMechanism={(m) => setSelectedMeca(m)}
                  onMapPickCoord={handleMapPickCoord}
                  onExportStatus={(msg, isError = false) => setExportNotice({ msg, isError })}
                />

                {/* Top-Left Floating Menu Triggers (All Menus Start OFF on Launch) */}
                <div className="absolute top-3 left-3 z-[500] flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowParamDrawer((v) => !v)}
                    className={`hidden lg:inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-md border text-xs font-semibold shadow-sm transition-colors ${
                      showParamDrawer
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Parameter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowBottomDock((v) => {
                        const next = !v;
                        if (next && desktopBottomTab === 'none') setDesktopBottomTab('profile');
                        return next;
                      });
                    }}
                    className={`hidden lg:inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-md border text-xs font-semibold shadow-sm transition-colors ${
                      showBottomDock
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Panel Data</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMobilePresets((v) => !v)}
                    className={`lg:hidden inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-md border text-xs font-semibold shadow-sm transition-colors ${
                      showMobilePresets
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Preset</span>
                  </button>
                </div>

                {/* Focal Mechanism Inspector Floating Card */}
                {selectedMeca && selectedMecaSol && (
                  <div className="absolute top-15 left-3 z-[500] w-[290px] max-w-[calc(100%-24px)] rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-3.5 text-xs shadow-lg">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-[#111827] dark:text-[#E6EDF3] leading-snug">
                        {`${selectedMeca.label} · Mw ${selectedMeca.mag.toFixed(1)}`}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedMeca(null)}
                        aria-label="Tutup inspektor"
                        className="p-1 rounded text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-2 flex flex-col gap-1 font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                      <div className="font-sans font-medium text-[#1E40AF] dark:text-blue-400">
                        {selectedMecaSol.regime}
                      </div>
                      <div>
                        NP1: {selectedMecaSol.strike1}° / {selectedMecaSol.dip1}° /{' '}
                        {selectedMecaSol.rake1}°
                      </div>
                      <div>
                        NP2: {selectedMecaSol.strike2}° / {selectedMecaSol.dip2}° /{' '}
                        {selectedMecaSol.rake2}°
                      </div>
                      <div>
                        Kedalaman {selectedMeca.depth} km · Sumbu P({selectedMecaSol.pAxis.azimuth}°/
                        {selectedMecaSol.pAxis.plunge}°)
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('meca')}
                        className="mt-1.5 min-h-[36px] px-3 rounded border border-[#1E40AF]/50 text-[#1E40AF] dark:text-blue-400 font-sans font-semibold text-xs hover:bg-[#1E40AF]/10 transition-colors"
                      >
                        Edit di Focal Lab
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Desktop Bottom Docked Tray: Cross-Section, Field Survey & BMKG Catalog (Starts OFF) */}
              {showBottomDock && (
                <div className="hidden lg:flex lg:flex-col border-t border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] shrink-0">
                  <div className="flex items-center justify-between px-4 py-1.5 border-b border-[#CBD2D9] dark:border-[#2B3544]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setDesktopBottomTab((t) => (t === 'profile' ? 'none' : 'profile'))
                        }
                        className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                          desktopBottomTab === 'profile'
                            ? 'bg-[#1E40AF]/10 text-[#1E40AF] dark:bg-blue-500/15 dark:text-blue-300'
                            : 'text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
                        }`}
                      >
                        Penampang A–A&apos;
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDesktopBottomTab((t) => (t === 'survey' ? 'none' : 'survey'))
                        }
                        className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                          desktopBottomTab === 'survey'
                            ? 'bg-[#1E40AF]/10 text-[#1E40AF] dark:bg-blue-500/15 dark:text-blue-300'
                            : 'text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
                        }`}
                      >
                        Survei &amp; Analisis ({waypoints.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDesktopBottomTab((t) => (t === 'catalog' ? 'none' : 'catalog'))
                        }
                        className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                          desktopBottomTab === 'catalog'
                            ? 'bg-[#1E40AF]/10 text-[#1E40AF] dark:bg-blue-500/15 dark:text-blue-300'
                            : 'text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
                        }`}
                      >
                        Katalog BMKG ({visibleEarthquakes.length})
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopBottomTab('none');
                        setShowBottomDock(false);
                      }}
                      className="text-xs text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
                    >
                      Tutup
                    </button>
                  </div>

                  {desktopBottomTab === 'profile' && (
                    <div className="max-h-[260px] overflow-y-auto">
                      <CrossSectionPanel
                        crossSection={crossSection}
                        earthquakes={earthquakes}
                        maxDepth={config.maxDepth}
                        minMag={config.minMag}
                        selectedEqId={selectedEq?.id || null}
                        onChange={setCrossSection}
                        onPickEndpoint={(end) =>
                          setInteractionMode(end === 'A' ? 'pick-transect-a' : 'pick-transect-b')
                        }
                        onSelectEarthquake={(eq) => setSelectedEq(eq)}
                      />
                    </div>
                  )}

                  {desktopBottomTab === 'survey' && (
                    <div className="max-h-[300px] overflow-y-auto">
                      <FieldSurveyPanel
                        waypoints={waypoints}
                        ruler={ruler}
                        earthquakes={earthquakes}
                        selectedEq={selectedEq}
                        minMag={config.minMag}
                        maxDepth={config.maxDepth}
                        defaultCenter={regionCenter}
                        onAddWaypoint={(wp) => {
                          setWaypoints((prev) => [wp, ...prev]);
                          setConfig((prev) => ({ ...prev, showWaypoints: true }));
                        }}
                        onDeleteWaypoint={(id) =>
                          setWaypoints((prev) => prev.filter((x) => x.id !== id))
                        }
                        onRequestMapPickWaypoint={(draft) => {
                          setPendingWaypointDraft(draft);
                          setInteractionMode('pick-waypoint');
                        }}
                        onChangeRuler={setRuler}
                        onRequestPickRuler={(point) =>
                          setInteractionMode(point === 1 ? 'pick-ruler-1' : 'pick-ruler-2')
                        }
                        onFocusCoord={(lon, lat) => {
                          mapRef.current?.focusLocation(lon, lat, 10);
                        }}
                        onFocusFault={(lon, lat) => {
                          setConfig((prev) => ({ ...prev, showPlateBoundaries: true }));
                          mapRef.current?.focusLocation(lon, lat, 9);
                        }}
                      />
                    </div>
                  )}

                  {desktopBottomTab === 'catalog' && (
                    <div className="max-h-[240px] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-[#ECEDE8] dark:bg-[#10151B] text-[#4B5563] dark:text-[#8B949E] border-b border-[#CBD2D9] dark:border-[#2B3544]">
                          <tr>
                            <th className="py-2 px-4 font-medium">Mag</th>
                            <th className="py-2 px-3 font-medium">Kedalaman</th>
                            <th className="py-2 px-3 font-medium">Koordinat</th>
                            <th className="py-2 px-3 font-medium">Wilayah</th>
                            <th className="py-2 px-4 font-medium">Waktu (UTC)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#CBD2D9]/60 dark:divide-[#2B3544]/60">
                          {visibleEarthquakes.slice(0, 120).map((eq) => (
                            <tr
                              key={eq.id}
                              onClick={() => setSelectedEq(eq)}
                              className={`cursor-pointer hover:bg-[#ECEDE8]/70 dark:hover:bg-[#10151B]/70 ${
                                selectedEq?.id === eq.id ? 'bg-[#1E40AF]/10 dark:bg-blue-500/15' : ''
                              }`}
                            >
                              <td className="py-2 px-4 font-mono tabular-nums font-semibold text-[#B91C1C] dark:text-red-400">
                                {eq.mag.toFixed(1)}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums">
                                {eq.depth.toFixed(1)} km
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
                                {eq.lat.toFixed(2)}°, {eq.lon.toFixed(2)}°
                              </td>
                              <td className="py-2 px-3 truncate max-w-[280px]">{eq.place}</td>
                              <td className="py-2 px-4 font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
                                {eq.time.slice(0, 16).replace('T', ' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'params' && (
            <div key="tab-params" className="tab-panel-enter flex-1 overflow-y-auto bg-white dark:bg-[#1B222C]">
              <ParameterPanel
                config={config}
                bmkgFeed={bmkgFeed}
                verifiedOnly={verifiedOnly}
                isFetchingBmkg={isFetchingBmkg}
                bmkgStatus={bmkgStatus}
                eventCount={earthquakes.length}
                visibleCount={visibleEarthquakes.length}
                onUpdateConfig={updateConfig}
                onSelectPreset={(preset) => {
                  handleSelectPreset(preset);
                  setActiveTab('map');
                }}
                onChangeBmkgFeed={setBmkgFeed}
                onChangeVerifiedOnly={setVerifiedOnly}
                onFetchBmkg={handleFetchBmkg}
                onImportCsv={handleImportCsv}
              />
            </div>
          )}

          {activeTab === 'meca' && (
            <div key="tab-meca" className="tab-panel-enter flex-1 overflow-y-auto">
              <FocalMechanismStudio
                mechanisms={mechanisms}
                selectedMecaId={selectedMeca?.id || null}
                defaultCenter={regionCenter}
                onSelectMechanism={(m) => setSelectedMeca(m)}
                onAddMechanism={(m) => {
                  setMechanisms((prev) => [...prev, m]);
                  setSelectedMeca(m);
                  setConfig((prev) => ({ ...prev, showFocalMechanisms: true }));
                }}
                onUpdateMechanism={(m) => {
                  setMechanisms((prev) => prev.map((x) => (x.id === m.id ? m : x)));
                  setConfig((prev) => ({ ...prev, showFocalMechanisms: true }));
                }}
                onDeleteMechanism={(id) => {
                  setMechanisms((prev) => prev.filter((x) => x.id !== id));
                  if (selectedMeca?.id === id) setSelectedMeca(null);
                }}
                onRequestMapPlace={(draft) => {
                  setPendingMecaDraft(draft);
                  setInteractionMode('place-meca');
                  setActiveTab('map');
                }}
              />
            </div>
          )}

          {activeTab === 'mag' && (
            <div key="tab-mag" className="tab-panel-enter flex-1 overflow-y-auto">
              <MagneticDimPanel defaultCoord={regionCenter} />
            </div>
          )}

          {activeTab === 'profile' && (
            <div key="tab-profile" className="tab-panel-enter flex-1 overflow-y-auto">
              <CrossSectionPanel
                crossSection={crossSection}
                earthquakes={earthquakes}
                maxDepth={config.maxDepth}
                minMag={config.minMag}
                selectedEqId={selectedEq?.id || null}
                onChange={setCrossSection}
                onPickEndpoint={(end) => {
                  setInteractionMode(end === 'A' ? 'pick-transect-a' : 'pick-transect-b');
                  setActiveTab('map');
                }}
                onSelectEarthquake={(eq) => {
                  setSelectedEq(eq);
                  setActiveTab('map');
                }}
              />
            </div>
          )}

          {activeTab === 'survey' && (
            <div key="tab-survey" className="tab-panel-enter flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* Mobile sub-switcher between Survei Lapangan and Penampang A–A' */}
              <div className="lg:hidden flex items-center gap-2 px-4 py-2 border-b border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileSurveySubTab('field')}
                  className={`flex-1 min-h-[38px] rounded text-xs font-semibold border transition-colors ${
                    mobileSurveySubTab === 'field'
                      ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                      : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                  }`}
                >
                  Survei GPS &amp; Analisis
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSurveySubTab('profile')}
                  className={`flex-1 min-h-[38px] rounded text-xs font-semibold border transition-colors ${
                    mobileSurveySubTab === 'profile'
                      ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                      : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                  }`}
                >
                  Penampang A–A&apos;
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                {mobileSurveySubTab === 'profile' ? (
                  <div className="lg:hidden">
                    <CrossSectionPanel
                      crossSection={crossSection}
                      earthquakes={earthquakes}
                      maxDepth={config.maxDepth}
                      minMag={config.minMag}
                      selectedEqId={selectedEq?.id || null}
                      onChange={setCrossSection}
                      onPickEndpoint={(end) => {
                        setInteractionMode(end === 'A' ? 'pick-transect-a' : 'pick-transect-b');
                        setActiveTab('map');
                      }}
                      onSelectEarthquake={(eq) => {
                        setSelectedEq(eq);
                        setActiveTab('map');
                      }}
                    />
                  </div>
                ) : null}

                <div className={mobileSurveySubTab === 'profile' ? 'hidden lg:block' : 'block'}>
                  <FieldSurveyPanel
                    waypoints={waypoints}
                    ruler={ruler}
                    earthquakes={earthquakes}
                    selectedEq={selectedEq}
                    minMag={config.minMag}
                    maxDepth={config.maxDepth}
                    defaultCenter={regionCenter}
                    onAddWaypoint={(wp) => {
                      setWaypoints((prev) => [wp, ...prev]);
                      setConfig((prev) => ({ ...prev, showWaypoints: true }));
                    }}
                    onDeleteWaypoint={(id) =>
                      setWaypoints((prev) => prev.filter((x) => x.id !== id))
                    }
                    onRequestMapPickWaypoint={(draft) => {
                      setPendingWaypointDraft(draft);
                      setInteractionMode('pick-waypoint');
                      setActiveTab('map');
                    }}
                    onChangeRuler={setRuler}
                    onRequestPickRuler={(point) => {
                      setInteractionMode(point === 1 ? 'pick-ruler-1' : 'pick-ruler-2');
                      setActiveTab('map');
                    }}
                    onFocusCoord={(lon, lat) => {
                      setActiveTab('map');
                      setTimeout(() => {
                        mapRef.current?.focusLocation(lon, lat, 10);
                      }, 60);
                    }}
                    onFocusFault={(lon, lat) => {
                      setConfig((prev) => ({ ...prev, showPlateBoundaries: true }));
                      setActiveTab('map');
                      setTimeout(() => {
                        mapRef.current?.focusLocation(lon, lat, 9);
                      }, 60);
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'alerts' && (
            <div key="tab-alerts" className="tab-panel-enter flex-1 overflow-y-auto">
              <EarthquakeAlertPanel
                alertConfig={alertConfig}
                region={config.region}
                regionName={config.title}
                alerts={alerts}
                isCheckingNow={isCheckingAlert}
                lastCheckedAt={lastAlertCheckAt}
                onUpdateAlertConfig={updateAlertConfig}
                onCheckNow={() => checkBmkgForAlerts(true)}
                onSimulateAlert={handleSimulateAlert}
                onMarkAllRead={() =>
                  setAlerts((prev) => prev.map((item) => ({ ...item, read: true })))
                }
                onClearAlerts={() => setAlerts([])}
                onFocusEarthquake={(eq) => {
                  setSelectedEq(eq);
                  setConfig((prev) => ({ ...prev, showSeismicity: true }));
                  setActiveTab('map');
                  setTimeout(() => {
                    mapRef.current?.focusLocation(eq.lon, eq.lat, 8);
                  }, 70);
                }}
              />
            </div>
          )}
        </main>
      </div>

      {/* Live Seismic Alert Toast Banner */}
      {liveBannerAlert && (
        <div
          role="alert"
          className="fixed top-[calc(3.5rem+env(safe-area-inset-top,0px))] right-3 left-3 sm:left-auto sm:w-[360px] z-[700] rounded-md border border-[#B91C1C]/60 bg-white dark:bg-[#1B222C] p-3 shadow-xl flex items-start gap-2.5"
        >
          <BellRing className="w-5 h-5 text-[#B91C1C] dark:text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-[#111827] dark:text-[#E6EDF3] truncate">
              Gempa M {liveBannerAlert.event.mag.toFixed(1)} · {liveBannerAlert.event.place}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E] mt-0.5">
              Depth {liveBannerAlert.event.depth.toFixed(0)} km ·{' '}
              {(liveBannerAlert.distanceKm ?? 0).toFixed(0)} km (
              {liveBannerAlert.backAzimuthDeg ?? 0}°) · MMI ~
              {liveBannerAlert.mmiEstimate ?? 1}
            </div>
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedEq(liveBannerAlert.event);
                  setConfig((prev) => ({ ...prev, showSeismicity: true }));
                  setActiveTab('map');
                  setTimeout(() => {
                    mapRef.current?.focusLocation(
                      liveBannerAlert.event.lon,
                      liveBannerAlert.event.lat,
                      8
                    );
                  }, 70);
                  setLiveBannerAlert(null);
                }}
                className="px-2.5 py-1 rounded bg-[#B91C1C] hover:bg-red-800 text-[11px] font-semibold text-white"
              >
                Lihat di Peta
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('alerts');
                  setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
                  setLiveBannerAlert(null);
                }}
                className="px-2.5 py-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-[11px] font-medium text-[#111827] dark:text-[#E6EDF3]"
              >
                Detail Peringatan
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLiveBannerAlert(null)}
            aria-label="Tutup banner gempa"
            className="p-1 text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Export PNG/SVG Status Toast */}
      {exportNotice && (
        <div
          role="status"
          className={`fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 right-3 left-3 sm:left-auto sm:max-w-sm z-[750] rounded-md border p-3 shadow-xl flex items-center justify-between gap-2 text-xs font-medium ${
            exportNotice.isError
              ? 'border-[#B91C1C]/50 bg-white dark:bg-[#1B222C] text-[#B91C1C] dark:text-red-300'
              : 'border-[#1E40AF]/40 bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3]'
          }`}
        >
          <span>{exportNotice.msg}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            aria-label="Tutup notifikasi ekspor"
            className="p-1 text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Thumb-Zone Bottom Tab Bar (Safe-area aware for Android 10–16) */}
      <nav
        aria-label="Navigasi ruang kerja mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe bg-white dark:bg-[#1B222C] border-t border-[#CBD2D9] dark:border-[#2B3544]"
      >
        <div className="min-h-14 grid grid-cols-6 items-center">
        {(
          [
            { id: 'map', label: 'Peta', icon: MapIcon },
            { id: 'params', label: 'Param', icon: SlidersHorizontal },
            { id: 'meca', label: 'Meca', icon: Activity },
            { id: 'mag', label: 'MAG', icon: Magnet },
            { id: 'survey', label: 'Survei', icon: Compass },
            { id: 'alerts', label: 'Alert', icon: Bell },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active =
            activeTab === tab.id || (tab.id === 'survey' && activeTab === 'profile');
          const isAlert = tab.id === 'alerts';
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (isAlert && unreadAlertsCount > 0) {
                  setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
                }
              }}
              className={`relative min-h-[50px] flex flex-col items-center justify-center gap-0.5 transition-all duration-200 ease-out active:scale-95 select-none ${
                active
                  ? isAlert
                    ? 'text-[#B91C1C] dark:text-red-400'
                    : 'text-[#1E40AF] dark:text-blue-400'
                  : 'text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
              }`}
            >
              <span
                className={`absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-b-full transition-all duration-200 ease-out ${
                  active
                    ? isAlert
                      ? 'bg-[#B91C1C] dark:bg-red-400 opacity-100 scale-x-100'
                      : 'bg-[#1E40AF] dark:bg-blue-400 opacity-100 scale-x-100'
                    : 'opacity-0 scale-x-0'
                }`}
              />
              <Icon
                className={`w-5 h-5 transition-transform duration-200 ease-out ${
                  active ? '-translate-y-0.5 scale-105' : 'translate-y-0 scale-100'
                }`}
              />
              <span
                className={`text-[10px] tracking-tight transition-all duration-200 ${
                  active ? 'font-bold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
              {isAlert && unreadAlertsCount > 0 && (
                <span className="absolute top-1.5 right-2 min-w-[16px] h-4 px-1 rounded bg-[#B91C1C] text-[9px] font-mono font-bold text-white flex items-center justify-center">
                  {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
                </span>
              )}
            </button>
          );
        })}
        </div>
      </nav>

      {/* Menu About Modal */}
      {showAbout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tentang TerraGMS"
          onClick={() => setShowAbout(false)}
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-5 shadow-2xl text-[#111827] dark:text-[#E6EDF3]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={appIconImg}
                  alt="Icon TerraGMS"
                  className="w-12 h-12 rounded object-cover border border-[#CBD2D9] dark:border-[#2B3544] shrink-0"
                />
                <div>
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-[#E6EDF3]">
                    TerraGMS
                  </h2>
                  <p className="text-xs text-[#4B5563] dark:text-[#8B949E]">
                    Aplikasi Pemetaan Geofisika &amp; Seismotektonik
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAbout(false)}
                aria-label="Tutup menu About"
                className="p-1.5 rounded text-[#4B5563] hover:text-[#111827] dark:text-[#8B949E] dark:hover:text-[#E6EDF3]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3.5 text-center">
              <div className="text-xs font-bold text-[#111827] dark:text-[#E6EDF3]">
                Create by Yanuar Harry
              </div>
              <div className="text-xs font-semibold text-[#1E40AF] dark:text-blue-400 mt-0.5">
                Stasiun Geofisika Kelas I Deli Serdang
              </div>
              <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#8B949E] mt-0.5">
                Tahun 2026
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2 text-xs text-[#4B5563] dark:text-[#8B949E] leading-relaxed">
              <p>
                Aplikasi pemetaan geofisika untuk analisis seismisitas BMKG, pemantauan
                notifikasi gempabumi berbasis wilayah dan koordinat GPS, focal mechanism,
                pengamatan magnet bumi absolut (Form DIM &amp; kalkulator D/I/F), topografi
                DEM hillshade, penampang hiposenter, serta survei lapangan.
              </p>
              <div className="pt-2 border-t border-[#CBD2D9] dark:border-[#2B3544] text-[11px] text-[#4B5563] dark:text-[#8B949E] flex flex-col gap-1.5">
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Katalog Gempa:</strong>{' '}
                  BMKG Indonesia (InaTEWS QL, M ≥ 5.0, Dirasakan)
                </div>
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Sesar &amp; Subduksi:</strong>{' '}
                  PuSGeN (Irsyam et al., 2020), Supartoyo (2017), PHIVOLCS (2020) — 264 segmen
                </div>
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Medan Magnet Bumi:</strong>{' '}
                  NOAA / NCEI World Magnetic Model (WMM2025–2030) &amp; Form Pengamatan DIM (DI-Flux Theodolite)
                </div>
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Observatorium Magnetik:</strong>{' '}
                  Jaringan Stasiun Geomagnetik BMKG Indonesia (Tuntungan, Pelabuhan Ratu, Tondano, Kupang, Jayapura)
                </div>
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Indeks Geomagnetik (Kp):</strong>{' '}
                  NOAA Space Weather Prediction Center (SWPC Planetary K-Index Real-Time)
                </div>
                <div>
                  <strong className="text-[#111827] dark:text-[#E6EDF3]">Peta Dasar &amp; DEM:</strong>{' '}
                  Esri World Imagery, Esri Topo/Ocean, OSM, OpenTopoMap, AWS Terrarium DEM, Natural Earth (World Atlas)
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAbout(false)}
                className="min-h-[38px] px-4 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] text-xs font-semibold text-white transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Honest Offline Mode Banner */}
      {!isOnline && (
        <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded bg-[#B45309] dark:bg-amber-700 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Mode Offline · Menggunakan cache topografi &amp; preset</span>
        </div>
      )}
    </div>
  );
}
