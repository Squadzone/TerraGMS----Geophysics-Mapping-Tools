import type { BmkgFeedType, EarthquakeEvent, RegionBounds } from '../types/geophysics';
import { isNativeAndroidRuntime } from './nativeAlertBridge';

function parseBmkgLatLon(
  lintang?: string,
  bujur?: string,
  coordinates?: string
): { lat: number; lon: number } | null {
  if (coordinates && coordinates.includes(',')) {
    const [la, lo] = coordinates.split(',').map((s) => Number(s.trim()));
    if (!Number.isNaN(la) && !Number.isNaN(lo)) {
      return { lat: la, lon: lo };
    }
  }
  if (!lintang || !bujur) return null;
  const latNum = parseFloat(lintang);
  const lonNum = parseFloat(bujur);
  if (Number.isNaN(latNum) || Number.isNaN(lonNum)) return null;
  const lat = /LS/i.test(lintang) ? -Math.abs(latNum) : Math.abs(latNum);
  const lon = /BB/i.test(bujur) ? -Math.abs(lonNum) : Math.abs(lonNum);
  return { lat, lon };
}

function parseDepthKm(raw?: string | number): number {
  if (typeof raw === 'number') return Math.max(0, raw);
  if (!raw) return 10;
  const n = parseFloat(String(raw));
  return Number.isNaN(n) ? 10 : Math.max(0, n);
}

function safeIsoTime(raw?: string): string {
  if (!raw) return new Date().toISOString();
  const normalized = raw.includes('T')
    ? raw
    : raw.replace(' ', 'T') + (raw.includes('Z') ? '' : 'Z');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDirectBmkg(
  region: RegionBounds,
  feed: BmkgFeedType,
  verifiedOnly: boolean,
  maxDepth: number
): Promise<EarthquakeEvent[]> {
  const events: EarthquakeEvent[] = [];
  const seen = new Set<string>();

  if (feed === 'ql') {
    const [qlRes, lastRes] = await Promise.allSettled([
      fetchJsonWithTimeout('https://bmkg-content-inatews.storage.googleapis.com/gempaQL.json', 10000),
      fetchJsonWithTimeout('https://bmkg-content-inatews.storage.googleapis.com/lastQL.json', 8000),
    ]);

    const pushFeatures = (payload: unknown) => {
      const fc = payload as {
        features?: Array<{
          properties?: Record<string, string>;
          geometry?: { coordinates?: [string | number, string | number, string | number] };
        }>;
      };
      for (const f of fc.features || []) {
        const props = f.properties || {};
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        const mag = Number(props.mag);
        const depth = parseDepthKm(props.depth);
        if (Number.isNaN(lon) || Number.isNaN(lat) || Number.isNaN(mag)) continue;
        const id = props.id || `bmkg-${lon}-${lat}-${props.time || ''}`;
        if (seen.has(id)) continue;
        seen.add(id);

        events.push({
          id,
          lon: Number(lon.toFixed(4)),
          lat: Number(lat.toFixed(4)),
          depth: Number(depth.toFixed(1)),
          mag: Number(mag.toFixed(2)),
          time: safeIsoTime(props.time),
          place: props.place || 'Wilayah Indonesia',
          source: 'BMKG',
          status: props.status || undefined,
          fase: props.fase || undefined,
        });
      }
    };

    if (lastRes.status === 'fulfilled') pushFeatures(lastRes.value);
    if (qlRes.status === 'fulfilled') pushFeatures(qlRes.value);
    if (events.length === 0) throw new Error('Tidak dapat menjangkau server BMKG InaTEWS');
  } else {
    const endpoint =
      feed === 'dirasakan'
        ? 'https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json'
        : 'https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json';

    const [mainRes, autoRes] = await Promise.allSettled([
      fetchJsonWithTimeout(endpoint, 10000),
      fetchJsonWithTimeout('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', 8000),
    ]);

    type TewsItem = {
      DateTime?: string;
      Coordinates?: string;
      Lintang?: string;
      Bujur?: string;
      Magnitude?: string;
      Kedalaman?: string;
      Wilayah?: string;
      Potensi?: string;
      Dirasakan?: string;
    };

    const rawItems: TewsItem[] = [];
    if (autoRes.status === 'fulfilled') {
      const a = autoRes.value as { Infogempa?: { gempa?: TewsItem } };
      if (a?.Infogempa?.gempa) rawItems.push(a.Infogempa.gempa);
    }
    if (mainRes.status === 'fulfilled') {
      const m = mainRes.value as { Infogempa?: { gempa?: TewsItem[] | TewsItem } };
      const g = m?.Infogempa?.gempa;
      if (Array.isArray(g)) rawItems.push(...g);
      else if (g) rawItems.push(g);
    }

    if (rawItems.length === 0) throw new Error('Tidak dapat menjangkau server BMKG TEWS');

    rawItems.forEach((item, idx) => {
      const ll = parseBmkgLatLon(item.Lintang, item.Bujur, item.Coordinates);
      const mag = Number(item.Magnitude);
      if (!ll || Number.isNaN(mag)) return;
      const depth = parseDepthKm(item.Kedalaman);
      const time = safeIsoTime(item.DateTime);
      const key = `${time}-${ll.lat.toFixed(2)}-${ll.lon.toFixed(2)}`;
      if (seen.has(key)) return;
      seen.add(key);

      events.push({
        id: `bmkg-tews-${idx}-${Date.parse(time) || idx}`,
        lon: Number(ll.lon.toFixed(4)),
        lat: Number(ll.lat.toFixed(4)),
        depth: Number(depth.toFixed(1)),
        mag: Number(mag.toFixed(1)),
        time,
        place: item.Wilayah || 'Indonesia',
        source: 'BMKG',
        felt: item.Dirasakan || undefined,
        potential: item.Potensi || undefined,
      });
    });
  }

  return events
    .filter((e) => {
      if (e.lon < region.west || e.lon > region.east || e.lat < region.south || e.lat > region.north) {
        return false;
      }
      if (e.depth > maxDepth) return false;
      if (verifiedOnly && e.status && e.status !== 'M') return false;
      return true;
    })
    .slice(0, 800);
}


/**
 * Fetches live BMKG Indonesia seismicity.
 * Uses Express `/api/bmkg` when running in web server mode, and seamlessly uses
 * direct BMKG endpoints when packaged inside a standalone Android Capacitor APK.
 */
export async function fetchBmkgLive(
  region: RegionBounds,
  feed: BmkgFeedType,
  verifiedOnly: boolean,
  maxDepth: number
): Promise<EarthquakeEvent[]> {
  if (!isNativeAndroidRuntime()) {
    try {
      const qs = new URLSearchParams({
        feed,
        west: String(region.west),
        east: String(region.east),
        south: String(region.south),
        north: String(region.north),
        minmag: '2.0',
        maxdepth: String(maxDepth),
        verified: String(verifiedOnly),
        limit: '800',
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`/api/bmkg?${qs.toString()}`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = await res.json();
          return Array.isArray(data.events) ? data.events : [];
        }
      }
    } catch {
      // Fallback to direct BMKG fetch
    }
  }

  return fetchDirectBmkg(region, feed, verifiedOnly, maxDepth);
}
