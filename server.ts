import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Simple bounded in-memory cache for terrain & basemap tiles
const tileCache = new Map<string, { buf: Buffer; contentType: string; ts: number }>();
const MAX_TILE_CACHE = 400;

function setCachedTile(key: string, buf: Buffer, contentType = 'image/png') {
  if (tileCache.size >= MAX_TILE_CACHE) {
    const firstKey = tileCache.keys().next().value;
    if (firstKey) tileCache.delete(firstKey);
  }
  tileCache.set(key, { buf, contentType, ts: Date.now() });
}

interface NormalizedBmkgEvent {
  id: string;
  lon: number;
  lat: number;
  depth: number;
  mag: number;
  time: string;
  place: string;
  source: 'BMKG';
  status?: string;
  fase?: string;
  felt?: string;
  potential?: string;
}

function parseBmkgLatLon(lintang?: string, bujur?: string, coordinates?: string): { lat: number; lon: number } | null {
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
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TerraGMS/1.0' },
    });
    if (!res.ok) {
      throw new Error(`BMKG upstream HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Live BMKG Indonesia Earthquake API Proxy
  app.get('/api/bmkg', async (req, res) => {
    try {
      const feed = typeof req.query.feed === 'string' ? req.query.feed : 'ql';
      const west = Number(req.query.west ?? 90);
      const east = Number(req.query.east ?? 144);
      const south = Number(req.query.south ?? -14);
      const north = Number(req.query.north ?? 8);
      const minmag = Number(req.query.minmag ?? 2.0);
      const maxdepth = Number(req.query.maxdepth ?? 700);
      const verifiedOnly = req.query.verified === 'true';
      const limit = Math.min(1500, Math.max(10, Number(req.query.limit ?? 800)));

      let events: NormalizedBmkgEvent[] = [];

      if (feed === 'ql') {
        const [qlData, lastData] = await Promise.allSettled([
          fetchJsonWithTimeout('https://bmkg-content-inatews.storage.googleapis.com/gempaQL.json', 12000),
          fetchJsonWithTimeout('https://bmkg-content-inatews.storage.googleapis.com/lastQL.json', 8000),
        ]);

        const seen = new Set<string>();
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
            const id = props.id || `bmkg-${lon}-${lat}-${props.time}`;
            if (seen.has(id)) continue;
            seen.add(id);

            events.push({
              id,
              lon: Number(lon.toFixed(4)),
              lat: Number(lat.toFixed(4)),
              depth: Number(depth.toFixed(1)),
              mag: Number(mag.toFixed(2)),
              time: safeIsoTime(props.time),
              place: props.place || 'Indonesia Region',
              source: 'BMKG',
              status: props.status || undefined,
              fase: props.fase || undefined,
            });
          }
        };

        if (lastData.status === 'fulfilled') pushFeatures(lastData.value);
        if (qlData.status === 'fulfilled') pushFeatures(qlData.value);
        if (events.length === 0 && qlData.status === 'rejected') {
          throw qlData.reason;
        }
      } else {
        const endpoint =
          feed === 'dirasakan'
            ? 'https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json'
            : 'https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json';

        const [mainRes, autoRes] = await Promise.allSettled([
          fetchJsonWithTimeout(endpoint, 10000),
          fetchJsonWithTimeout('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', 8000),
        ]);

        type TeWsItem = {
          Tanggal?: string;
          Jam?: string;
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

        const rawItems: TeWsItem[] = [];
        if (autoRes.status === 'fulfilled') {
          const autoObj = autoRes.value as { Infogempa?: { gempa?: TeWsItem } };
          if (autoObj?.Infogempa?.gempa) rawItems.push(autoObj.Infogempa.gempa);
        }
        if (mainRes.status === 'fulfilled') {
          const mainObj = mainRes.value as { Infogempa?: { gempa?: TeWsItem[] | TeWsItem } };
          const g = mainObj?.Infogempa?.gempa;
          if (Array.isArray(g)) rawItems.push(...g);
          else if (g) rawItems.push(g);
        }

        if (rawItems.length === 0 && mainRes.status === 'rejected') {
          throw mainRes.reason;
        }

        const seen = new Set<string>();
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

      const filtered = events
        .filter((e) => {
          if (e.lon < west || e.lon > east || e.lat < south || e.lat > north) return false;
          if (e.mag < minmag || e.depth > maxdepth) return false;
          if (verifiedOnly && e.status && e.status !== 'M') return false;
          return true;
        })
        .slice(0, limit);

      res.json({
        count: filtered.length,
        totalFetched: events.length,
        feed,
        source: 'BMKG Indonesia',
        events: filtered,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to query BMKG Indonesia API';
      res.status(502).json({ error: message });
    }
  });

  // Live Geomagnetic Storm Kp-Index Proxy (NOAA SWPC)
  app.get('/api/geomagnet/kp', async (_req, res) => {
    try {
      const raw = await fetchJsonWithTimeout(
        'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json',
        8000
      );
      if (!Array.isArray(raw) || raw.length < 2) {
        return res.status(502).json({ error: 'Invalid Kp index response' });
      }
      const entries: Array<{ timeTag: string; kp: number; aRunning: number | null }> = [];
      for (let i = 1; i < raw.length; i++) {
        const row = raw[i];
        if (!Array.isArray(row) || row.length < 2) continue;
        const kp = Number(row[1]);
        if (!Number.isFinite(kp)) continue;
        const aVal = row[2] !== undefined ? Number(row[2]) : NaN;
        entries.push({
          timeTag: String(row[0]),
          kp,
          aRunning: Number.isFinite(aVal) ? aVal : null,
        });
      }
      const recent = entries.slice(-12);
      const latest = recent[recent.length - 1];
      if (!latest) {
        return res.status(502).json({ error: 'No Kp index entries found' });
      }
      res.json({
        latestKp: latest.kp,
        latestTime: latest.timeTag,
        entries: recent,
        source: 'NOAA SWPC Planetary K-Index (Live)',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch Kp index';
      res.status(502).json({ error: msg });
    }
  });

  // AWS / Mapzen Terrarium Elevation Tile Proxy (Global Topography & Bathymetry)
  app.get('/api/terrain/:z/:x/:y.png', async (req, res) => {
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);

    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 10 ||
      x < 0 ||
      y < 0 ||
      x >= 2 ** z ||
      y >= 2 ** z
    ) {
      return res.status(400).send('Invalid tile coordinates');
    }

    const cacheKey = `${z}/${x}/${y}`;
    const cached = tileCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=2592000');
      return res.send(cached.buf);
    }

    try {
      const tileUrl = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(tileUrl, { signal: controller.signal });
      clearTimeout(timeout);

      if (!response.ok) {
        return res.status(response.status).send('Tile upstream error');
      }

      const arrayBuf = await response.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      setCachedTile(cacheKey, buf, 'image/png');

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=2592000');
      res.send(buf);
    } catch {
      res.status(504).send('Terrain tile fetch failed');
    }
  });

  const BASEMAP_TILE_TEMPLATES: Record<string, string> = {
    'esri-satellite':
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    'esri-topo':
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    'esri-ocean':
      'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
    osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    opentopo: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
  };

  app.get('/api/basemap/:style/:z/:x/:y', async (req, res) => {
    const style = req.params.style;
    if (!Object.prototype.hasOwnProperty.call(BASEMAP_TILE_TEMPLATES, style)) {
      return res.status(400).send('Invalid basemap style');
    }

    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 18 ||
      x < 0 ||
      y < 0 ||
      x >= 2 ** z ||
      y >= 2 ** z
    ) {
      return res.status(400).send('Invalid tile coordinates');
    }

    const cacheKey = `bm-${style}-${z}/${x}/${y}`;
    const cached = tileCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      return res.send(cached.buf);
    }

    try {
      const tileUrl = BASEMAP_TILE_TEMPLATES[style]
        .replace('{z}', String(z))
        .replace('{x}', String(x))
        .replace('{y}', String(y));
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const response = await fetch(tileUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'TerraGMS/1.0' },
      });
      clearTimeout(timeout);

      if (!response.ok) {
        return res.status(response.status).send('Basemap upstream error');
      }

      const contentType = response.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/')) {
        return res.status(502).send('Invalid basemap tile content');
      }
      const arrayBuf = await response.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      setCachedTile(cacheKey, buf, contentType);

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.send(buf);
    } catch {
      res.status(504).send('Basemap tile fetch failed');
    }
  });

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    if (process.env.ENABLE_HMR !== 'true') {
      process.env.DISABLE_HMR = 'true';
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // In disabled-HMR cloud environments, serve a clean WebSocket-free client shim
    // so /@vite/client never throws "WebSocket closed without opened."
    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export class ErrorOverlay {}
`);
      });
    }

    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TerraGMS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
