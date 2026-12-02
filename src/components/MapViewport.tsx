import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import L from 'leaflet';
import {
  geoEquirectangular,
  geoGraticule,
  geoMercator,
  geoNaturalEarth1,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  LocateFixed,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import appIconImg from '../assets/images/terragms_emblem.png';
import indonesiaGeo from '../data/indonesia-10m.json';
import { PLATE_BOUNDARIES } from '../data/presets';
import type {
  BasemapId,
  CptPalette,
  CrossSectionLine,
  EarthquakeEvent,
  FieldWaypoint,
  FocalMechanism,
  MapConfig,
  RulerMeasure,
} from '../types/geophysics';
import { CPT_PALETTES, DEPTH_BINS, getDepthColor, sampleCptRgb } from '../utils/cptPalettes';
import { drawBeachballOnCanvas } from '../utils/focalMechanism';
import { bearingDeg, formatCoord, haversineKm } from '../utils/geodesy';
import { isNativeAndroidRuntime, saveNativeExportFile } from '../utils/nativeAlertBridge';
import { getWaypointCategoryLabel, getWaypointColor } from './FieldSurveyPanel';

export type MapInteractionMode =
  | 'inspect'
  | 'pick-transect-a'
  | 'pick-transect-b'
  | 'place-meca'
  | 'pick-waypoint'
  | 'pick-ruler-1'
  | 'pick-ruler-2';

export interface MapViewportHandle {
  exportPng: () => Promise<void>;
  exportSvg: () => Promise<void>;
  focusLocation: (lon: number, lat: number, zoom?: number) => void;
}

interface MapViewportProps {
  config: MapConfig;
  earthquakes: EarthquakeEvent[];
  mechanisms: FocalMechanism[];
  crossSection: CrossSectionLine;
  waypoints: FieldWaypoint[];
  ruler: RulerMeasure;
  interactionMode: MapInteractionMode;
  selectedEqId: string | null;
  selectedEq?: EarthquakeEvent | null;
  showIsoseismal?: boolean;
  hasUserFetchedBmkg?: boolean;
  selectedMecaId: string | null;
  onRegionChange: (west: number, east: number, south: number, north: number) => void;
  onResetRegion: () => void;
  onUpdateConfig: (patch: Partial<MapConfig>) => void;
  onSelectEarthquake: (eq: EarthquakeEvent | null) => void;
  onToggleIsoseismal?: () => void;
  onSelectMechanism: (meca: FocalMechanism | null) => void;
  onMapPickCoord: (lon: number, lat: number) => void;
  onExportStatus?: (message: string, isError?: boolean) => void;
}

interface TileCacheEntry {
  status: 'loading' | 'loaded' | 'error';
  ts: number;
  data?: Uint8ClampedArray;
  width?: number;
  height?: number;
}

const MAX_TERRARIUM_CACHE = 90;
const globalTileCache = new Map<string, TileCacheEntry>();

function setTileCacheEntry(key: string, entry: TileCacheEntry): void {
  if (globalTileCache.has(key)) {
    globalTileCache.delete(key);
  }
  globalTileCache.set(key, entry);
  while (globalTileCache.size > MAX_TERRARIUM_CACHE) {
    const oldestKey = globalTileCache.keys().next().value;
    if (oldestKey === undefined) break;
    globalTileCache.delete(oldestKey);
  }
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const BASEMAP_SPECS: Record<
  BasemapId,
  {
    label: string;
    short: string;
    url?: string;
    subdomains?: string;
    attribution: string;
    maxZoom: number;
  }
> = {
  'esri-satellite': {
    label: 'Satelit (Esri)',
    short: 'Satelit',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  'esri-topo': {
    label: 'Topografi (Esri)',
    short: 'Topo',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  'esri-ocean': {
    label: 'Batimetri Laut',
    short: 'Ocean',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri GEBCO',
    maxZoom: 13,
  },
  osm: {
    label: 'OpenStreetMap',
    short: 'OSM',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  opentopo: {
    label: 'OpenTopoMap',
    short: 'Kontur',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '&copy; OpenStreetMap &copy; OpenTopoMap',
    maxZoom: 17,
  },
  'gmt-terrain': {
    label: 'DEM Hillshade (Terrarium)',
    short: 'DEM Hillshade',
    attribution: 'Terrain &copy; Mapzen / AWS Terrarium',
    maxZoom: 12,
  },
};

function lonLatToTileXY(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = clampedLat * DEG2RAD;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function sampleElevationMeters(lon: number, lat: number, z: number): number | null {
  const n = 2 ** z;
  const { x: fx, y: fy } = lonLatToTileXY(lon, lat, z);
  const tx = ((Math.floor(fx) % n) + n) % n;
  const ty = Math.max(0, Math.min(n - 1, Math.floor(fy)));
  const entry = globalTileCache.get(`${z}/${tx}/${ty}`);
  if (!entry || entry.status !== 'loaded' || !entry.data || !entry.width || !entry.height) {
    return null;
  }
  const px = Math.min(entry.width - 1, Math.max(0, Math.floor((fx - Math.floor(fx)) * entry.width)));
  const py = Math.min(entry.height - 1, Math.max(0, Math.floor((fy - Math.floor(fy)) * entry.height)));
  const idx = (py * entry.width + px) * 4;
  return entry.data[idx] * 256 + entry.data[idx + 1] + entry.data[idx + 2] / 256 - 32768;
}

interface TerrariumRenderOpts {
  cpt: CptPalette;
  hillshade: boolean;
  sunAzimuth: number;
  sunAltitude: number;
  exaggeration: number;
  showContours: boolean;
}

function paintTerrariumTile(
  canvas: HTMLCanvasElement,
  data: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  z: number,
  latApprox: number,
  opts: TerrariumRenderOpts
) {
  const step = 2;
  const rw = Math.floor(srcW / step);
  const rh = Math.floor(srcH / step);
  const off = document.createElement('canvas');
  off.width = rw;
  off.height = rh;
  const octx = off.getContext('2d');
  if (!octx) return;

  const imgData = octx.createImageData(rw, rh);
  const elevGrid = new Float32Array(rw * rh);
  for (let gy = 0; gy < rh; gy++) {
    const sy = gy * step;
    for (let gx = 0; gx < rw; gx++) {
      const sx = gx * step;
      const pIdx = (sy * srcW + sx) * 4;
      elevGrid[gy * rw + gx] = data[pIdx] * 256 + data[pIdx + 1] + data[pIdx + 2] / 256 - 32768;
    }
  }

  const azRad = ((360 - opts.sunAzimuth + 90) * Math.PI) / 180;
  const altRad = opts.sunAltitude * DEG2RAD;
  const zenithRad = Math.PI / 2 - altRad;
  const metersPerPx =
    ((40075016 * Math.cos(latApprox * DEG2RAD)) / (256 * 2 ** z)) * step;

  for (let gy = 0; gy < rh; gy++) {
    for (let gx = 0; gx < rw; gx++) {
      const idx = gy * rw + gx;
      const elev = elevGrid[idx];
      const [r0, g0, b0] = sampleCptRgb(opts.cpt, elev);
      let shade = 1.0;

      if (opts.hillshade && gx > 0 && gx < rw - 1 && gy > 0 && gy < rh - 1) {
        const eL = elevGrid[idx - 1];
        const eR = elevGrid[idx + 1];
        const eU = elevGrid[idx - rw];
        const eD = elevGrid[idx + rw];
        const dzdx = ((eR - eL) / (2 * metersPerPx)) * opts.exaggeration * 2.2;
        const dzdy = ((eD - eU) / (2 * metersPerPx)) * opts.exaggeration * 2.2;
        const slope = Math.atan(Math.hypot(dzdx, dzdy));
        const aspect = dzdx !== 0 || dzdy !== 0 ? Math.atan2(dzdy, -dzdx) : 0;
        const hs =
          Math.cos(zenithRad) * Math.cos(slope) +
          Math.sin(zenithRad) * Math.sin(slope) * Math.cos(azRad - aspect);
        shade = 0.68 + Math.max(0, Math.min(1, hs)) * 0.54;
      }

      let contourDarken = 1.0;
      if (opts.showContours && gx < rw - 1 && gy < rh - 1) {
        const interval = 500;
        const c0 = Math.floor(elev / interval);
        if (c0 !== Math.floor(elevGrid[idx + 1] / interval) || c0 !== Math.floor(elevGrid[idx + rw] / interval)) {
          contourDarken = 0.68;
        }
      }

      const oIdx = idx * 4;
      imgData.data[oIdx] = Math.min(255, Math.max(0, Math.round(r0 * shade * contourDarken)));
      imgData.data[oIdx + 1] = Math.min(255, Math.max(0, Math.round(g0 * shade * contourDarken)));
      imgData.data[oIdx + 2] = Math.min(255, Math.max(0, Math.round(b0 * shade * contourDarken)));
      imgData.data[oIdx + 3] = 255;
    }
  }

  octx.putImageData(imgData, 0, 0);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  }
}

class GmtTerrainGridLayer extends L.GridLayer {
  private getOpts: () => TerrariumRenderOpts;

  constructor(options: L.GridLayerOptions, getOpts: () => TerrariumRenderOpts) {
    super(options);
    this.getOpts = getOpts;
  }

  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('canvas');
    const size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;

    const z = Math.min(10, Math.max(0, coords.z));
    const n = 2 ** z;
    const x = ((coords.x % n) + n) % n;
    const y = coords.y;

    if (y < 0 || y >= n) {
      setTimeout(() => done(undefined, tile), 0);
      return tile;
    }

    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
    const latApprox = latRad * RAD2DEG;
    const key = `${z}/${x}/${y}`;
    const cached = globalTileCache.get(key);
    const now = Date.now();

    if (cached && cached.status === 'loaded' && cached.data && cached.width && cached.height) {
      setTileCacheEntry(key, cached);
      paintTerrariumTile(tile, cached.data, cached.width, cached.height, z, latApprox, this.getOpts());
      setTimeout(() => done(undefined, tile), 0);
      return tile;
    }

    const tryFetch = (useDirectS3: boolean) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = img.width;
        off.height = img.height;
        const octx = off.getContext('2d', { willReadFrequently: true });
        if (octx) {
          octx.drawImage(img, 0, 0);
          const idata = octx.getImageData(0, 0, img.width, img.height);
          setTileCacheEntry(key, {
            status: 'loaded',
            ts: Date.now(),
            data: idata.data,
            width: img.width,
            height: img.height,
          });
          paintTerrariumTile(tile, idata.data, img.width, img.height, z, latApprox, this.getOpts());
        }
        done(undefined, tile);
      };
      img.onerror = () => {
        if (!useDirectS3) {
          tryFetch(true);
        } else {
          setTileCacheEntry(key, { status: 'error', ts: now });
          done(undefined, tile);
        }
      };
      img.src = useDirectS3
        ? `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
        : `/api/terrain/${z}/${x}/${y}.png`;
    };

    tryFetch(isNativeAndroidRuntime());
    return tile;
  }
}

function tileXYToLonLat(tx: number, ty: number, z: number): { lon: number; lat: number } {
  const n = 2 ** z;
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  return { lon, lat: latRad * RAD2DEG };
}

function loadImageCorsSafe(url: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (res: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

async function loadBasemapTileForExport(
  basemap: BasemapId,
  z: number,
  x: number,
  y: number
): Promise<HTMLImageElement | null> {
  const spec = BASEMAP_SPECS[basemap];
  if (!spec?.url) return null;
  const sub = spec.subdomains ? spec.subdomains[0] : 'a';
  const directUrl = spec.url
    .replace('{s}', sub)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));

  const direct = await loadImageCorsSafe(directUrl, 4500);
  if (direct) return direct;

  if (!isNativeAndroidRuntime()) {
    return loadImageCorsSafe(`/api/basemap/${basemap}/${z}/${x}/${y}`, 5000);
  }
  return null;
}

async function ensureTerrariumTileForExport(z: number, x: number, y: number): Promise<void> {
  const key = `${z}/${x}/${y}`;
  const existing = globalTileCache.get(key);
  if (existing && existing.status === 'loaded' && existing.data) return;

  const tryUrl = async (url: string): Promise<boolean> => {
    const img = await loadImageCorsSafe(url, 4000);
    if (!img) return false;
    const off = document.createElement('canvas');
    off.width = img.width;
    off.height = img.height;
    const octx = off.getContext('2d', { willReadFrequently: true });
    if (!octx) return false;
    octx.drawImage(img, 0, 0);
    const idata = octx.getImageData(0, 0, img.width, img.height);
    setTileCacheEntry(key, {
      status: 'loaded',
      ts: Date.now(),
      data: idata.data,
      width: img.width,
      height: img.height,
    });
    return true;
  };

  if (!isNativeAndroidRuntime()) {
    const okProxy = await tryUrl(`/api/terrain/${z}/${x}/${y}.png`);
    if (okProxy) return;
  }
  await tryUrl(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`);
}

function drawRoundedBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  opts: {
    bg?: string;
    fg?: string;
    border?: string;
    font?: string;
    padX?: number;
    height?: number;
  } = {}
) {
  const font = opts.font || '600 11px "JetBrains Mono", monospace';
  const padX = opts.padX ?? 6;
  const h = opts.height ?? 18;
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = 4;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();

  ctx.fillStyle = opts.bg || 'rgba(27,34,44,0.92)';
  ctx.fill();
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = opts.fg || '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEarthquakePopupHtml(eq: EarthquakeEvent, isIsoseismalActive: boolean): string {
  const depthCol = getDepthColor(eq.depth);
  const timeUtc = eq.time ? eq.time.slice(0, 16).replace('T', ' ') : '-';
  const momentNm = Math.pow(10, 1.5 * eq.mag + 9.1).toExponential(1);
  const energyKt = (Math.pow(10, 1.5 * eq.mag + 4.8) / 4.184e12).toFixed(1);
  const statusTag = eq.status ? ` · Status ${escapeHtml(eq.status)}` : '';
  const phasesTag = eq.fase ? ` · ${escapeHtml(eq.fase)} fase` : '';
  const feltHtml = eq.felt
    ? `<div style="margin-top:4px;font-size:10.5px;color:#DC2626;font-weight:600;">Dirasakan: ${escapeHtml(eq.felt)}</div>`
    : '';
  const potHtml = eq.potential
    ? `<div style="margin-top:2px;font-size:10px;opacity:0.85;">${escapeHtml(eq.potential)}</div>`
    : '';
  const activeClass = isIsoseismalActive ? ' is-active' : '';
  const btnLabel = isIsoseismalActive ? 'Radius MMI Guncangan: ON' : 'Tampilkan Radius MMI';

  return `<div style="font-family:'Plus Jakarta Sans',sans-serif;min-width:210px;max-width:265px;line-height:1.4;">
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
      <span style="display:inline-block;padding:1px 6px;border-radius:3px;background:${depthCol};color:#fff;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:11px;">M ${eq.mag.toFixed(1)}</span>
      <span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;opacity:0.85;">Depth ${eq.depth.toFixed(1)} km</span>
    </div>
    <div style="font-weight:700;font-size:12px;margin-bottom:4px;">${escapeHtml(eq.place)}</div>
    <div style="font-family:'JetBrains Mono',monospace;font-size:10.5px;opacity:0.9;">
      ${formatCoord(eq.lat, 'lat')} · ${formatCoord(eq.lon, 'lon')}<br/>
      ${escapeHtml(timeUtc)} UTC<br/>
      M₀ ${momentNm} N·m · Eₛ ${energyKt} kt
    </div>
    <div style="margin-top:4px;font-size:10px;color:#2563EB;font-weight:600;">
      Sumber: ${escapeHtml(eq.source)}${statusTag}${phasesTag}
    </div>
    ${feltHtml}${potHtml}
    <button type="button" class="terragms-mmi-btn${activeClass}">${btnLabel}</button>
  </div>`;
}

// Standalone high-res GMT publication figure renderer (used for PNG/SVG export)
async function renderGmtPublicationCanvas(
  targetCanvas: HTMLCanvasElement,
  dpr: number,
  config: MapConfig,
  earthquakes: EarthquakeEvent[],
  mechanisms: FocalMechanism[],
  crossSection: CrossSectionLine,
  waypoints: FieldWaypoint[],
  ruler: RulerMeasure,
  selectedEq: EarthquakeEvent | null,
  selectedMecaId: string | null,
  showIsoseismal: boolean,
  hasUserFetchedBmkg = false
): Promise<{ w: number; h: number }> {
  const { west, east, south, north } = config.region;
  const cLon = (west + east) / 2;
  const cLat = (south + north) / 2;

  const logoImgPromise = loadImageCorsSafe(appIconImg, 3000);

  let unitProj: GeoProjection;
  if (config.projection === 'Q') unitProj = geoEquirectangular().scale(1).translate([0, 0]);
  else if (config.projection === 'N') unitProj = geoNaturalEarth1().scale(1).translate([0, 0]);
  else if (config.projection === 'G')
    unitProj = geoOrthographic().rotate([-cLon, -cLat]).clipAngle(90).scale(1).translate([0, 0]);
  else unitProj = geoMercator().scale(1).translate([0, 0]);

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const pt of [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
  ] as Array<[number, number]>) {
    const p = unitProj(pt);
    if (!p || Number.isNaN(p[0]) || Number.isNaN(p[1])) continue;
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }

  const geoAspect = (maxX - minX) / Math.max(1e-4, maxY - minY);
  const w = geoAspect < 0.85 ? 1160 : 1600;
  const h = geoAspect < 0.85 ? 1480 : 1040;

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return { w, h };
  targetCanvas.width = Math.floor(w * dpr);
  targetCanvas.height = Math.floor(h * dpr);
  ctx.save();
  ctx.scale(dpr, dpr);

  const paperBg = config.paperDark ? '#141920' : '#F5F6F3';
  const paperInk = config.paperDark ? '#E6EDF3' : '#111827';
  const paperMuted = config.paperDark ? '#8B949E' : '#4B5563';

  ctx.fillStyle = paperBg;
  ctx.fillRect(0, 0, w, h);

  const showDem = config.showTopography || config.basemap === 'gmt-terrain';
  const marginLeft = 72;
  const marginRight = 40;
  const marginTop = 68;
  const marginBottom = config.showColorbar && showDem ? 98 : 66;
  const availW = Math.max(120, w - marginLeft - marginRight);
  const availH = Math.max(120, h - marginTop - marginBottom);

  const k = Math.min(availW / Math.max(1e-4, maxX - minX), availH / Math.max(1e-4, maxY - minY));
  const frame = {
    x: marginLeft + (availW - (maxX - minX) * k) / 2,
    y: marginTop + (availH - (maxY - minY) * k) / 2,
    w: (maxX - minX) * k,
    h: (maxY - minY) * k,
  };
  const proj = unitProj.scale(k).translate([frame.x - minX * k, frame.y - minY * k]);
  const pathGen = geoPath(proj, ctx);

  // Header strip: TerraGMS logo (left), Title (center), Projection tag (right)
  const logoImg = await logoImgPromise;
  const headerMidY = Math.max(25, frame.y - 34);
  const logoSize = 28;
  const logoX = frame.x;
  const logoY = headerMidY - logoSize / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(logoX, logoY, logoSize, logoSize);
  ctx.clip();
  if (logoImg) {
    ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
  } else {
    ctx.fillStyle = '#1E40AF';
    ctx.fillRect(logoX, logoY, logoSize, logoSize);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 11px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TG', logoX + logoSize / 2, logoY + logoSize / 2);
  }
  ctx.restore();
  ctx.strokeStyle = config.paperDark ? '#2B3544' : '#CBD2D9';
  ctx.lineWidth = 1;
  ctx.strokeRect(logoX, logoY, logoSize, logoSize);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 13.5px "Outfit", system-ui, sans-serif';
  ctx.fillStyle = paperInk;
  ctx.fillText('TerraGMS', logoX + logoSize + 8, headerMidY - 5.5);
  ctx.font = '500 9px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = paperMuted;
  ctx.fillText('Geophysical Mapping Studio', logoX + logoSize + 8, headerMidY + 7);

  const projLabelMap: Record<MapConfig['projection'], string> = {
    M: 'Mercator',
    Q: 'Equirectangular',
    N: 'Natural Earth',
    G: 'Orthographic',
  };
  ctx.font = '500 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = paperMuted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Proyeksi ${projLabelMap[config.projection]}`, frame.x + frame.w, headerMidY);

  if (config.title.trim()) {
    const titleFont = frame.w < 740 ? '600 17px "Outfit", system-ui, sans-serif' : '600 20px "Outfit", system-ui, sans-serif';
    ctx.font = titleFont;
    ctx.fillStyle = paperInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxTitleW = Math.max(180, frame.w - 340);
    ctx.fillText(config.title, frame.x + frame.w / 2, headerMidY, maxTitleW);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.w, frame.h);
  ctx.clip();

  const cptDef = CPT_PALETTES[config.cpt];
  ctx.fillStyle = showDem ? cptDef.oceanBase : config.paperDark ? '#111827' : '#dbeafe';
  ctx.fillRect(frame.x, frame.y, frame.w, frame.h);

  ctx.beginPath();
  pathGen(indonesiaGeo.countries as unknown as GeoPermissibleObjects);
  ctx.fillStyle = showDem ? cptDef.landBase : config.paperDark ? '#1e293b' : '#e2e8f0';
  ctx.fill();

  const lonSpan = Math.abs(east - west);

  // 1. Basemap tile compositing for Mercator (matches live Leaflet basemap)
  let basemapDrawn = false;
  const basemapSpec = BASEMAP_SPECS[config.basemap];
  if (config.basemap !== 'gmt-terrain' && basemapSpec?.url && config.projection === 'M') {
    const idealZ = Math.round(
      Math.log2((frame.w / 256) * (360 / Math.max(0.05, east - west)))
    );
    let tileZ = Math.max(3, Math.min(basemapSpec.maxZoom, 12, idealZ));
    while (tileZ > 3) {
      const nT = 2 ** tileZ;
      const nwT = lonLatToTileXY(west, north, tileZ);
      const seT = lonLatToTileXY(east, south, tileZ);
      const txSpan = Math.min(nT - 1, Math.floor(seT.x)) - Math.max(0, Math.floor(nwT.x)) + 1;
      const tySpan = Math.min(nT - 1, Math.floor(seT.y)) - Math.max(0, Math.floor(nwT.y)) + 1;
      if (txSpan * tySpan <= 36) break;
      tileZ--;
    }

    const n = 2 ** tileZ;
    const nw = lonLatToTileXY(west, north, tileZ);
    const se = lonLatToTileXY(east, south, tileZ);
    const txMin = Math.max(0, Math.floor(nw.x));
    const txMax = Math.min(n - 1, Math.floor(se.x));
    const tyMin = Math.max(0, Math.floor(nw.y));
    const tyMax = Math.min(n - 1, Math.floor(se.y));

    const tileJobs: Array<{ tx: number; ty: number }> = [];
    for (let ty = tyMin; ty <= tyMax; ty++) {
      for (let tx = txMin; tx <= txMax; tx++) {
        tileJobs.push({ tx, ty });
      }
    }

    const loadedTiles = await Promise.all(
      tileJobs.map(async ({ tx, ty }) => ({
        tx,
        ty,
        img: await loadBasemapTileForExport(config.basemap, tileZ, tx, ty),
      }))
    );

    for (const item of loadedTiles) {
      if (!item.img) continue;
      const llNW = tileXYToLonLat(item.tx, item.ty, tileZ);
      const llSE = tileXYToLonLat(item.tx + 1, item.ty + 1, tileZ);
      const pNW = proj([llNW.lon, llNW.lat]);
      const pSE = proj([llSE.lon, llSE.lat]);
      if (!pNW || !pSE) continue;
      const dw = pSE[0] - pNW[0];
      const dh = pSE[1] - pNW[1];
      if (dw > 0 && dh > 0) {
        ctx.drawImage(item.img, pNW[0], pNW[1], dw + 0.6, dh + 0.6);
        basemapDrawn = true;
      }
    }
  }

  // 2. DEM Terrarium Hillshade + CPT + Contour Overlay
  const exportZoom = lonSpan > 40 ? 3 : lonSpan > 16 ? 4 : lonSpan > 7 ? 5 : 6;
  if (showDem) {
    const nDem = 2 ** exportZoom;
    const nwDem = lonLatToTileXY(west, north, exportZoom);
    const seDem = lonLatToTileXY(east, south, exportZoom);
    const demJobs: Array<{ tx: number; ty: number }> = [];
    for (let ty = Math.max(0, Math.floor(nwDem.y)); ty <= Math.min(nDem - 1, Math.floor(seDem.y)); ty++) {
      for (let tx = Math.max(0, Math.floor(nwDem.x)); tx <= Math.min(nDem - 1, Math.floor(seDem.x)); tx++) {
        demJobs.push({ tx, ty });
      }
    }
    await Promise.all(
      demJobs.slice(0, 24).map((t) => ensureTerrariumTileForExport(exportZoom, t.tx, t.ty))
    );

    const step = 3;
    const rw = Math.ceil(frame.w / step);
    const rh = Math.ceil(frame.h / step);
    const off = document.createElement('canvas');
    off.width = rw;
    off.height = rh;
    const octx = off.getContext('2d');
    if (octx) {
      const imgData = octx.createImageData(rw, rh);
      const elevGrid = new Float32Array(rw * rh);
      const validGrid = new Uint8Array(rw * rh);
      let anyTile = false;

      for (let gy = 0; gy < rh; gy++) {
        for (let gx = 0; gx < rw; gx++) {
          const ll = proj.invert?.([frame.x + gx * step, frame.y + gy * step]);
          if (!ll) continue;
          const elev = sampleElevationMeters(ll[0], ll[1], exportZoom);
          if (elev === null) continue;
          anyTile = true;
          const idx = gy * rw + gx;
          elevGrid[idx] = elev;
          validGrid[idx] = 1;
        }
      }

      if (anyTile) {
        const azRad = ((360 - config.sunAzimuth + 90) * Math.PI) / 180;
        const altRad = config.sunAltitude * DEG2RAD;
        const zenithRad = Math.PI / 2 - altRad;
        const metersPerPx =
          ((40075016 * Math.cos(cLat * DEG2RAD)) / (frame.w / Math.max(0.05, lonSpan / 360))) *
          step;

        for (let gy = 0; gy < rh; gy++) {
          for (let gx = 0; gx < rw; gx++) {
            const idx = gy * rw + gx;
            if (!validGrid[idx]) continue;
            const elev = elevGrid[idx];
            const [r0, g0, b0] = sampleCptRgb(config.cpt, elev);
            let shade = 1.0;

            if (config.hillshade && gx > 0 && gx < rw - 1 && gy > 0 && gy < rh - 1) {
              if (
                validGrid[idx - 1] &&
                validGrid[idx + 1] &&
                validGrid[idx - rw] &&
                validGrid[idx + rw]
              ) {
                const dzdx =
                  ((elevGrid[idx + 1] - elevGrid[idx - 1]) / (2 * Math.max(50, metersPerPx))) *
                  config.exaggeration *
                  2.2;
                const dzdy =
                  ((elevGrid[idx + rw] - elevGrid[idx - rw]) / (2 * Math.max(50, metersPerPx))) *
                  config.exaggeration *
                  2.2;
                const slope = Math.atan(Math.hypot(dzdx, dzdy));
                const aspect = dzdx !== 0 || dzdy !== 0 ? Math.atan2(dzdy, -dzdx) : 0;
                const hs =
                  Math.cos(zenithRad) * Math.cos(slope) +
                  Math.sin(zenithRad) * Math.sin(slope) * Math.cos(azRad - aspect);
                shade = 0.68 + Math.max(0, Math.min(1, hs)) * 0.54;
              }
            }

            let contourDarken = 1.0;
            if (config.showContours && gx < rw - 1 && gy < rh - 1) {
              const c0 = Math.floor(elev / 500);
              if (
                (validGrid[idx + 1] && c0 !== Math.floor(elevGrid[idx + 1] / 500)) ||
                (validGrid[idx + rw] && c0 !== Math.floor(elevGrid[idx + rw] / 500))
              ) {
                contourDarken = 0.68;
              }
            }

            const pIdx = idx * 4;
            imgData.data[pIdx] = Math.min(255, Math.max(0, Math.round(r0 * shade * contourDarken)));
            imgData.data[pIdx + 1] = Math.min(255, Math.max(0, Math.round(g0 * shade * contourDarken)));
            imgData.data[pIdx + 2] = Math.min(255, Math.max(0, Math.round(b0 * shade * contourDarken)));
            imgData.data[pIdx + 3] = 255;
          }
        }
        octx.putImageData(imgData, 0, 0);
        ctx.save();
        ctx.globalAlpha = config.basemap === 'gmt-terrain' || !basemapDrawn ? 1.0 : 0.72;
        ctx.drawImage(off, frame.x, frame.y, frame.w, frame.h);
        ctx.restore();
      }
    }
  }

  // 3. Coordinate Graticule Grid
  const gridStepDeg = lonSpan > 25 ? 5 : lonSpan > 8 ? 2 : lonSpan > 3 ? 1 : 0.5;
  if (config.showGrid) {
    ctx.beginPath();
    pathGen(geoGraticule().step([gridStepDeg, gridStepDeg])());
    ctx.strokeStyle =
      config.paperDark || basemapDrawn ? 'rgba(226,232,240,0.28)' : 'rgba(15,23,42,0.22)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 4. Coastlines & Borders
  if (config.showCoastlines || (!basemapDrawn && !showDem)) {
    ctx.beginPath();
    pathGen(indonesiaGeo.countries as unknown as GeoPermissibleObjects);
    ctx.strokeStyle =
      config.showCoastlines
        ? config.paperDark || basemapDrawn
          ? 'rgba(56,189,248,0.85)'
          : 'rgba(15,23,42,0.85)'
        : config.paperDark
          ? 'rgba(148,163,184,0.85)'
          : 'rgba(15,23,42,0.85)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  if (config.showBorders) {
    ctx.beginPath();
    pathGen(indonesiaGeo.borders as unknown as GeoPermissibleObjects);
    ctx.strokeStyle =
      config.paperDark || basemapDrawn ? 'rgba(203,213,225,0.55)' : 'rgba(71,85,105,0.55)';
    ctx.lineWidth = 0.9;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 5. PuSGeN Faults & Subduction Trenches (with trench teeth)
  if (config.showPlateBoundaries) {
    for (const seg of PLATE_BOUNDARIES) {
      ctx.beginPath();
      pathGen({ type: 'LineString', coordinates: seg.coords } as unknown as GeoPermissibleObjects);
      ctx.strokeStyle =
        seg.type === 'subduction'
          ? '#DC2626'
          : seg.type === 'thrust'
            ? '#EA580C'
            : seg.type === 'ridge'
              ? '#CA8A04'
              : '#2563EB';
      ctx.lineWidth = seg.type === 'subduction' ? 2.4 : seg.type === 'thrust' ? 1.8 : 1.6;
      if (seg.type === 'thrust') ctx.setLineDash([6, 3]);
      else if (seg.type === 'ridge') ctx.setLineDash([5, 4]);
      else ctx.setLineDash([]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (seg.type === 'subduction') {
        const step = Math.max(6, Math.ceil(seg.coords.length / 10));
        for (let i = 0; i < seg.coords.length - 1; i += step) {
          const [lon1, lat1] = seg.coords[i];
          const [lon2, lat2] = seg.coords[i + 1];
          const p1 = proj([lon1, lat1]);
          const p2 = proj([lon2, lat2]);
          if (!p1 || !p2) continue;
          const mx = (p1[0] + p2[0]) / 2;
          const my = (p1[1] + p2[1]) / 2;
          const ang = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.moveTo(-4, 0);
          ctx.lineTo(4, 0);
          ctx.lineTo(0, -7);
          ctx.closePath();
          ctx.fillStyle = '#DC2626';
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  // 6. Cross-Section Swath + Transect A -> A'
  if (crossSection.enabled) {
    const dLat = crossSection.lat2 - crossSection.lat1;
    const dLon = crossSection.lon2 - crossSection.lon1;
    const totalKm = Math.max(
      1,
      haversineKm(crossSection.lon1, crossSection.lat1, crossSection.lon2, crossSection.lat2)
    );
    const halfKm = crossSection.widthKm / 2;
    const degPerKm = Math.hypot(dLon, dLat) / totalKm;
    const nx = -dLat * ((halfKm * degPerKm) / Math.max(1e-5, Math.hypot(dLon, dLat)));
    const ny = dLon * ((halfKm * degPerKm) / Math.max(1e-5, Math.hypot(dLon, dLat)));

    const polyPts = [
      proj([crossSection.lon1 + nx, crossSection.lat1 + ny]),
      proj([crossSection.lon2 + nx, crossSection.lat2 + ny]),
      proj([crossSection.lon2 - nx, crossSection.lat2 - ny]),
      proj([crossSection.lon1 - nx, crossSection.lat1 - ny]),
    ].filter((p): p is [number, number] => Boolean(p));

    if (polyPts.length === 4) {
      ctx.beginPath();
      ctx.moveTo(polyPts[0][0], polyPts[0][1]);
      for (let i = 1; i < polyPts.length; i++) ctx.lineTo(polyPts[i][0], polyPts[i][1]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(37,99,235,0.14)';
      ctx.fill();
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const pA = proj([crossSection.lon1, crossSection.lat1]);
    const pB = proj([crossSection.lon2, crossSection.lat2]);
    if (pA && pB) {
      ctx.beginPath();
      ctx.moveTo(pA[0], pA[1]);
      ctx.lineTo(pB[0], pB[1]);
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      drawRoundedBadge(ctx, 'A', pA[0], pA[1], { bg: '#1E40AF', border: '#ffffff' });
      drawRoundedBadge(ctx, "A'", pB[0], pB[1], { bg: '#1E40AF', border: '#ffffff' });
    }
  }

  // 7. Field Survey Geodesic Ruler R1 -> R2
  if (ruler.enabled) {
    const r1 = proj([ruler.lon1, ruler.lat1]);
    const r2 = proj([ruler.lon2, ruler.lat2]);
    if (r1 && r2) {
      ctx.beginPath();
      ctx.moveTo(r1[0], r1[1]);
      ctx.lineTo(r2[0], r2[1]);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      const distKm = haversineKm(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2);
      const az = Math.round(bearingDeg(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2));
      drawRoundedBadge(ctx, `${distKm.toFixed(1)} km · ${az}°`, (r1[0] + r2[0]) / 2, (r1[1] + r2[1]) / 2 - 12, {
        bg: '#1B222C',
        fg: '#FDE68A',
        border: '#D97706',
      });
      drawRoundedBadge(ctx, 'R1', r1[0], r1[1], { bg: '#D97706', fg: '#111827', border: '#ffffff' });
      drawRoundedBadge(ctx, 'R2', r2[0], r2[1], { bg: '#D97706', fg: '#111827', border: '#ffffff' });
    }
  }

  // 8. Isoseismal MMI Shaking Radii around Selected Earthquake
  if (showIsoseismal && selectedEq) {
    const levels = [
      { mmi: 4, label: 'MMI IV', color: '#eab308' },
      { mmi: 5, label: 'MMI V', color: '#f97316' },
      { mmi: 6, label: 'MMI VI', color: '#ef4444' },
    ];
    const pCenter = proj([selectedEq.lon, selectedEq.lat]);
    if (pCenter) {
      for (const lvl of levels) {
        const logR = (1.68 * selectedEq.mag + 2.8 - lvl.mmi) / 3.35;
        const rHypoKm = Math.pow(10, logR);
        if (rHypoKm <= selectedEq.depth) continue;
        const rEpiKm = Math.sqrt(rHypoKm * rHypoKm - selectedEq.depth * selectedEq.depth);
        if (rEpiKm < 3 || rEpiKm > 1200) continue;
        const edgeLat = selectedEq.lat + rEpiKm / 111.195;
        const pNorth = proj([selectedEq.lon, edgeLat]);
        if (!pNorth) continue;
        const rPx = Math.abs(pCenter[1] - pNorth[1]);
        if (rPx < 4) continue;

        ctx.beginPath();
        ctx.arc(pCenter[0], pCenter[1], rPx, 0, Math.PI * 2);
        ctx.fillStyle = `${lvl.color}14`;
        ctx.fill();
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        drawRoundedBadge(ctx, `${lvl.label} · ${Math.round(rEpiKm)} km`, pNorth[0], pNorth[1], {
          border: lvl.color,
          font: '600 9.5px "JetBrains Mono", monospace',
          height: 16,
        });
      }
    }
  }

  // 9. Seismicity Epicenters (if enabled, plus highlight selectedEq)
  const sortedExportEqs = config.showSeismicity
    ? earthquakes
        .filter((eq) => eq.mag >= config.minMag && eq.depth <= config.maxDepth)
        .sort((a, b) => a.mag - b.mag)
    : selectedEq
      ? [selectedEq]
      : [];

  for (const eq of sortedExportEqs) {
    const pt = proj([eq.lon, eq.lat]);
    if (!pt) continue;
    const isSel = selectedEq?.id === eq.id;
    const r = Math.max(3.2, 2.8 * Math.pow(1.4, Math.max(0, eq.mag - 2.8)) * config.eqScale);
    ctx.beginPath();
    ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
    ctx.fillStyle = getDepthColor(eq.depth);
    ctx.globalAlpha = isSel ? 1 : 0.88;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = isSel ? '#ffffff' : '#0f172a';
    ctx.lineWidth = isSel ? 2.2 : 0.9;
    ctx.stroke();
  }

  // 10. Field Survey Waypoints (with category shape + name badge)
  if (config.showWaypoints) {
    for (const wp of waypoints) {
      const pt = proj([wp.lon, wp.lat]);
      if (!pt) continue;
      const col = getWaypointColor(wp.category);
      ctx.save();
      ctx.translate(pt[0], pt[1]);
      ctx.beginPath();
      if (wp.category === 'station') {
        ctx.moveTo(0, -8);
        ctx.lineTo(7.5, 6);
        ctx.lineTo(-7.5, 6);
      } else {
        ctx.moveTo(0, -7.5);
        ctx.lineTo(7.5, 0);
        ctx.lineTo(0, 7.5);
        ctx.lineTo(-7.5, 0);
      }
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      if (wp.name) {
        drawRoundedBadge(ctx, wp.name, pt[0], pt[1] + 16, {
          font: '600 10px "JetBrains Mono", monospace',
          height: 16,
        });
      }
    }
  }

  // 11. Focal Mechanisms (with label tags)
  if (config.showFocalMechanisms) {
    for (const meca of mechanisms) {
      const pt = proj([meca.lon, meca.lat]);
      if (!pt) continue;
      const isSel = meca.id === selectedMecaId;
      const radius = Math.max(13, (11 + Math.max(0, meca.mag - 5) * 3.4) * meca.size);
      drawBeachballOnCanvas(
        ctx,
        pt[0],
        pt[1],
        radius,
        meca.strike,
        meca.dip,
        meca.rake,
        meca.color,
        '#f8fafc',
        isSel ? '#2563EB' : '#0f172a',
        false
      );
      if (meca.label) {
        drawRoundedBadge(ctx, `${meca.label} (Mw ${meca.mag.toFixed(1)})`, pt[0], pt[1] + radius + 11, {
          font: '600 10px "JetBrains Mono", monospace',
          height: 16,
          border: isSel ? '#2563EB' : undefined,
        });
      }
    }
  }

  // 12. In-Frame Compass Rose / Arah Mata Angin (top-right, always drawn)
  {
    const boxSize = 66;
    const cBoxX = frame.x + frame.w - boxSize - 12;
    const cBoxY = frame.y + 12;
    const cx = cBoxX + boxSize / 2;
    const cy = cBoxY + boxSize / 2 + 1;

    ctx.fillStyle = 'rgba(20,25,32,0.92)';
    ctx.fillRect(cBoxX, cBoxY, boxSize, boxSize);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cBoxX, cBoxY, boxSize, boxSize);

    // Subtle compass ring
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148,163,184,0.35)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // West–East crossbar
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy);
    ctx.lineTo(cx + 12, cy);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Split North Arrow (Utara)
    ctx.beginPath();
    ctx.moveTo(cx, cy - 16);
    ctx.lineTo(cx - 5, cy);
    ctx.lineTo(cx, cy - 2);
    ctx.closePath();
    ctx.fillStyle = '#EF4444';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, cy - 16);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy - 2);
    ctx.closePath();
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();

    // South Needle (Selatan)
    ctx.beginPath();
    ctx.moveTo(cx, cy + 14);
    ctx.lineTo(cx - 4, cy);
    ctx.lineTo(cx + 4, cy);
    ctx.closePath();
    ctx.fillStyle = '#64748B';
    ctx.fill();

    // Cardinal labels (U, S, B, T)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#FCA5A5';
    ctx.fillText('U', cx, cBoxY + 9);
    ctx.font = '600 8px "JetBrains Mono", monospace';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText('S', cx, cBoxY + boxSize - 8);
    ctx.fillText('B', cBoxX + 9, cy);
    ctx.fillText('T', cBoxX + boxSize - 9, cy);
  }

  // 13. In-Frame Graphic Scale Bar (bottom-right, always drawn)
  {
    const sampleDeg = Math.min(1, Math.max(0.02, lonSpan * 0.16));
    const pMid = proj([cLon - sampleDeg / 2, cLat]);
    const pPlus = proj([cLon + sampleDeg / 2, cLat]);
    const kmPerDegLon = 111.32 * Math.cos(cLat * DEG2RAD);
    if (pMid && pPlus && kmPerDegLon > 10) {
      const pxPerKm = Math.abs(pPlus[0] - pMid[0]) / (sampleDeg * kmPerDegLon);
      const targetKm =
        [1000, 500, 250, 200, 100, 50, 25, 20, 10, 5, 2, 1].find(
          (d) => d * pxPerKm <= frame.w * 0.24 && d * pxPerKm >= 60
        ) ||
        [1000, 500, 250, 200, 100, 50, 25, 10].find((d) => d * pxPerKm <= frame.w * 0.25) ||
        50;
      const barW = Math.min(frame.w * 0.28, Math.max(76, targetKm * pxPerKm));
      const boxW = barW + 24;
      const boxH = 42;
      const boxX = frame.x + frame.w - boxW - 12;
      const boxY = frame.y + frame.h - boxH - 12;
      const bx = boxX + 12;
      const by = boxY + 20;

      ctx.fillStyle = 'rgba(20,25,32,0.92)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('SKALA PETA', bx, boxY + 5);

      const segW = barW / 4;
      for (let s = 0; s < 4; s++) {
        ctx.fillStyle = s % 2 === 0 ? '#F8FAFC' : '#334155';
        ctx.fillRect(bx + s * segW, by, segW, 5);
      }
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(bx, by, barW, 5);

      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText('0', bx, by + 8);
      ctx.textAlign = 'center';
      ctx.fillText(String(targetKm / 2), bx + barW / 2, by + 8);
      ctx.textAlign = 'right';
      ctx.fillText(`${targetKm} km`, bx + barW, by + 8);
    }
  }

  // 14. In-Frame Legend: Tectonic + Depth + Magnitude + Field/Meca (bottom-left)
  const showMagLegend =
    (hasUserFetchedBmkg || config.showSeismicity) &&
    (earthquakes.length > 0 || hasUserFetchedBmkg || config.showSeismicity);
  const showWpLegend = config.showWaypoints && waypoints.length > 0;
  const showMecaLegend = config.showFocalMechanisms && mechanisms.length > 0;
  const showLeftLegend =
    config.showPlateBoundaries || config.showSeismicity || hasUserFetchedBmkg || showWpLegend || showMecaLegend;

  if (showLeftLegend) {
    type LegEntry = {
      label: string;
      color: string;
      kind: 'line' | 'dot' | 'triangle' | 'diamond' | 'meca' | 'header';
    };
    const leftEntries: LegEntry[] = [];
    if (config.showPlateBoundaries) {
      leftEntries.push({ label: 'TEKTONIK', color: '#94A3B8', kind: 'header' });
      leftEntries.push({ label: 'Subduksi', color: '#DC2626', kind: 'line' });
      leftEntries.push({ label: 'Sesar Naik', color: '#EA580C', kind: 'line' });
      leftEntries.push({ label: 'Sesar Aktif', color: '#2563EB', kind: 'line' });
    }
    if (config.showSeismicity || hasUserFetchedBmkg) {
      leftEntries.push({ label: 'KEDALAMAN', color: '#94A3B8', kind: 'header' });
      DEPTH_BINS.forEach((b) =>
        leftEntries.push({ label: b.label, color: b.color, kind: 'dot' })
      );
    }
    if (showWpLegend) {
      leftEntries.push({ label: 'SURVEI', color: '#94A3B8', kind: 'header' });
      leftEntries.push({ label: 'Stasiun', color: '#059669', kind: 'triangle' });
      leftEntries.push({ label: 'Titik GPS', color: '#D97706', kind: 'diamond' });
    }
    if (showMecaLegend) {
      leftEntries.push({ label: 'FOCAL MECA', color: '#DC2626', kind: 'meca' });
    }

    const magLevels = [3.0, 5.0, 6.5, 8.0];
    const col1W = leftEntries.length > 0 ? 124 : 0;
    const col2W = showMagLegend ? 106 : 0;
    const legW = Math.max(118, col1W + col2W + (col1W > 0 && col2W > 0 ? 10 : 0));

    const leftH =
      18 +
      leftEntries.reduce((acc, e) => acc + (e.kind === 'header' ? 13 : 14), 0);
    const rightH = showMagLegend ? 18 + 14 + magLevels.length * 22 : 0;
    const legH = Math.max(leftH, rightH);

    const lx = frame.x + 12;
    const ly = frame.y + frame.h - legH - 12;

    ctx.fillStyle = 'rgba(20,25,32,0.92)';
    ctx.fillRect(lx, ly, legW, legH);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, ly, legW, legH);

    // Column 1: Tectonic, Depth, Waypoints, Focal Meca
    let cyItem = ly + 11;
    leftEntries.forEach((it) => {
      if (it.kind === 'header') {
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.label, lx + 9, cyItem);
        cyItem += 13;
        return;
      }

      if (it.kind === 'line') {
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx + 9, cyItem);
        ctx.lineTo(lx + 21, cyItem);
        ctx.stroke();
      } else if (it.kind === 'dot') {
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.arc(lx + 15, cyItem, 3.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.kind === 'triangle') {
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.moveTo(lx + 15, cyItem - 4.2);
        ctx.lineTo(lx + 19.2, cyItem + 3.5);
        ctx.lineTo(lx + 10.8, cyItem + 3.5);
        ctx.closePath();
        ctx.fill();
      } else if (it.kind === 'diamond') {
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.moveTo(lx + 15, cyItem - 4.2);
        ctx.lineTo(lx + 19.2, cyItem);
        ctx.lineTo(lx + 15, cyItem + 4.2);
        ctx.lineTo(lx + 10.8, cyItem);
        ctx.closePath();
        ctx.fill();
      } else if (it.kind === 'meca') {
        drawBeachballOnCanvas(ctx, lx + 15, cyItem, 5, 315, 45, 90, '#DC2626', '#F8FAFC', '#E2E8F0', false);
      }

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, lx + 26, cyItem);
      cyItem += 14;
    });

    // Divider & Column 2: Magnitude Scale (proportional circles)
    if (showMagLegend) {
      const col2X = lx + (col1W > 0 ? col1W + 6 : 9);
      if (col1W > 0) {
        ctx.strokeStyle = 'rgba(148,163,184,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(col2X - 4, ly + 7);
        ctx.lineTo(col2X - 4, ly + legH - 7);
        ctx.stroke();
      }

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('MAGNITUDO', col2X + 4, ly + 11);

      let my = ly + 28;
      for (const m of magLevels) {
        const rawR = Math.max(3.2, 2.8 * Math.pow(1.4, Math.max(0, m - 2.8)) * config.eqScale);
        const r = Math.min(13.5, rawR);
        ctx.beginPath();
        ctx.arc(col2X + 18, my, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(248,250,252,0.18)';
        ctx.fill();
        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.fillStyle = '#E2E8F0';
        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`M ${m.toFixed(1)}`, col2X + 36, my);
        my += 23;
      }
    }
  }

  ctx.restore(); // End clip inside frame

  // 15. Outer Frame, Zebra Border & Coordinate Tick Labels
  if (config.frameStyle !== 'none') {
    const bw = config.frameStyle === 'fancy' ? 6 : 2;
    ctx.strokeStyle = paperInk;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(frame.x, frame.y, frame.w, frame.h);

    if (config.frameStyle === 'fancy') {
      ctx.strokeRect(frame.x - bw, frame.y - bw, frame.w + bw * 2, frame.h + bw * 2);
      const xSegs = 8;
      const ySegs = 6;
      for (let i = 0; i < xSegs; i++) {
        ctx.fillStyle = i % 2 === 0 ? paperInk : paperBg;
        ctx.fillRect(frame.x + (i * frame.w) / xSegs, frame.y - bw, frame.w / xSegs, bw);
        ctx.fillRect(frame.x + (i * frame.w) / xSegs, frame.y + frame.h, frame.w / xSegs, bw);
      }
      for (let i = 0; i < ySegs; i++) {
        ctx.fillStyle = i % 2 === 0 ? paperInk : paperBg;
        ctx.fillRect(frame.x - bw, frame.y + (i * frame.h) / ySegs, bw, frame.h / ySegs);
        ctx.fillRect(frame.x + frame.w, frame.y + (i * frame.h) / ySegs, bw, frame.h / ySegs);
      }
    }

    ctx.font = '500 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = paperMuted;

    // Longitude ticks along bottom
    const startLonTick = Math.ceil(west / gridStepDeg) * gridStepDeg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let lastLonPx = -Infinity;
    for (let lon = startLonTick; lon <= east + 1e-6; lon += gridStepDeg) {
      const p = proj([lon, south]);
      if (!p || p[0] < frame.x + 20 || p[0] > frame.x + frame.w - 20) continue;
      if (p[0] - lastLonPx < 56) continue;
      lastLonPx = p[0];
      ctx.fillText(formatCoord(lon, 'lon'), p[0], frame.y + frame.h + bw + 6);
    }

    // Latitude ticks along left
    const startLatTick = Math.ceil(south / gridStepDeg) * gridStepDeg;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    let lastLatPx = Infinity;
    for (let lat = startLatTick; lat <= north + 1e-6; lat += gridStepDeg) {
      const p = proj([west, lat]);
      if (!p || p[1] < frame.y + 14 || p[1] > frame.y + frame.h - 14) continue;
      if (lastLatPx - p[1] < 40) continue;
      lastLatPx = p[1];
      ctx.fillText(formatCoord(lat, 'lat'), frame.x - bw - 6, p[1]);
    }
  }

  // 16. Optional DEM Elevation Colorbar
  if (config.showColorbar && showDem) {
    const barW = Math.min(360, frame.w * 0.55);
    const barH = 12;
    const bx = frame.x + (frame.w - barW) / 2;
    const by = frame.y + frame.h + 36;
    const steps = 60;
    for (let i = 0; i < steps; i++) {
      const zVal = -6000 + (i / (steps - 1)) * 10000;
      const [r, g, b] = sampleCptRgb(config.cpt, zVal);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(bx + (i * barW) / steps, by, barW / steps + 1, barH);
    }
    ctx.strokeStyle = paperInk;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, barW, barH);
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = paperMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('-6000 m', bx, by + barH + 4);
    ctx.fillText('0 m', bx + barW * 0.6, by + barH + 4);
    ctx.fillText('+4000 m', bx + barW, by + barH + 4);
  }

  // 17. Footer Source Attribution
  ctx.font = '500 9px "JetBrains Mono", monospace';
  ctx.fillStyle = paperMuted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('TerraGMS · BMKG InaTEWS · PuSGeN 2020', frame.x + frame.w, h - 10);

  ctx.restore();
  return { w, h };
}

export const MapViewport = forwardRef<MapViewportHandle, MapViewportProps>(
  (
    {
      config,
      earthquakes,
      mechanisms,
      crossSection,
      waypoints,
      ruler,
      interactionMode,
      selectedEqId,
      selectedEq,
      showIsoseismal = false,
      hasUserFetchedBmkg = false,
      selectedMecaId,
      onRegionChange,
      onResetRegion,
      onUpdateConfig,
      onSelectEarthquake,
      onToggleIsoseismal,
      onSelectMechanism,
      onMapPickCoord,
      onExportStatus,
    },
    ref
  ) => {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const canvasRendererRef = useRef<L.Canvas | null>(null);

    const basemapLayerRef = useRef<L.TileLayer | null>(null);
    const terrainLayerRef = useRef<GmtTerrainGridLayer | null>(null);
    const gridGroupRef = useRef<L.LayerGroup | null>(null);
    const coastGroupRef = useRef<L.LayerGroup | null>(null);
    const bordersGroupRef = useRef<L.LayerGroup | null>(null);
    const platesGroupRef = useRef<L.LayerGroup | null>(null);
    const crossSectionGroupRef = useRef<L.LayerGroup | null>(null);
    const rulerGroupRef = useRef<L.LayerGroup | null>(null);
    const seismicityGroupRef = useRef<L.LayerGroup | null>(null);
    const waypointsGroupRef = useRef<L.LayerGroup | null>(null);
    const mecaGroupRef = useRef<L.LayerGroup | null>(null);
    const isoseismalGroupRef = useRef<L.LayerGroup | null>(null);
    const userGpsGroupRef = useRef<L.LayerGroup | null>(null);
    const eqMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());
    const eqByIdRef = useRef<Map<string, EarthquakeEvent>>(new Map());
    const eqPopupRef = useRef<L.Popup | null>(null);
    const lastOpenedEqIdRef = useRef<string | null>(null);
    const prevSelectedEqIdRef = useRef<string | null>(null);
    const [locatingGps, setLocatingGps] = useState(false);

    const isProgrammaticMoveRef = useRef(false);
    const lastBoundsKeyRef = useRef('');
    const gridRedrawRef = useRef<() => void>(() => {});

    // Keep latest callbacks/mode in refs for Leaflet event listeners
    const interactionModeRef = useRef(interactionMode);
    interactionModeRef.current = interactionMode;
    const onRegionChangeRef = useRef(onRegionChange);
    onRegionChangeRef.current = onRegionChange;
    const onMapPickCoordRef = useRef(onMapPickCoord);
    onMapPickCoordRef.current = onMapPickCoord;
    const onSelectEqRef = useRef(onSelectEarthquake);
    onSelectEqRef.current = onSelectEarthquake;
    const onToggleIsoseismalRef = useRef(onToggleIsoseismal);
    onToggleIsoseismalRef.current = onToggleIsoseismal;
    const showIsoseismalRef = useRef(showIsoseismal);
    showIsoseismalRef.current = showIsoseismal;
    const onSelectMecaRef = useRef(onSelectMechanism);
    onSelectMecaRef.current = onSelectMechanism;

    const terrainOptsRef = useRef<TerrariumRenderOpts>({
      cpt: config.cpt,
      hillshade: config.hillshade,
      sunAzimuth: config.sunAzimuth,
      sunAltitude: config.sunAltitude,
      exaggeration: config.exaggeration,
      showContours: config.showContours,
    });
    terrainOptsRef.current = {
      cpt: config.cpt,
      hillshade: config.hillshade,
      sunAzimuth: config.sunAzimuth,
      sunAltitude: config.sunAltitude,
      exaggeration: config.exaggeration,
      showContours: config.showContours,
    };

    const [cursorCoord, setCursorCoord] = useState<{
      lon: number;
      lat: number;
      elev: number | null;
    } | null>(null);
    const [currentZoom, setCurrentZoom] = useState(5);
    const [showBasemapMenu, setShowBasemapMenu] = useState(false);
    const [legendCollapsed, setLegendCollapsed] = useState(false);

    const visibleEarthquakes = useMemo(() => {
      return earthquakes
        .filter((e) => e.mag >= config.minMag && e.depth <= config.maxDepth)
        .sort((a, b) => a.mag - b.mag);
    }, [earthquakes, config.minMag, config.maxDepth]);

    // Initialize full-box Leaflet Map once
    useEffect(() => {
      const container = mapContainerRef.current;
      if (!container) return;

      const map = L.map(container, {
        zoomControl: false,
        attributionControl: true,
        preferCanvas: true,
        center: [-2.5, 117.5],
        zoom: 5,
        minZoom: 3,
        maxZoom: 18,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 90,
        inertia: true,
        inertiaDeceleration: 2800,
        maxBounds: [
          [-26, 70],
          [22, 162],
        ],
        maxBoundsViscosity: 0.65,
      });

      const canvasRenderer = L.canvas({ padding: 0.5, tolerance: 14 });
      canvasRendererRef.current = canvasRenderer;

      gridGroupRef.current = L.layerGroup().addTo(map);
      coastGroupRef.current = L.layerGroup().addTo(map);
      bordersGroupRef.current = L.layerGroup().addTo(map);
      platesGroupRef.current = L.layerGroup().addTo(map);
      crossSectionGroupRef.current = L.layerGroup().addTo(map);
      rulerGroupRef.current = L.layerGroup().addTo(map);
      seismicityGroupRef.current = L.layerGroup().addTo(map);
      waypointsGroupRef.current = L.layerGroup().addTo(map);
      mecaGroupRef.current = L.layerGroup().addTo(map);
      isoseismalGroupRef.current = L.layerGroup().addTo(map);
      userGpsGroupRef.current = L.layerGroup().addTo(map);

      mapRef.current = map;

      // Fit initial bounds edge-to-edge
      const { west, east, south, north } = config.region;
      lastBoundsKeyRef.current = `${west.toFixed(2)},${east.toFixed(2)},${south.toFixed(2)},${north.toFixed(2)}`;
      isProgrammaticMoveRef.current = true;
      map.fitBounds(
        [
          [south, west],
          [north, east],
        ],
        { animate: false }
      );
      setCurrentZoom(Math.round(map.getZoom() * 10) / 10);
      requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
      });
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 60);

      let cursorRafId: number | null = null;
      let latestCursor: { lon: number; lat: number } | null = null;

      map.on('mousemove', (e: L.LeafletMouseEvent) => {
        latestCursor = { lon: e.latlng.lng, lat: e.latlng.lat };
        if (cursorRafId !== null) return;
        cursorRafId = requestAnimationFrame(() => {
          cursorRafId = null;
          if (!latestCursor) return;
          const z = Math.min(8, Math.max(3, Math.round(map.getZoom())));
          const elev = sampleElevationMeters(latestCursor.lon, latestCursor.lat, z);
          setCursorCoord({ lon: latestCursor.lon, lat: latestCursor.lat, elev });
        });
      });

      map.on('click', (e: L.LeafletMouseEvent) => {
        const lon = Number(e.latlng.lng.toFixed(3));
        const lat = Number(e.latlng.lat.toFixed(3));
        if (interactionModeRef.current !== 'inspect') {
          onMapPickCoordRef.current(lon, lat);
        } else {
          onSelectEqRef.current(null);
          onSelectMecaRef.current(null);
          setShowBasemapMenu(false);
        }
      });

      map.on('moveend zoomend', () => {
        setCurrentZoom(Math.round(map.getZoom() * 10) / 10);
        gridRedrawRef.current();
        if (isProgrammaticMoveRef.current) return;
        const b = map.getBounds();
        const w = Number(Math.max(72, b.getWest()).toFixed(2));
        const eLon = Number(Math.min(160, b.getEast()).toFixed(2));
        const s = Number(Math.max(-26, b.getSouth()).toFixed(2));
        const n = Number(Math.min(22, b.getNorth()).toFixed(2));
        const key = `${w.toFixed(2)},${eLon.toFixed(2)},${s.toFixed(2)},${n.toFixed(2)}`;
        lastBoundsKeyRef.current = key;
        onRegionChangeRef.current(w, eLon, s, n);
      });

      const ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(container);

      return () => {
        if (cursorRafId !== null) cancelAnimationFrame(cursorRafId);
        ro.disconnect();
        map.remove();
        mapRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync programmatic region changes (Preset selection / Reset / Numeric bounds edit)
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const { west, east, south, north } = config.region;
      const key = `${west.toFixed(2)},${east.toFixed(2)},${south.toFixed(2)},${north.toFixed(2)}`;
      if (key === lastBoundsKeyRef.current) return;
      lastBoundsKeyRef.current = key;
      isProgrammaticMoveRef.current = true;
      map.fitBounds(
        [
          [south, west],
          [north, east],
        ],
        { animate: true, duration: 0.45 }
      );
      const timer = setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 520);
      return () => clearTimeout(timer);
    }, [config.region]);

    // Sync Basemap TileLayer
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      if (basemapLayerRef.current) {
        map.removeLayer(basemapLayerRef.current);
        basemapLayerRef.current = null;
      }
      const spec = BASEMAP_SPECS[config.basemap];
      if (spec.url) {
        basemapLayerRef.current = L.tileLayer(spec.url, {
          subdomains: spec.subdomains || 'abc',
          attribution: spec.attribution,
          maxZoom: spec.maxZoom,
        }).addTo(map);
        basemapLayerRef.current.bringToBack();
      }
    }, [config.basemap]);

    // Sync GMT Terrarium DEM Overlay GridLayer
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const shouldShowDem = config.showTopography || config.basemap === 'gmt-terrain';
      if (!shouldShowDem) {
        if (terrainLayerRef.current) {
          map.removeLayer(terrainLayerRef.current);
          terrainLayerRef.current = null;
        }
        return;
      }

      const opacity = config.basemap === 'gmt-terrain' ? 1.0 : 0.72;
      if (!terrainLayerRef.current) {
        terrainLayerRef.current = new GmtTerrainGridLayer(
          { tileSize: 256, maxZoom: 12, opacity, zIndex: 2 },
          () => terrainOptsRef.current
        ).addTo(map);
      } else {
        terrainLayerRef.current.setOpacity(opacity);
        terrainLayerRef.current.redraw();
      }
    }, [
      config.basemap,
      config.showTopography,
      config.cpt,
      config.hillshade,
      config.sunAzimuth,
      config.sunAltitude,
      config.exaggeration,
      config.showContours,
    ]);

    // Graticule Grid Layer
    const drawGrid = useCallback(() => {
      const map = mapRef.current;
      const grp = gridGroupRef.current;
      if (!map || !grp) return;
      grp.clearLayers();
      if (!config.showGrid) return;

      const b = map.getBounds();
      const span = Math.max(b.getEast() - b.getWest(), b.getNorth() - b.getSouth());
      const step = span > 35 ? 10 : span > 15 ? 5 : span > 6 ? 2 : span > 2.5 ? 1 : 0.5;
      const lineStyle: L.PolylineOptions = {
        color: config.paperDark ? '#94a3b8' : '#334155',
        weight: 0.7,
        opacity: 0.28,
        dashArray: '4 4',
        interactive: false,
      };

      const startLon = Math.floor(b.getWest() / step) * step;
      for (let lon = startLon; lon <= b.getEast() + step; lon += step) {
        L.polyline(
          [
            [b.getSouth() - 2, lon],
            [b.getNorth() + 2, lon],
          ],
          lineStyle
        ).addTo(grp);
      }

      const startLat = Math.floor(b.getSouth() / step) * step;
      for (let lat = startLat; lat <= b.getNorth() + step; lat += step) {
        L.polyline(
          [
            [lat, b.getWest() - 2],
            [lat, b.getEast() + 2],
          ],
          lineStyle
        ).addTo(grp);
      }
    }, [config.showGrid, config.paperDark]);

    gridRedrawRef.current = drawGrid;
    useEffect(() => {
      drawGrid();
    }, [drawGrid]);

    // 10m Coastlines Layer
    useEffect(() => {
      const grp = coastGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!config.showCoastlines) return;

      L.geoJSON(indonesiaGeo.countries as unknown as GeoJSON.GeoJsonObject, {
        interactive: false,
        style: {
          color: config.paperDark ? '#38bdf8' : '#0f172a',
          weight: 1.1,
          opacity: 0.75,
          fill: false,
        },
      }).addTo(grp);
    }, [config.showCoastlines, config.paperDark]);

    // Borders Layer
    useEffect(() => {
      const grp = bordersGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!config.showBorders) return;

      L.geoJSON(indonesiaGeo.borders as unknown as GeoJSON.GeoJsonObject, {
        interactive: false,
        style: {
          color: config.paperDark ? '#cbd5e1' : '#475569',
          weight: 0.9,
          opacity: 0.55,
          dashArray: '5 4',
        },
      }).addTo(grp);
    }, [config.showBorders, config.paperDark]);

    // PuSGeN Active Faults & Subduction Trenches
    useEffect(() => {
      const grp = platesGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!config.showPlateBoundaries) return;

      const typeLabelMap: Record<string, string> = {
        subduction: 'Zona Subduksi',
        thrust: 'Sesar Naik / Back-Arc Thrust',
        ridge: 'Spreading Ridge',
        transform: 'Sesar Aktif (Strike-Slip / Normal)',
      };

      const renderer = canvasRendererRef.current || undefined;

      for (const seg of PLATE_BOUNDARIES) {
        const latlngs = seg.coords.map(([lon, lat]) => [lat, lon] as [number, number]);
        const color =
          seg.type === 'subduction'
            ? '#DC2626'
            : seg.type === 'thrust'
              ? '#EA580C'
              : seg.type === 'ridge'
                ? '#CA8A04'
                : '#2563EB';

        const poly = L.polyline(latlngs, {
          renderer,
          color,
          weight: seg.type === 'subduction' ? 2.6 : seg.type === 'thrust' ? 2.0 : 1.8,
          opacity: 0.92,
          dashArray:
            seg.type === 'subduction'
              ? undefined
              : seg.type === 'thrust'
                ? '6 3'
                : seg.type === 'ridge'
                  ? '5 4'
                  : undefined,
        });
        poly.bindTooltip(
          `<div style="font-size:11px;line-height:1.3"><strong>${seg.name}</strong><br/><span style="opacity:0.8">${typeLabelMap[seg.type] || 'Sesar Aktif'}</span></div>`,
          { sticky: true }
        );
        poly.addTo(grp);

        if (seg.type === 'subduction') {
          const step = Math.max(8, Math.ceil(seg.coords.length / 8));
          for (let i = 0; i < seg.coords.length - 1; i += step) {
            const [lon1, lat1] = seg.coords[i];
            const [lon2, lat2] = seg.coords[i + 1];
            const mLat = (lat1 + lat2) / 2;
            const mLon = (lon1 + lon2) / 2;
            const angle = bearingDeg(lon1, lat1, lon2, lat2);
            const icon = L.divIcon({
              className: 'terragmt-div-icon',
              iconSize: [12, 12],
              iconAnchor: [6, 6],
              html: `<svg width="12" height="12" viewBox="0 0 12 12" style="transform:rotate(${angle}deg)"><polygon points="6,1 11,9 6,7" fill="#DC2626"/></svg>`,
            });
            L.marker([mLat, mLon], { icon, interactive: false }).addTo(grp);
          }
        }
      }
    }, [config.showPlateBoundaries]);

    // Cross-Section Transect A -> A'
    useEffect(() => {
      const grp = crossSectionGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!crossSection.enabled) return;

      const dLat = crossSection.lat2 - crossSection.lat1;
      const dLon = crossSection.lon2 - crossSection.lon1;
      const totalKm = Math.max(
        1,
        haversineKm(crossSection.lon1, crossSection.lat1, crossSection.lon2, crossSection.lat2)
      );
      const halfKm = crossSection.widthKm / 2;
      const degPerKm = Math.hypot(dLon, dLat) / totalKm;
      const nx = -dLat * (halfKm * degPerKm / Math.max(1e-5, Math.hypot(dLon, dLat)));
      const ny = dLon * (halfKm * degPerKm / Math.max(1e-5, Math.hypot(dLon, dLat)));

      L.polygon(
        [
          [crossSection.lat1 + ny, crossSection.lon1 + nx],
          [crossSection.lat2 + ny, crossSection.lon2 + nx],
          [crossSection.lat2 - ny, crossSection.lon2 - nx],
          [crossSection.lat1 - ny, crossSection.lon1 - nx],
        ],
        {
          color: '#2563EB',
          weight: 1,
          dashArray: '4 4',
          fillColor: '#2563EB',
          fillOpacity: 0.14,
          interactive: false,
        }
      ).addTo(grp);

      L.polyline(
        [
          [crossSection.lat1, crossSection.lon1],
          [crossSection.lat2, crossSection.lon2],
        ],
        { color: '#2563EB', weight: 2.6, interactive: false }
      ).addTo(grp);

      [
        { lat: crossSection.lat1, lon: crossSection.lon1, lbl: 'A' },
        { lat: crossSection.lat2, lon: crossSection.lon2, lbl: "A'" },
      ].forEach((pt) => {
        L.marker([pt.lat, pt.lon], {
          interactive: false,
          icon: L.divIcon({
            className: 'terragmt-div-icon',
            iconSize: [28, 28],
            iconAnchor: [14, 14],
            html: `<div style="display:flex;flex-direction:column;align-items:center;"><span style="font:700 10px 'JetBrains Mono',monospace;color:#fff;background:#1E40AF;padding:1px 5px;border-radius:3px;border:1px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.45);">${pt.lbl}</span></div>`,
          }),
        }).addTo(grp);
      });
    }, [crossSection]);

    // Field Survey Geodesic Ruler R1 -> R2
    useEffect(() => {
      const grp = rulerGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!ruler.enabled) return;

      L.polyline(
        [
          [ruler.lat1, ruler.lon1],
          [ruler.lat2, ruler.lon2],
        ],
        { color: '#D97706', weight: 2.4, dashArray: '6 4', interactive: false }
      ).addTo(grp);

      const distKm = haversineKm(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2);
      const az = Math.round(bearingDeg(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2));

      L.marker([(ruler.lat1 + ruler.lat2) / 2, (ruler.lon1 + ruler.lon2) / 2], {
        interactive: false,
        icon: L.divIcon({
          className: 'terragmt-div-icon',
          iconSize: [120, 22],
          iconAnchor: [60, 11],
          html: `<div style="text-align:center;"><span style="font:600 10px 'JetBrains Mono',monospace;color:#FDE68A;background:#1B222C;padding:2px 6px;border-radius:4px;border:1px solid #D97706;white-space:nowrap;">${distKm.toFixed(1)} km · ${az}°</span></div>`,
        }),
      }).addTo(grp);

      [
        { lat: ruler.lat1, lon: ruler.lon1, lbl: 'R1' },
        { lat: ruler.lat2, lon: ruler.lon2, lbl: 'R2' },
      ].forEach((pt) => {
        L.marker([pt.lat, pt.lon], {
          interactive: false,
          icon: L.divIcon({
            className: 'terragmt-div-icon',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html: `<div style="display:flex;justify-content:center;"><span style="font:700 9.5px 'JetBrains Mono',monospace;color:#111827;background:#D97706;padding:1px 4px;border-radius:3px;border:1px solid #fff;">${pt.lbl}</span></div>`,
          }),
        }).addTo(grp);
      });
    }, [ruler]);

    const attachMmiButtonHandler = useCallback((popup: L.Popup | null) => {
      const popupEl = popup?.getElement();
      const btn = popupEl?.querySelector('.terragms-mmi-btn') as HTMLButtonElement | null;
      if (btn) {
        btn.onclick = (event) => {
          event.preventDefault();
          event.stopPropagation();
          onToggleIsoseismalRef.current?.();
        };
      }
    }, []);

    const openEarthquakePopup = useCallback(
      (eq: EarthquakeEvent) => {
        const map = mapRef.current;
        if (!map) return;

        seismicityGroupRef.current?.eachLayer((layer) => {
          (layer as L.CircleMarker).closeTooltip?.();
        });

        const prevPopup = eqPopupRef.current;
        eqPopupRef.current = null;
        if (prevPopup && map.hasLayer(prevPopup)) {
          map.removeLayer(prevPopup);
        }

        const popup = L.popup({
          maxWidth: 275,
          minWidth: 215,
          autoPanPaddingTopLeft: L.point(16, 72),
          autoPanPaddingBottomRight: L.point(64, 52),
        });

        eqPopupRef.current = popup;
        lastOpenedEqIdRef.current = eq.id;

        popup.on('contentupdate', () => {
          attachMmiButtonHandler(popup);
        });

        popup.on('remove', () => {
          if (eqPopupRef.current === popup) {
            eqPopupRef.current = null;
            lastOpenedEqIdRef.current = null;
            if (!showIsoseismalRef.current) {
              onSelectEqRef.current(null);
            }
          }
        });

        popup
          .setLatLng([eq.lat, eq.lon])
          .setContent(buildEarthquakePopupHtml(eq, showIsoseismalRef.current))
          .openOn(map);

        attachMmiButtonHandler(popup);
      },
      [attachMmiButtonHandler]
    );

    // Seismicity Circles via fast Leaflet Canvas Renderer (fine-pointer hover tooltip + reliable single click popup)
    useEffect(() => {
      const grp = seismicityGroupRef.current;
      const renderer = canvasRendererRef.current;
      if (!grp || !renderer) return;
      grp.clearLayers();
      eqMarkersRef.current.clear();
      eqByIdRef.current.clear();
      if (!config.showSeismicity) return;

      const supportsHover =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches;

      for (const eq of visibleEarthquakes) {
        const radius = Math.max(
          3.2,
          2.6 * Math.pow(1.4, Math.max(0, eq.mag - 2.8)) * config.eqScale
        );
        const marker = L.circleMarker([eq.lat, eq.lon], {
          renderer,
          radius,
          bubblingMouseEvents: false,
          fillColor: getDepthColor(eq.depth),
          fillOpacity: 0.86,
          color: '#0f172a',
          weight: 0.9,
        });

        if (supportsHover) {
          marker.bindTooltip(
            `M ${eq.mag.toFixed(1)} · ${escapeHtml(eq.place)} (${eq.depth.toFixed(0)} km)`,
            { direction: 'top', offset: [0, -radius] }
          );
        }

        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          if (ev.originalEvent) {
            L.DomEvent.stop(ev.originalEvent);
          }
          if (interactionModeRef.current !== 'inspect') {
            onMapPickCoordRef.current(
              Number(eq.lon.toFixed(3)),
              Number(eq.lat.toFixed(3))
            );
            return;
          }
          openEarthquakePopup(eq);
          onSelectEqRef.current(eq);
          onSelectMecaRef.current(null);
        });

        eqMarkersRef.current.set(eq.id, marker);
        eqByIdRef.current.set(eq.id, eq);
        marker.addTo(grp);
      }
    }, [config.showSeismicity, config.eqScale, visibleEarthquakes, openEarthquakePopup]);

    // Highlight selected earthquake, open popup seamlessly on external selection, and keep MMI button state synced
    useEffect(() => {
      const prevSelectedId = prevSelectedEqIdRef.current;
      prevSelectedEqIdRef.current = selectedEqId;

      eqMarkersRef.current.forEach((marker, id) => {
        const isSel = id === selectedEqId;
        marker.setStyle({
          color: isSel ? '#ffffff' : '#0f172a',
          weight: isSel ? 2.8 : 0.9,
          fillOpacity: isSel ? 1 : 0.86,
        });
        if (isSel) {
          marker.bringToFront();
        }
      });

      if (selectedEqId) {
        const eq = eqByIdRef.current.get(selectedEqId);
        const activePopup = eqPopupRef.current;
        if (eq) {
          if (activePopup && activePopup.isOpen() && lastOpenedEqIdRef.current === selectedEqId) {
            activePopup.setContent(buildEarthquakePopupHtml(eq, showIsoseismal));
            attachMmiButtonHandler(activePopup);
          } else if (selectedEqId !== prevSelectedId && lastOpenedEqIdRef.current !== selectedEqId) {
            openEarthquakePopup(eq);
          }
        }
      } else {
        const activePopup = eqPopupRef.current;
        eqPopupRef.current = null;
        lastOpenedEqIdRef.current = null;
        if (activePopup && mapRef.current?.hasLayer(activePopup)) {
          mapRef.current.removeLayer(activePopup);
        }
      }
    }, [
      selectedEqId,
      showIsoseismal,
      config.showSeismicity,
      visibleEarthquakes,
      openEarthquakePopup,
      attachMmiButtonHandler,
    ]);

    // Field Survey Waypoints
    useEffect(() => {
      const grp = waypointsGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!config.showWaypoints) return;

      for (const wp of waypoints) {
        const col = getWaypointColor(wp.category);
        const shapeSvg =
          wp.category === 'station'
            ? `<polygon points="8,1 15,14 1,14" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`
            : `<polygon points="8,1 15,8 8,15 1,8" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`;

        const marker = L.marker([wp.lat, wp.lon], {
          icon: L.divIcon({
            className: 'terragmt-div-icon',
            iconSize: [90, 32],
            iconAnchor: [45, 8],
            html: `<div style="display:flex;flex-direction:column;align-items:center;"><svg width="16" height="16" viewBox="0 0 16 16">${shapeSvg}</svg><span style="margin-top:1px;font:600 9.5px 'JetBrains Mono',monospace;color:#f8fafc;background:#1B222C;padding:0 4px;border-radius:3px;border:1px solid #2B3544;white-space:nowrap;">${wp.name}</span></div>`,
          }),
        });
        const elevLine =
          wp.elevationM !== undefined ? ` · Elevasi ${wp.elevationM} m dpl` : '';
        const noteLine = wp.note ? `<br/><span style="opacity:0.85">${wp.note}</span>` : '';
        marker.bindTooltip(
          `<div style="font-size:11px;line-height:1.35"><strong>${wp.name}</strong><br/><span>${getWaypointCategoryLabel(wp.category)}${elevLine}</span><br/><span style="font-family:monospace">${wp.lat.toFixed(4)}°, ${wp.lon.toFixed(4)}°</span>${noteLine}</div>`,
          { direction: 'top', offset: [0, -8] }
        );
        marker.addTo(grp);
      }
    }, [config.showWaypoints, waypoints]);

    // Isoseismal / Empirical MMI Shaking Radii around Selected Earthquake
    useEffect(() => {
      const grp = isoseismalGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!showIsoseismal || !selectedEq) return;

      const levels = [
        { mmi: 4, label: 'MMI IV (Dirasakan)', color: '#eab308' },
        { mmi: 5, label: 'MMI V (Kuat)', color: '#f97316' },
        { mmi: 6, label: 'MMI VI (Kerusakan Ringan)', color: '#ef4444' },
      ];

      for (const lvl of levels) {
        const logR = (1.68 * selectedEq.mag + 2.8 - lvl.mmi) / 3.35;
        const rHypoKm = Math.pow(10, logR);
        if (rHypoKm <= selectedEq.depth) continue;
        const rEpiKm = Math.sqrt(rHypoKm * rHypoKm - selectedEq.depth * selectedEq.depth);
        if (rEpiKm < 3 || rEpiKm > 1200) continue;

        L.circle([selectedEq.lat, selectedEq.lon], {
          radius: rEpiKm * 1000,
          color: lvl.color,
          weight: 1.5,
          dashArray: '5 4',
          fillColor: lvl.color,
          fillOpacity: 0.06,
          interactive: false,
        }).addTo(grp);

        const labelLat = selectedEq.lat + rEpiKm / 111.195;
        L.marker([labelLat, selectedEq.lon], {
          interactive: false,
          icon: L.divIcon({
            className: 'terragmt-div-icon',
            iconSize: [140, 20],
            iconAnchor: [70, 10],
            html: `<div style="text-align:center;"><span style="font:600 9.5px 'JetBrains Mono',monospace;color:#f8fafc;background:#1B222C;padding:1px 5px;border-radius:3px;border:1px solid ${lvl.color};white-space:nowrap;">${lvl.label} · ${Math.round(rEpiKm)} km</span></div>`,
          }),
        }).addTo(grp);
      }
    }, [showIsoseismal, selectedEq]);

    // Focal Mechanisms
    useEffect(() => {
      const grp = mecaGroupRef.current;
      if (!grp) return;
      grp.clearLayers();
      if (!config.showFocalMechanisms) return;

      for (const meca of mechanisms) {
        const radius = Math.max(12, (10 + Math.max(0, meca.mag - 5) * 3.2) * meca.size);
        const sizePx = Math.ceil(radius * 2 + 6);
        const off = document.createElement('canvas');
        off.width = sizePx * 2;
        off.height = sizePx * 2;
        const ctx = off.getContext('2d');
        const isSel = meca.id === selectedMecaId;

        if (ctx) {
          ctx.scale(2, 2);
          drawBeachballOnCanvas(
            ctx,
            sizePx / 2,
            sizePx / 2,
            radius,
            meca.strike,
            meca.dip,
            meca.rake,
            meca.color,
            '#f8fafc',
            isSel ? '#2563EB' : '#0f172a',
            false
          );
        }

        const dataUrl = off.toDataURL();
        const labelHtml = meca.label
          ? `<span style="margin-top:1px;font:600 9.5px 'JetBrains Mono',monospace;color:#f8fafc;background:#1B222C;padding:0 4px;border-radius:3px;border:1px solid #2B3544;white-space:nowrap;">${meca.label}</span>`
          : '';

        const marker = L.marker([meca.lat, meca.lon], {
          icon: L.divIcon({
            className: 'terragmt-div-icon',
            iconSize: [sizePx + 40, sizePx + 18],
            iconAnchor: [(sizePx + 40) / 2, sizePx / 2],
            html: `<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;"><img src="${dataUrl}" width="${sizePx}" height="${sizePx}" style="display:block;"/>${labelHtml}</div>`,
          }),
        });
        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelectMecaRef.current(meca);
          onSelectEqRef.current(null);
        });
        marker.addTo(grp);
      }
    }, [config.showFocalMechanisms, mechanisms, selectedMecaId]);

    useImperativeHandle(
      ref,
      () => ({
        exportPng: async () => {
          const isNative = isNativeAndroidRuntime();
          const renderAtDpr = async (dpr: number): Promise<HTMLCanvasElement> => {
            const c = document.createElement('canvas');
            await renderGmtPublicationCanvas(
              c,
              dpr,
              config,
              earthquakes,
              mechanisms,
              crossSection,
              waypoints,
              ruler,
              selectedEq ?? null,
              selectedMecaId,
              showIsoseismal,
              hasUserFetchedBmkg
            );
            return c;
          };

          let exportCanvas = await renderAtDpr(isNative ? 1.5 : 2);
          const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
          const baseSlug = (config.title || 'peta_indonesia_gmt')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
          const fileName = `${baseSlug || 'peta_terragms'}_${stamp}.png`;

          if (isNative) {
            let dataUrl = '';
            try {
              dataUrl = exportCanvas.toDataURL('image/png');
            } catch {
              dataUrl = '';
            }
            if (!dataUrl || dataUrl.length < 64) {
              exportCanvas = await renderAtDpr(1);
              dataUrl = exportCanvas.toDataURL('image/png');
            }
            const res = await saveNativeExportFile(fileName, 'image/png', dataUrl, false);
            if (res.ok) {
              onExportStatus?.(
                `Gambar PNG disimpan ke ${res.path || 'Pictures/TerraGMS/' + fileName}`
              );
            } else {
              onExportStatus?.(
                res.error || 'Gagal menyimpan PNG. Pastikan izin penyimpanan/media diaktifkan.',
                true
              );
            }
            return;
          }

          await new Promise<void>((resolve) => {
            exportCanvas.toBlob((blob) => {
              if (blob) {
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.download = fileName;
                link.href = url;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                setTimeout(() => URL.revokeObjectURL(url), 15000);
              } else {
                const link = document.createElement('a');
                link.download = fileName;
                link.href = exportCanvas.toDataURL('image/png');
                link.click();
              }
              onExportStatus?.(`Gambar PNG diunduh (${fileName})`);
              resolve();
            }, 'image/png');
          });
        },
        exportSvg: async () => {
          const isNative = isNativeAndroidRuntime();
          const exportCanvas = document.createElement('canvas');
          const { w, h } = await renderGmtPublicationCanvas(
            exportCanvas,
            isNative ? 1.2 : 1.5,
            config,
            earthquakes,
            mechanisms,
            crossSection,
            waypoints,
            ruler,
            selectedEq ?? null,
            selectedMecaId,
            showIsoseismal,
            hasUserFetchedBmkg
          );
          const pngDataUrl = exportCanvas.toDataURL('image/png');
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <image href="${pngDataUrl}" width="${w}" height="${h}"/>
</svg>`;
          const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
          const baseSlug = (config.title || 'peta_indonesia_geofisika')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
          const fileName = `${baseSlug || 'peta_terragms'}_${stamp}.svg`;

          if (isNative) {
            const res = await saveNativeExportFile(fileName, 'image/svg+xml', svg, true);
            if (res.ok) {
              onExportStatus?.(
                `File SVG disimpan ke ${res.path || 'Downloads/TerraGMS/' + fileName}`
              );
            } else {
              onExportStatus?.(
                res.error || 'Gagal menyimpan file SVG ke penyimpanan Android.',
                true
              );
            }
            return;
          }

          const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.download = fileName;
          link.href = url;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(url), 15000);
          onExportStatus?.(`File SVG diunduh (${fileName})`);
        },
        focusLocation: (lon: number, lat: number, zoom = 9) => {
          const map = mapRef.current;
          if (!map || !Number.isFinite(lon) || !Number.isFinite(lat)) return;
          map.flyTo([lat, lon], Math.max(map.getZoom(), zoom), { duration: 0.65 });
          const grp = userGpsGroupRef.current;
          if (grp) {
            grp.clearLayers();
            L.circleMarker([lat, lon], {
              radius: 7,
              color: '#ffffff',
              weight: 2.5,
              fillColor: '#2563EB',
              fillOpacity: 1,
            })
              .bindTooltip(`Target: ${lat.toFixed(4)}°, ${lon.toFixed(4)}°`)
              .addTo(grp);
          }
        },
      }),
      [
        config,
        crossSection,
        earthquakes,
        hasUserFetchedBmkg,
        mechanisms,
        ruler,
        selectedEq,
        selectedMecaId,
        showIsoseismal,
        waypoints,
      ]
    );

    const handleLocateMe = () => {
      if (!navigator.geolocation || !mapRef.current) return;
      setLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const acc = Math.round(pos.coords.accuracy || 25);
          const map = mapRef.current;
          const grp = userGpsGroupRef.current;
          if (map && grp) {
            grp.clearLayers();
            L.circle([lat, lon], {
              radius: Math.min(5000, Math.max(30, acc)),
              color: '#2563EB',
              weight: 1,
              fillColor: '#2563EB',
              fillOpacity: 0.14,
              interactive: false,
            }).addTo(grp);
            L.circleMarker([lat, lon], {
              radius: 7,
              color: '#ffffff',
              weight: 2.5,
              fillColor: '#1E40AF',
              fillOpacity: 1,
            })
              .bindTooltip(`Posisi GPS Anda (±${acc} m)`)
              .addTo(grp);
            map.flyTo([lat, lon], Math.max(map.getZoom(), 11), { duration: 0.7 });
          }
          setLocatingGps(false);
        },
        () => setLocatingGps(false),
        { enableHighAccuracy: true, timeout: 10000 }
      );
    };

    const handleZoomIn = () => {
      mapRef.current?.zoomIn(0.75, { animate: true });
    };
    const handleZoomOut = () => {
      mapRef.current?.zoomOut(0.75, { animate: true });
    };

    const layerToggles: Array<{ key: keyof MapConfig; label: string }> = [
      { key: 'showSeismicity', label: 'Seismisitas BMKG' },
      { key: 'showFocalMechanisms', label: 'Focal Mechanism' },
      { key: 'showPlateBoundaries', label: 'Sesar & Subduksi' },
      { key: 'showCoastlines', label: 'Garis Pantai 10m' },
      { key: 'showTopography', label: 'Overlay DEM' },
      { key: 'hillshade', label: 'Hillshade 3D' },
      { key: 'showGrid', label: 'Grid Koordinat' },
      { key: 'showWaypoints', label: 'Titik Survei' },
    ];

    return (
      <div className="absolute inset-0 w-full h-full overflow-hidden bg-[#F5F6F3] dark:bg-[#141920]">
        {/* Full-box Edge-to-Edge Leaflet Map */}
        <div
          ref={mapContainerRef}
          className={`absolute inset-0 w-full h-full z-0 ${
            interactionMode !== 'inspect' ? 'cursor-crosshair' : ''
          }`}
        />

        {interactionMode !== 'inspect' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[500] flex items-center gap-2 rounded bg-[#1E40AF] dark:bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md whitespace-nowrap">
            <Crosshair className="w-4 h-4 shrink-0" />
            <span>
              {interactionMode === 'pick-transect-a' && 'Tap peta untuk titik awal Penampang (A)'}
              {interactionMode === 'pick-transect-b' && "Tap peta untuk titik akhir Penampang (A')"}
              {interactionMode === 'place-meca' && 'Tap peta untuk menempatkan Focal Mechanism'}
              {interactionMode === 'pick-waypoint' && 'Tap peta untuk menandai Titik Survei'}
              {interactionMode === 'pick-ruler-1' && 'Tap peta untuk titik awal Ukur (R1)'}
              {interactionMode === 'pick-ruler-2' && 'Tap peta untuk titik akhir Ukur (R2)'}
            </span>
          </div>
        )}

        {/* Quick Basemap & Layer Switcher (Starts OFF/Closed on Launch) */}
        <div className="absolute top-3 right-3 z-[500] flex flex-col items-end gap-1.5">
          <button
            type="button"
            onClick={() => setShowBasemapMenu((v) => !v)}
            aria-label="Pilih peta dasar dan layer"
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded border text-xs font-semibold shadow-sm transition-colors ${
              showBasemapMenu
                ? 'border-[#1E40AF] bg-[#1E40AF] dark:border-blue-600 dark:bg-blue-600 text-white'
                : 'border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF]'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Pilih Peta &amp; Layer</span>
          </button>

          {showBasemapMenu && (
            <div className="w-72 max-h-[70vh] overflow-y-auto rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-3 shadow-lg text-xs flex flex-col gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[#4B5563] dark:text-[#8B949E] mb-1.5">
                  Pilih Peta Dasar (Gratis)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(BASEMAP_SPECS) as BasemapId[]).map((id) => {
                    const spec = BASEMAP_SPECS[id];
                    const active = config.basemap === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          onUpdateConfig({
                            basemap: id,
                            ...(id === 'gmt-terrain' ? { showTopography: true } : {}),
                          })
                        }
                        className={`px-2.5 py-2 rounded border text-left transition-colors ${
                          active
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                            : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#111827] dark:text-[#E6EDF3] hover:border-[#4B5563]'
                        }`}
                      >
                        <div className="font-medium truncate">{spec.short}</div>
                        <div className="text-[10px] opacity-70 truncate">{spec.label}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[#CBD2D9] dark:border-[#2B3544]">
                <div className="text-[11px] font-semibold text-[#4B5563] dark:text-[#8B949E] mb-1.5">
                  Layer Geofisika (Aktifkan Sesuai Kebutuhan)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {layerToggles.map((item) => {
                    const active = Boolean(config[item.key]);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          onUpdateConfig({ [item.key]: !active } as Partial<MapConfig>)
                        }
                        className={`flex items-center justify-between px-2.5 py-2 rounded border text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                            : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span className="font-mono text-[9.5px] ml-1">
                          {active ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Active Legends (visible on mobile & desktop whenever any geophysical layer is ON) */}
        {(() => {
          const demActive =
            config.showTopography || config.basemap === 'gmt-terrain' || config.hillshade;
          const magLegendActive = config.showSeismicity || (hasUserFetchedBmkg && earthquakes.length > 0);
          const anyLegendActive =
            config.showSeismicity ||
            config.showPlateBoundaries ||
            config.showFocalMechanisms ||
            config.showWaypoints ||
            config.showCoastlines ||
            config.showGrid ||
            demActive ||
            magLegendActive;
          if (!anyLegendActive) return null;

          const demGradient = (() => {
            const stops = [-6000, -3000, -500, 0, 1000, 2500, 4000].map((z, idx, arr) => {
              const [r, g, b] = sampleCptRgb(config.cpt, z);
              const pct = Math.round((idx / (arr.length - 1)) * 100);
              return `rgb(${r},${g},${b}) ${pct}%`;
            });
            return `linear-gradient(90deg, ${stops.join(', ')})`;
          })();

          return (
            <div className="flex flex-col gap-1.5 absolute bottom-10 left-3 z-[450] max-w-[calc(100vw-78px)] sm:max-w-[380px] pointer-events-none">
              <button
                type="button"
                onClick={() => setLegendCollapsed((v) => !v)}
                className="pointer-events-auto self-start inline-flex items-center gap-1.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2 py-1 text-[10px] font-mono font-semibold text-[#111827] dark:text-[#E6EDF3] shadow-sm hover:border-[#1E40AF] dark:hover:border-blue-400"
              >
                <span>LEGENDA LAYER</span>
                {legendCollapsed ? (
                  <ChevronUp className="w-3 h-3 text-[#4B5563] dark:text-[#8B949E]" />
                ) : (
                  <ChevronDown className="w-3 h-3 text-[#4B5563] dark:text-[#8B949E]" />
                )}
              </button>

              {!legendCollapsed && (
                <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 py-2 text-[10px] font-mono text-[#111827] dark:text-[#E6EDF3] shadow-sm flex flex-col gap-2">
                  {(config.showPlateBoundaries || config.showCoastlines || config.showGrid) && (
                    <div>
                      <div className="font-semibold mb-1 text-[9px] text-[#4B5563] dark:text-[#8B949E]">
                        TEKTONIK &amp; VEKTOR
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {config.showPlateBoundaries && (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className="w-3.5 h-0.5 bg-[#DC2626] inline-block" />
                              <span>Subduksi</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="w-3.5 h-0.5 bg-[#EA580C] inline-block" />
                              <span>Sesar Naik</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="w-3.5 h-0.5 bg-[#2563EB] inline-block" />
                              <span>Sesar Aktif</span>
                            </div>
                          </>
                        )}
                        {config.showCoastlines && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-3.5 h-0.5 bg-[#0284C7] inline-block" />
                            <span>Garis Pantai 10m</span>
                          </div>
                        )}
                        {config.showGrid && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-3.5 border-t border-dashed border-[#64748B] inline-block" />
                            <span>Grid Koordinat</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(config.showSeismicity || magLegendActive) && (
                    <div className="grid grid-cols-2 gap-3 pt-0.5">
                      <div>
                        <div className="font-semibold mb-1 text-[9px] text-[#4B5563] dark:text-[#8B949E]">
                          KEDALAMAN
                        </div>
                        <div className="flex flex-col gap-0.5">
                          {DEPTH_BINS.map((bin) => (
                            <div key={bin.label} className="flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                                style={{ backgroundColor: bin.color }}
                              />
                              <span className="whitespace-nowrap">{bin.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="font-semibold mb-1 text-[9px] text-[#4B5563] dark:text-[#8B949E]">
                          MAGNITUDO
                        </div>
                        <div className="flex flex-col gap-1">
                          {[3.0, 5.0, 6.5, 8.0].map((m) => {
                            const d = Math.min(
                              20,
                              Math.max(
                                6,
                                Math.round(
                                  2 * Math.max(3.2, 2.6 * Math.pow(1.4, Math.max(0, m - 2.8)) * config.eqScale)
                                )
                              )
                            );
                            return (
                              <div key={m} className="flex items-center gap-1.5">
                                <span className="w-5 flex items-center justify-center shrink-0">
                                  <span
                                    className="rounded-full border border-[#111827] dark:border-[#E6EDF3] bg-[#64748B]/25 inline-block"
                                    style={{ width: `${d}px`, height: `${d}px` }}
                                  />
                                </span>
                                <span>M {m.toFixed(1)}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {demActive && (
                    <div>
                      <div className="flex items-center justify-between font-semibold mb-1 text-[9px] text-[#4B5563] dark:text-[#8B949E]">
                        <span>ELEVASI DEM ({CPT_PALETTES[config.cpt].name})</span>
                        {config.showContours && <span>+ Kontur 500m</span>}
                      </div>
                      <div
                        className="h-2 w-full rounded-sm border border-[#CBD2D9] dark:border-[#2B3544]"
                        style={{ background: demGradient }}
                      />
                      <div className="flex justify-between text-[8.5px] text-[#4B5563] dark:text-[#8B949E] mt-0.5">
                        <span>-6000 m</span>
                        <span>0 m</span>
                        <span>+4000 m</span>
                      </div>
                    </div>
                  )}

                  {(config.showFocalMechanisms || config.showWaypoints) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[9.5px]">
                      {config.showFocalMechanisms && (
                        <div className="flex items-center gap-1.5">
                          <span className="w-3 h-3 rounded-full border border-[#111827] dark:border-[#E6EDF3] inline-block bg-[linear-gradient(135deg,#DC2626_50%,#F8FAFC_50%)]" />
                          <span>Focal Mechanism</span>
                        </div>
                      )}
                      {config.showWaypoints && (
                        <>
                          <div className="flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rotate-45 bg-[#D97706] inline-block border border-white dark:border-[#1B222C]" />
                            <span>Titik Survei</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[9px] border-b-[#059669] inline-block" />
                            <span>Stasiun</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* GPS Locate + Zoom / Reset HUD */}
        <div className="absolute bottom-7 right-3 z-[500] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleLocateMe}
            aria-label="Pusatkan ke lokasi GPS saya"
            title="Lokasi GPS Saya"
            className={`w-11 h-11 flex items-center justify-center rounded border transition-colors shadow-sm ${
              locatingGps
                ? 'border-[#1E40AF] bg-[#1E40AF] dark:border-blue-600 dark:bg-blue-600 text-white'
                : 'border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:text-[#1E40AF] dark:hover:text-blue-400'
            }`}
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Perbesar peta"
            className="w-11 h-11 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:text-[#1E40AF] dark:hover:text-blue-400 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Perkecil peta"
            className="w-11 h-11 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:text-[#1E40AF] dark:hover:text-blue-400 transition-colors shadow-sm"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onResetRegion}
            aria-label="Reset batas wilayah Indonesia"
            className="w-11 h-11 flex items-center justify-center rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:text-[#1E40AF] dark:hover:text-blue-400 transition-colors shadow-sm"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Live Coordinate & Zoom HUD */}
        <div className="absolute bottom-2.5 left-3 z-[450] pointer-events-none rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3] shadow-sm">
          {cursorCoord ? (
            <div className="flex items-center gap-2">
              <span>{formatCoord(cursorCoord.lon, 'lon')}</span>
              <span className="text-[#4B5563] dark:text-[#8B949E]">/</span>
              <span>{formatCoord(cursorCoord.lat, 'lat')}</span>
              {cursorCoord.elev !== null && (
                <>
                  <span className="text-[#4B5563] dark:text-[#8B949E]">·</span>
                  <span className="text-[#1E40AF] dark:text-blue-400 font-semibold">
                    {cursorCoord.elev >= 0
                      ? `+${Math.round(cursorCoord.elev)}`
                      : Math.round(cursorCoord.elev)}{' '}
                    m
                  </span>
                </>
              )}
              <span className="text-[#4B5563] dark:text-[#8B949E]">·</span>
              <span className="text-[#4B5563] dark:text-[#8B949E]">Z{currentZoom}</span>
            </div>
          ) : (
            <div>
              {config.region.west.toFixed(1)}°–{config.region.east.toFixed(1)}°E ·{' '}
              {config.region.south.toFixed(1)}°–{config.region.north.toFixed(1)}° · Z{currentZoom}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MapViewport.displayName = 'MapViewport';
