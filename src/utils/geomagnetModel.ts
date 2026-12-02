import { calculateMagneticField } from 'magvar';
import { bearingDeg, haversineKm } from './geodesy';
import { isNativeAndroidRuntime } from './nativeAlertBridge';

export interface BmkgGeomagneticObservatory {
  code: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  elevM: number;
}

/**
 * Daftar jaringan stasiun observatorium geomagnetik resmi BMKG di Indonesia.
 */
export const BMKG_GEOMAGNET_OBSERVATORIES: BmkgGeomagneticObservatory[] = [
  {
    code: 'TUN',
    name: 'Observatorium Geomagnetik Tuntungan',
    city: 'Deli Serdang, Sumatera Utara',
    lat: 3.505,
    lon: 98.562,
    elevM: 76,
  },
  {
    code: 'PLR',
    name: 'Observatorium Geomagnetik Pelabuhan Ratu',
    city: 'Sukabumi, Jawa Barat',
    lat: -7.001,
    lon: 106.551,
    elevM: 120,
  },
  {
    code: 'TND',
    name: 'Observatorium Geomagnetik Tondano',
    city: 'Minahasa, Sulawesi Utara',
    lat: 1.298,
    lon: 124.918,
    elevM: 685,
  },
  {
    code: 'KPG',
    name: 'Observatorium Geomagnetik Kupang',
    city: 'Kupang, Nusa Tenggara Timur',
    lat: -10.2,
    lon: 123.667,
    elevM: 108,
  },
  {
    code: 'JYP',
    name: 'Observatorium Geomagnetik Jayapura',
    city: 'Jayapura, Papua',
    lat: -2.533,
    lon: 140.703,
    elevM: 45,
  },
];

export interface GeomagneticVectorOutput {
  declination: number;
  inclination: number;
  x: number;
  y: number;
  z: number;
  h: number;
  f: number;
  decimalYear: number;
  svDeclination: number;
  svInclination: number;
  svF: number;
}

export interface NearestObservatoryInfo {
  observatory: BmkgGeomagneticObservatory;
  distanceKm: number;
  bearingFromStationDeg: number;
  field: GeomagneticVectorOutput;
}

export interface KpEntry {
  timeTag: string;
  kp: number;
  aRunning: number | null;
}

export interface LiveKpResult {
  latestKp: number;
  latestTime: string;
  entries: KpEntry[];
  source: string;
}

export function dateStrToDecimalYear(dateStr: string): number {
  const parsed = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    const yr = now.getUTCFullYear();
    const start = Date.UTC(yr, 0, 1);
    const end = Date.UTC(yr + 1, 0, 1);
    return yr + (now.getTime() - start) / (end - start);
  }
  const yr = parsed.getUTCFullYear();
  const start = Date.UTC(yr, 0, 1);
  const end = Date.UTC(yr + 1, 0, 1);
  return Number((yr + (parsed.getTime() - start) / (end - start)).toFixed(4));
}

export function computeGeomagneticAtLocation(
  lat: number,
  lon: number,
  elevationMeters = 0,
  decimalYear = dateStrToDecimalYear(new Date().toISOString().slice(0, 10))
): GeomagneticVectorOutput {
  const safeLat = Math.max(-89.9, Math.min(89.9, lat));
  const safeLon = Number.isFinite(lon) ? lon : 0;
  const altKm = Number.isFinite(elevationMeters) ? elevationMeters / 1000 : 0;

  const current = calculateMagneticField(decimalYear, safeLat, safeLon, altKm);
  const nextYear = calculateMagneticField(decimalYear + 1, safeLat, safeLon, altKm);

  return {
    ...current,
    svDeclination: Number((nextYear.declination - current.declination).toFixed(3)),
    svInclination: Number((nextYear.inclination - current.inclination).toFixed(3)),
    svF: Number((nextYear.f - current.f).toFixed(1)),
  };
}

export function findNearestBmkgObservatory(
  lat: number,
  lon: number,
  decimalYear: number
): NearestObservatoryInfo {
  let best = BMKG_GEOMAGNET_OBSERVATORIES[0];
  let bestDist = Infinity;

  for (const obs of BMKG_GEOMAGNET_OBSERVATORIES) {
    const d = haversineKm(lon, lat, obs.lon, obs.lat);
    if (d < bestDist) {
      bestDist = d;
      best = obs;
    }
  }

  return {
    observatory: best,
    distanceKm: bestDist,
    bearingFromStationDeg: Math.round(bearingDeg(lon, lat, best.lon, best.lat)),
    field: computeGeomagneticAtLocation(best.lat, best.lon, best.elevM, decimalYear),
  };
}

export function formatDegToDmsString(degVal: number, posLabel: string, negLabel: string): string {
  const hemi = degVal >= 0 ? posLabel : negLabel;
  const abs = Math.abs(degVal);
  const d = Math.floor(abs);
  const mFloat = (abs - d) * 60;
  let m = Math.floor(mFloat);
  let s = Math.round((mFloat - m) * 60);
  if (s === 60) {
    s = 0;
    m += 1;
  }
  const dd = m === 60 ? d + 1 : d;
  const mm = m === 60 ? 0 : m;
  return `${dd}° ${String(mm).padStart(2, '0')}' ${String(s).padStart(2, '0')}" ${hemi}`;
}

export async function fetchLiveKpIndex(): Promise<LiveKpResult> {
  const parseRows = (rows: unknown): LiveKpResult => {
    if (!Array.isArray(rows) || rows.length < 2) {
      throw new Error('Format data indeks Kp tidak valid');
    }
    const entries: KpEntry[] = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!Array.isArray(r) || r.length < 2) continue;
      const kp = Number(r[1]);
      if (!Number.isFinite(kp)) continue;
      const aVal = r[2] !== undefined ? Number(r[2]) : NaN;
      entries.push({
        timeTag: String(r[0]),
        kp,
        aRunning: Number.isFinite(aVal) ? aVal : null,
      });
    }
    const recent = entries.slice(-12);
    const latest = recent[recent.length - 1];
    if (!latest) {
      throw new Error('Data Kp kosong');
    }
    return {
      latestKp: latest.kp,
      latestTime: latest.timeTag,
      entries: recent,
      source: 'NOAA SWPC Planetary K-Index (Live)',
    };
  };

  if (!isNativeAndroidRuntime()) {
    try {
      const res = await fetch('/api/geomagnet/kp');
      if (res.ok) {
        return (await res.json()) as LiveKpResult;
      }
    } catch {
      // Fallback to direct fetch below
    }
  }

  const direct = await fetch(
    'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
  );
  if (!direct.ok) {
    throw new Error(`Upstream HTTP ${direct.status}`);
  }
  const raw = await direct.json();
  return parseRows(raw);
}
