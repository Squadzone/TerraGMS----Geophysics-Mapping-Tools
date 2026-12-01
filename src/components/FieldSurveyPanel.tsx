import React, { useMemo, useState } from 'react';
import {
  Activity,
  Compass,
  Crosshair,
  Database,
  Download,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Ruler,
  Search,
  Trash2,
} from 'lucide-react';
import { PLATE_BOUNDARIES } from '../data/presets';
import type {
  EarthquakeEvent,
  FieldWaypoint,
  RulerMeasure,
  WaypointCategory,
} from '../types/geophysics';
import { bearingDeg, formatCoord, haversineKm } from '../utils/geodesy';

interface FieldSurveyPanelProps {
  waypoints: FieldWaypoint[];
  ruler: RulerMeasure;
  earthquakes: EarthquakeEvent[];
  selectedEq: EarthquakeEvent | null;
  minMag: number;
  maxDepth: number;
  defaultCenter: { lon: number; lat: number };
  onAddWaypoint: (wp: FieldWaypoint) => void;
  onDeleteWaypoint: (id: string) => void;
  onRequestMapPickWaypoint: (draft: Omit<FieldWaypoint, 'id' | 'lon' | 'lat' | 'time'>) => void;
  onChangeRuler: (next: RulerMeasure) => void;
  onRequestPickRuler: (point: 1 | 2) => void;
  onFocusCoord?: (lon: number, lat: number) => void;
  onFocusFault?: (lon: number, lat: number) => void;
}

const WAYPOINT_CATEGORIES: Array<{ id: WaypointCategory; label: string; color: string }> = [
  { id: 'station', label: 'Stasiun Seismik', color: '#1E40AF' },
  { id: 'rupture', label: 'Surface Rupture', color: '#B91C1C' },
  { id: 'landslide', label: 'Likuifaksi / Longsor', color: '#B45309' },
  { id: 'outcrop', label: 'Singkapan Sesar', color: '#15803D' },
  { id: 'post', label: 'Posko Survei', color: '#475569' },
];

type FaultSlipType = 'all' | 'ss' | 'reverse' | 'normal';

function toDms(deg: number, axis: 'lon' | 'lat'): string {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mFloat = (abs - d) * 60;
  const m = Math.floor(mFloat);
  const s = ((mFloat - m) * 60).toFixed(1);
  const hemi = axis === 'lon' ? (deg >= 0 ? 'BT' : 'BB') : deg >= 0 ? 'LU' : 'LS';
  return `${d}°${m}'${s}" ${hemi}`;
}

function computeStationArrival(
  stationLon: number,
  stationLat: number,
  eq: EarthquakeEvent
) {
  const epiKm = haversineKm(stationLon, stationLat, eq.lon, eq.lat);
  const hypoKm = Math.hypot(epiKm, eq.depth);
  const degDist = epiKm / 111.195;
  const backAz = Math.round(bearingDeg(stationLon, stationLat, eq.lon, eq.lat));

  const vp = epiKm < 180 ? 6.2 : epiKm < 600 ? 7.6 : 8.1;
  const vs = vp / 1.732;
  const tp = hypoKm / vp;
  const ts = hypoKm / vs;
  const tsMinusTp = ts - tp;

  const rHypo = Math.max(10, hypoKm);
  const log10Pga =
    0.41 * eq.mag -
    Math.log10(rHypo + 0.032 * Math.pow(10, 0.41 * eq.mag)) -
    0.0034 * rHypo +
    1.3;
  const pgaGal = Math.pow(10, log10Pga);
  const mmiRaw = 1.68 * eq.mag - 3.35 * Math.log10(rHypo) + 2.8;
  const mmiClamped = Math.max(1, Math.min(10, Math.round(mmiRaw)));

  return { epiKm, hypoKm, degDist, backAz, tp, ts, tsMinusTp, pgaGal, mmiClamped };
}

export function getWaypointColor(cat: WaypointCategory): string {
  return WAYPOINT_CATEGORIES.find((c) => c.id === cat)?.color || '#1E40AF';
}

export function getWaypointCategoryLabel(cat: WaypointCategory): string {
  return WAYPOINT_CATEGORIES.find((c) => c.id === cat)?.label || 'Titik Survei';
}

export const FieldSurveyPanel: React.FC<FieldSurveyPanelProps> = ({
  waypoints,
  ruler,
  earthquakes,
  selectedEq,
  minMag,
  maxDepth,
  defaultCenter,
  onAddWaypoint,
  onDeleteWaypoint,
  onRequestMapPickWaypoint,
  onChangeRuler,
  onRequestPickRuler,
  onFocusCoord,
  onFocusFault,
}) => {
  const [wpName, setWpName] = useState('');
  const [wpCategory, setWpCategory] = useState<WaypointCategory>('station');
  const [wpNote, setWpNote] = useState('');
  const [wpLat, setWpLat] = useState<string>(defaultCenter.lat.toFixed(4));
  const [wpLon, setWpLon] = useState<string>(defaultCenter.lon.toFixed(4));
  const [wpElevation, setWpElevation] = useState<string>('');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const [stationCoord, setStationCoord] = useState<{ lon: number; lat: number }>({
    lon: Number(defaultCenter.lon.toFixed(3)),
    lat: Number(defaultCenter.lat.toFixed(3)),
  });

  // Wells & Coppersmith (1994) Fault Scaling state
  const [wcMagOverride, setWcMagOverride] = useState<string>('');
  const [wcFaultType, setWcFaultType] = useState<FaultSlipType>('all');

  // Buffer Seismicity Radius, Go-to Coord & Fault Search state
  const [bufferKm, setBufferKm] = useState<number>(150);
  const [gotoLon, setGotoLon] = useState<string>(defaultCenter.lon.toFixed(4));
  const [gotoLat, setGotoLat] = useState<string>(defaultCenter.lat.toFixed(4));
  const [faultQuery, setFaultQuery] = useState<string>('');

  const parsedWpLat = Number(wpLat);
  const parsedWpLon = Number(wpLon);
  const validWpCoord =
    wpLat.trim() !== '' &&
    wpLon.trim() !== '' &&
    !Number.isNaN(parsedWpLat) &&
    !Number.isNaN(parsedWpLon) &&
    parsedWpLat >= -90 &&
    parsedWpLat <= 90 &&
    parsedWpLon >= -180 &&
    parsedWpLon <= 180;

  const handleSaveManualWaypoint = () => {
    if (!validWpCoord) {
      setGpsStatus('Koordinat Lintang/Bujur tidak valid');
      return;
    }
    const elevVal = wpElevation.trim() !== '' ? Number(wpElevation) : undefined;
    const newWp: FieldWaypoint = {
      id: `wp-${Date.now()}`,
      lon: Number(parsedWpLon.toFixed(5)),
      lat: Number(parsedWpLat.toFixed(5)),
      elevationM: elevVal !== undefined && !Number.isNaN(elevVal) ? Math.round(elevVal) : undefined,
      category: wpCategory,
      name: wpName.trim() || `WP-${waypoints.length + 1}`,
      note: wpNote.trim(),
      time: new Date().toISOString(),
    };
    onAddWaypoint(newWp);
    setGpsStatus(`Tersimpan: ${newWp.name} (${newWp.lat.toFixed(4)}°, ${newWp.lon.toFixed(4)}°)`);
    onFocusCoord?.(newWp.lon, newWp.lat);
  };

  // 1-tap GPS check-in using device geolocation
  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS tidak didukung di browser ini');
      return;
    }
    setIsLocating(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lon = Number(pos.coords.longitude.toFixed(5));
        const acc = Math.round(pos.coords.accuracy || 0);
        const alt =
          pos.coords.altitude !== null && !Number.isNaN(pos.coords.altitude)
            ? Math.round(pos.coords.altitude)
            : wpElevation.trim() !== '' && !Number.isNaN(Number(wpElevation))
            ? Math.round(Number(wpElevation))
            : undefined;

        setWpLat(lat.toFixed(5));
        setWpLon(lon.toFixed(5));
        if (alt !== undefined) setWpElevation(String(alt));
        setStationCoord({ lon, lat });
        setGotoLon(lon.toFixed(5));
        setGotoLat(lat.toFixed(5));

        onAddWaypoint({
          id: `wp-${Date.now()}`,
          lon,
          lat,
          elevationM: alt,
          accuracyM: acc,
          category: wpCategory,
          name: wpName.trim() || `GPS-${waypoints.length + 1}`,
          note: wpNote.trim(),
          time: new Date().toISOString(),
        });
        setGpsStatus(
          `Terekam GPS: ${lat.toFixed(4)}°, ${lon.toFixed(4)}° (±${acc} m${
            alt !== undefined ? `, ${alt} m dpl` : ''
          })`
        );
        setIsLocating(false);
      },
      (err) => {
        setGpsStatus(`Gagal GPS: ${err.message}`);
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const filteredEqs = useMemo(
    () => earthquakes.filter((e) => e.mag >= minMag && e.depth <= maxDepth),
    [earthquakes, minMag, maxDepth]
  );

  // Seismological Distance / P-S Wave Travel-Time, PGA & MMI Estimate
  const targetEq = useMemo(() => {
    if (selectedEq) return selectedEq;
    return filteredEqs[0] || earthquakes[0] || null;
  }, [selectedEq, filteredEqs, earthquakes]);

  const seisCalc = useMemo(() => {
    if (!targetEq) return null;
    return computeStationArrival(stationCoord.lon, stationCoord.lat, targetEq);
  }, [targetEq, stationCoord]);

  // Multi-Station P-S Arrival Matrix for all saved Seismic Stations
  const stationArrivals = useMemo(() => {
    if (!targetEq) return [];
    return waypoints
      .filter((w) => w.category === 'station')
      .map((st) => ({
        station: st,
        ...computeStationArrival(st.lon, st.lat, targetEq),
      }))
      .sort((a, b) => a.epiKm - b.epiKm);
  }, [waypoints, targetEq]);

  // Wells & Coppersmith (1994) Source Scaling & Energy
  const sourceParams = useMemo(() => {
    const mw = wcMagOverride.trim() ? Number(wcMagOverride) : targetEq?.mag ?? 6.5;
    if (Number.isNaN(mw) || mw < 2 || mw > 10) return null;

    const logM0 = 1.5 * mw + 9.1;
    const m0 = Math.pow(10, logM0);
    const energyJ = Math.pow(10, 1.5 * mw + 4.8);
    const ktTnt = energyJ / 4.184e12;

    const coeff: Record<
      FaultSlipType,
      { aL: number; bL: number; aW: number; bW: number; aA: number; bA: number; aD: number; bD: number }
    > = {
      all: { aL: -2.44, bL: 0.59, aW: -1.01, bW: 0.32, aA: -3.49, bA: 0.91, aD: -5.46, bD: 0.82 },
      ss: { aL: -2.57, bL: 0.62, aW: -0.76, bW: 0.27, aA: -3.42, bA: 0.90, aD: -6.32, bD: 0.90 },
      reverse: { aL: -2.42, bL: 0.58, aW: -1.61, bW: 0.41, aA: -3.99, bA: 0.98, aD: -1.84, bD: 0.29 },
      normal: { aL: -1.88, bL: 0.50, aW: -1.14, bW: 0.35, aA: -2.87, bA: 0.82, aD: -4.45, bD: 0.63 },
    };
    const c = coeff[wcFaultType];
    const lengthKm = Math.pow(10, c.aL + c.bL * mw);
    const widthKm = Math.pow(10, c.aW + c.bW * mw);
    const areaKm2 = Math.pow(10, c.aA + c.bA * mw);
    const maxDispM = Math.pow(10, c.aD + c.bD * mw);

    return { mw, m0, energyJ, ktTnt, lengthKm, widthKm, areaKm2, maxDispM };
  }, [wcMagOverride, wcFaultType, targetEq]);

  // Ruler Geodesic Measurement
  const rulerStats = useMemo(() => {
    const distKm = haversineKm(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2);
    const az = Math.round(bearingDeg(ruler.lon1, ruler.lat1, ruler.lon2, ruler.lat2));
    return { distKm, az };
  }, [ruler]);

  // Gutenberg-Richter b-value (Aki 1965 MLE) & Magnitude Histogram
  const grStats = useMemo(() => {
    if (filteredEqs.length < 5) {
      return { count: filteredEqs.length, bValue: null, sigmaB: null, mc: minMag, bins: [] };
    }
    const dM = 0.5;
    const binMap = new Map<number, number>();
    for (const eq of filteredEqs) {
      const b = Math.floor(eq.mag / dM) * dM;
      binMap.set(b, (binMap.get(b) || 0) + 1);
    }

    const sortedBins = Array.from(binMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([magBin, count]) => ({ magBin, count }));

    let modeBin = minMag;
    let maxCount = 0;
    for (const item of sortedBins) {
      if (item.count >= maxCount) {
        maxCount = item.count;
        modeBin = item.magBin;
      }
    }
    const mc = Math.max(minMag, modeBin);
    const aboveMc = filteredEqs.filter((e) => e.mag >= mc);
    if (aboveMc.length < 5) {
      return { count: filteredEqs.length, bValue: null, sigmaB: null, mc, bins: sortedBins };
    }

    const meanM = aboveMc.reduce((s, e) => s + e.mag, 0) / aboveMc.length;
    const denom = meanM - (mc - 0.05);
    const bVal = denom > 0.1 ? Math.LOG10E / denom : null;
    let sigmaB: number | null = null;
    if (bVal !== null) {
      const variance =
        aboveMc.reduce((s, e) => s + (e.mag - meanM) ** 2, 0) /
        Math.max(1, aboveMc.length * (aboveMc.length - 1));
      sigmaB = 2.3 * bVal * bVal * Math.sqrt(variance);
    }

    return {
      count: filteredEqs.length,
      bValue: bVal,
      sigmaB,
      mc,
      bins: sortedBins,
    };
  }, [filteredEqs, minMag]);

  // Buffer Seismicity around Station & Office Summary
  const bufferAndCatalogStats = useMemo(() => {
    const inside = filteredEqs.filter(
      (e) => haversineKm(stationCoord.lon, stationCoord.lat, e.lon, e.lat) <= bufferKm
    );
    const maxMag = inside.reduce((m, e) => Math.max(m, e.mag), 0);
    const shallow = filteredEqs.filter((e) => e.depth < 60).length;
    const intermediate = filteredEqs.filter((e) => e.depth >= 60 && e.depth <= 300).length;
    const deep = filteredEqs.filter((e) => e.depth > 300).length;
    const catMaxMag = filteredEqs.reduce((m, e) => Math.max(m, e.mag), 0);
    return {
      insideCount: inside.length,
      insideMaxMag: maxMag,
      shallow,
      intermediate,
      deep,
      catMaxMag,
    };
  }, [filteredEqs, stationCoord, bufferKm]);

  // PuSGeN Active Fault Search Results
  const faultMatches = useMemo(() => {
    const q = faultQuery.trim().toLowerCase();
    if (!q) return [];
    return PLATE_BOUNDARIES.filter((seg) => seg.name.toLowerCase().includes(q))
      .slice(0, 8)
      .map((seg, idx) => {
        const mid = seg.coords[Math.floor(seg.coords.length / 2)] || [117, -2];
        return {
          key: `${seg.name}-${idx}`,
          name: seg.name,
          type: seg.type,
          lon: mid[0],
          lat: mid[1],
        };
      });
  }, [faultQuery]);

  const handleExportWaypointsGeoJson = () => {
    const fc = {
      type: 'FeatureCollection',
      features: waypoints.map((wp) => ({
        type: 'Feature',
        properties: {
          name: wp.name,
          category: wp.category,
          note: wp.note,
          elevationM: wp.elevationM,
          accuracyM: wp.accuracyM,
          time: wp.time,
        },
        geometry: {
          type: 'Point',
          coordinates:
            wp.elevationM !== undefined ? [wp.lon, wp.lat, wp.elevationM] : [wp.lon, wp.lat],
        },
      })),
    };
    const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = 'survei_lapangan_waypoints.geojson';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportStationsTxt = () => {
    const lines = [
      '# lon lat elevation_m name category accuracy_m note',
      ...waypoints.map(
        (w) =>
          `${w.lon.toFixed(5)} ${w.lat.toFixed(5)} ${w.elevationM ?? '-'} ${w.name.replace(/\s+/g, '_')} ${w.category} ${w.accuracyM ?? '-'} ${w.note || ''}`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = 'stasiun_survei_lapangan.txt';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportCatalogCsv = () => {
    const header = 'id,time_utc,lon,lat,depth_km,mag,place,source,status';
    const rows = filteredEqs.map((e) => {
      const safePlace = `"${(e.place || '').replace(/"/g, '""')}"`;
      return `${e.id},${e.time},${e.lon},${e.lat},${e.depth},${e.mag},${safePlace},${e.source},${e.status || ''}`;
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = 'katalog_gempa_bmkg_filtered.csv';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportCatalogGeoJson = () => {
    const fc = {
      type: 'FeatureCollection',
      features: filteredEqs.map((e) => ({
        type: 'Feature',
        properties: {
          id: e.id,
          time: e.time,
          depth_km: e.depth,
          mag: e.mag,
          place: e.place,
          source: e.source,
          status: e.status,
        },
        geometry: {
          type: 'Point',
          coordinates: [e.lon, e.lat, -e.depth * 1000],
        },
      })),
    };
    const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = 'katalog_gempa_bmkg_filtered.geojson';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const parsedGotoLon = Number(gotoLon);
  const parsedGotoLat = Number(gotoLat);
  const validGoto =
    !Number.isNaN(parsedGotoLon) &&
    !Number.isNaN(parsedGotoLat) &&
    parsedGotoLon >= -180 &&
    parsedGotoLon <= 180 &&
    parsedGotoLat >= -90 &&
    parsedGotoLat <= 90;

  return (
    <div className="flex flex-col gap-5 p-4">
      {/* 01. GPS & Waypoint Survei Lapangan */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <MapPin className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <span>Titik Survei Lapangan &amp; GPS</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
            {waypoints.length} titik
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Nama Titik / Stasiun</span>
            <input
              type="text"
              value={wpName}
              onChange={(e) => setWpName(e.target.value)}
              placeholder="Contoh: STN-01 atau POS-01"
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Kategori Temuan</span>
            <select
              value={wpCategory}
              onChange={(e) => setWpCategory(e.target.value as WaypointCategory)}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
            >
              {WAYPOINT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Lintang / Lat (°)</span>
            <input
              type="number"
              step="0.0001"
              min={-90}
              max={90}
              value={wpLat}
              onChange={(e) => setWpLat(e.target.value)}
              placeholder="-6.7000"
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Bujur / Lon (°)</span>
            <input
              type="number"
              step="0.0001"
              min={-180}
              max={180}
              value={wpLon}
              onChange={(e) => setWpLon(e.target.value)}
              placeholder="106.9200"
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Elevasi (m dpl)</span>
            <input
              type="number"
              step="1"
              placeholder="opsional"
              value={wpElevation}
              onChange={(e) => setWpElevation(e.target.value)}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Catatan Lokasi / Kondisi Site</span>
          <input
            type="text"
            value={wpNote}
            onChange={(e) => setWpNote(e.target.value)}
            placeholder="Contoh: Posko BPBD, tanah aluvial lunak, atau lokasi sensor seismik"
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!validWpCoord}
            onClick={handleSaveManualWaypoint}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <MapPin className="w-4 h-4" />
            <span>Simpan Titik</span>
          </button>

          <button
            type="button"
            disabled={isLocating}
            onClick={handleCaptureGps}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded border border-[#1E40AF]/60 dark:border-blue-500/60 text-[#1E40AF] dark:text-blue-400 hover:bg-[#1E40AF]/10 disabled:opacity-60 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Navigation className="w-4 h-4" />
            <span>{isLocating ? 'Mengambil GPS…' : 'Catat Posisi GPS'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onRequestMapPickWaypoint({
                category: wpCategory,
                name: wpName.trim() || `WP-${waypoints.length + 1}`,
                note: wpNote.trim(),
                elevationM:
                  wpElevation.trim() !== '' && !Number.isNaN(Number(wpElevation))
                    ? Math.round(Number(wpElevation))
                    : undefined,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tap Peta untuk Tambah</span>
          </button>

          {waypoints.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportWaypointsGeoJson}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>GeoJSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportStationsTxt}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>TXT (.txt)</span>
              </button>
            </>
          )}
        </div>

        {gpsStatus && (
          <div className="text-xs font-mono text-[#1E40AF] dark:text-blue-400">{gpsStatus}</div>
        )}

        {waypoints.length === 0 ? (
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-4 bg-[#ECEDE8] dark:bg-[#10151B] text-xs text-[#4B5563] dark:text-[#8B949E] text-center">
            Belum ada titik survei. Masukkan koordinat di atas, catat posisi GPS, atau tap pada peta.
          </div>
        ) : (
          <div className="divide-y divide-[#CBD2D9] dark:divide-[#2B3544] border border-[#CBD2D9] dark:border-[#2B3544] rounded overflow-hidden bg-[#ECEDE8] dark:bg-[#10151B]">
            {waypoints.map((wp) => (
              <div key={wp.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-[#111827] dark:text-[#E6EDF3]">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: getWaypointColor(wp.category) }}
                    />
                    <span className="truncate">{wp.name}</span>
                    <span className="font-normal text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                      · {getWaypointCategoryLabel(wp.category)}
                    </span>
                    {wp.elevationM !== undefined && (
                      <span className="font-mono text-[11px] text-[#1E40AF] dark:text-blue-400">
                        · {wp.elevationM} m dpl
                      </span>
                    )}
                    {wp.accuracyM !== undefined && (
                      <span className="font-mono text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                        · ±{wp.accuracyM} m
                      </span>
                    )}
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                    {formatCoord(wp.lat, 'lat')} · {formatCoord(wp.lon, 'lon')}
                    {wp.note ? ` — ${wp.note}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onFocusCoord && (
                    <button
                      type="button"
                      onClick={() => onFocusCoord(wp.lon, wp.lat)}
                      aria-label={`Fokus peta ke ${wp.name}`}
                      className="w-9 h-9 flex items-center justify-center rounded text-[#4B5563] hover:text-[#1E40AF] dark:text-[#8B949E] dark:hover:text-blue-400"
                    >
                      <LocateFixed className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteWaypoint(wp.id)}
                    aria-label={`Hapus ${wp.name}`}
                    className="w-9 h-9 flex items-center justify-center rounded text-[#4B5563] hover:text-[#B91C1C] dark:text-[#8B949E] dark:hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 02. Pengukur Jarak & Azimut di Peta */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <Ruler className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <span>Pengukur Jarak &amp; Azimut</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeRuler({ ...ruler, enabled: !ruler.enabled })}
            className={`min-h-[38px] px-3 rounded border text-xs font-semibold transition-colors ${
              ruler.enabled
                ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:text-blue-300'
                : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
            }`}
          >
            {ruler.enabled ? 'Garis Ukur: ON' : 'Tampilkan Garis Ukur'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Jarak Geodesik</div>
            <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
              {rulerStats.distKm.toFixed(1)} km
            </div>
          </div>
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Azimuth / Arah</div>
            <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#111827] dark:text-[#E6EDF3]">
              {rulerStats.az}°
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRequestPickRuler(1)}
            className="min-h-[44px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] flex items-center justify-center gap-1.5 font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF]"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
            <span>Pilih Titik R1</span>
          </button>
          <button
            type="button"
            onClick={() => onRequestPickRuler(2)}
            className="min-h-[44px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] flex items-center justify-center gap-1.5 font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF]"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
            <span>Pilih Titik R2</span>
          </button>
        </div>
      </section>

      {/* 03. Kalkulator Episenter, Gelombang P-S, PGA, MMI & Matriks Multi-Stasiun */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
          <Compass className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
          <span>Kalkulator Gelombang P–S, PGA &amp; Intensitas</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Lon Stasiun / Posko</span>
            <input
              type="number"
              step="0.01"
              value={stationCoord.lon}
              onChange={(e) => setStationCoord((s) => ({ ...s, lon: Number(e.target.value) }))}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Lat Stasiun / Posko</span>
            <input
              type="number"
              step="0.01"
              value={stationCoord.lat}
              onChange={(e) => setStationCoord((s) => ({ ...s, lat: Number(e.target.value) }))}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
        </div>

        {targetEq && seisCalc ? (
          <div className="flex flex-col gap-3">
            <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
              Event acuan: <span className="font-semibold text-[#111827] dark:text-[#E6EDF3]">M {targetEq.mag.toFixed(1)}</span> ·{' '}
              {targetEq.place} ({targetEq.depth} km)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Jarak Episenter</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold">
                  {seisCalc.epiKm.toFixed(1)} km ({seisCalc.degDist.toFixed(2)}°)
                </div>
              </div>
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Back-Azimuth</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold">
                  {seisCalc.backAz}°
                </div>
              </div>
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Estimasi tS − tP</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                  {seisCalc.tsMinusTp.toFixed(1)} s
                </div>
              </div>
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">PGA (Fukushima)</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#15803D] dark:text-emerald-400">
                  {seisCalc.pgaGal.toFixed(1)} gal
                </div>
              </div>
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Estimasi MMI</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#B91C1C] dark:text-red-400">
                  MMI {seisCalc.mmiClamped}
                </div>
              </div>
            </div>

            {stationArrivals.length > 0 && (
              <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded overflow-hidden bg-[#ECEDE8] dark:bg-[#10151B]">
                <div className="px-3 py-2 border-b border-[#CBD2D9] dark:border-[#2B3544] text-[11px] font-semibold text-[#4B5563] dark:text-[#8B949E]">
                  Estimasi Waktu Tiba Gelombang pada Stasiun Terdaftar ({stationArrivals.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[#4B5563] dark:text-[#8B949E] border-b border-[#CBD2D9] dark:border-[#2B3544]">
                      <tr>
                        <th className="py-1.5 px-3 font-medium">Stasiun</th>
                        <th className="py-1.5 px-2 font-medium">Jarak</th>
                        <th className="py-1.5 px-2 font-medium">Az</th>
                        <th className="py-1.5 px-2 font-medium">tP / tS</th>
                        <th className="py-1.5 px-2 font-medium">tS − tP</th>
                        <th className="py-1.5 px-3 font-medium">PGA / MMI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#CBD2D9]/60 dark:divide-[#2B3544]/60 font-mono tabular-nums">
                      {stationArrivals.map((row) => (
                        <tr
                          key={row.station.id}
                          onClick={() => {
                            setStationCoord({ lon: row.station.lon, lat: row.station.lat });
                            onFocusCoord?.(row.station.lon, row.station.lat);
                          }}
                          className="cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <td className="py-1.5 px-3 font-sans font-semibold text-[#111827] dark:text-[#E6EDF3]">
                            {row.station.name}
                          </td>
                          <td className="py-1.5 px-2">{row.epiKm.toFixed(0)} km</td>
                          <td className="py-1.5 px-2">{row.backAz}°</td>
                          <td className="py-1.5 px-2">
                            {row.tp.toFixed(1)}s / {row.ts.toFixed(1)}s
                          </td>
                          <td className="py-1.5 px-2 text-[#1E40AF] dark:text-blue-400 font-semibold">
                            {row.tsMinusTp.toFixed(1)} s
                          </td>
                          <td className="py-1.5 px-3 text-[#B91C1C] dark:text-red-400">
                            {row.pgaGal.toFixed(1)} gal · MMI {row.mmiClamped}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
            Pilih event gempa pada peta untuk menghitung jarak, PGA, dan waktu tempuh P–S.
          </div>
        )}
      </section>

      {/* 04. Statistik Seismisitas & b-value Gutenberg-Richter */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            Analisis Gutenberg–Richter (b-value)
          </div>
          <div className="text-xs font-mono tabular-nums text-[#1E40AF] dark:text-blue-400">
            {grStats.bValue !== null
              ? `b = ${grStats.bValue.toFixed(2)} ± ${(grStats.sigmaB ?? 0).toFixed(2)} (Mc ${grStats.mc.toFixed(1)})`
              : `N = ${grStats.count} event`}
          </div>
        </div>

        {grStats.bins.length > 0 ? (() => {
          const maxC = grStats.bins.reduce((m, x) => Math.max(m, x.count), 1);
          return (
          <div className="w-full overflow-x-auto">
            <div className="flex items-end gap-1.5 h-24 pt-2 border-b border-[#CBD2D9] dark:border-[#2B3544]">
              {grStats.bins.map((b) => {
                const pct = Math.max(8, Math.round((b.count / maxC) * 100));
                return (
                  <div
                    key={b.magBin}
                    className="flex-1 min-w-[28px] flex flex-col items-center justify-end h-full gap-1"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
                      {b.count}
                    </span>
                    <div
                      className="w-full rounded-t-sm bg-[#1E40AF] dark:bg-blue-500"
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 pt-1">
              {grStats.bins.map((b) => (
                <div
                  key={`lbl-${b.magBin}`}
                  className="flex-1 min-w-[28px] text-center text-[10px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]"
                >
                  M{b.magBin.toFixed(1)}
                </div>
              ))}
            </div>
          </div>
          );
        })() : (
          <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
            Minimal 5 event seismisitas diperlukan untuk estimasi b-value Aki (1965).
          </div>
        )}
      </section>

      {/* 05. Parameter Sumber & Estimasi Rupture Wells & Coppersmith (1994) */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <Activity className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <span>Estimasi Dimensi Rupture &amp; Energi (Wells &amp; Coppersmith)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">
              Magnitudo Mw (kosongkan = ikut event acuan)
            </span>
            <input
              type="number"
              step="0.1"
              min={3}
              max={9.5}
              placeholder={targetEq ? targetEq.mag.toFixed(1) : '6.5'}
              value={wcMagOverride}
              onChange={(e) => setWcMagOverride(e.target.value)}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Mekanisme Sesar</span>
            <select
              value={wcFaultType}
              onChange={(e) => setWcFaultType(e.target.value as FaultSlipType)}
              className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
            >
              <option value="all">Umum (All Fault Types)</option>
              <option value="ss">Sesar Geser (Strike-Slip)</option>
              <option value="reverse">Sesar Naik / Subduksi (Reverse)</option>
              <option value="normal">Sesar Turun (Normal)</option>
            </select>
          </label>
        </div>

        {sourceParams && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Panjang Rupture (L)</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                {sourceParams.lengthKm.toFixed(1)} km
              </div>
            </div>
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Lebar Bidang (W)</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold">
                {sourceParams.widthKm.toFixed(1)} km
              </div>
            </div>
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Luas Bidang (A)</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold">
                {sourceParams.areaKm2.toFixed(0)} km²
              </div>
            </div>
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Slip Maks (MD)</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#B91C1C] dark:text-red-400">
                {sourceParams.maxDispM.toFixed(2)} m
              </div>
            </div>
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Momen M₀</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold">
                {sourceParams.m0.toExponential(2)} N·m
              </div>
            </div>
            <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Energi Eₛ</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold">
                {sourceParams.ktTnt >= 1000
                  ? `${(sourceParams.ktTnt / 1000).toFixed(1)} Mt TNT`
                  : `${sourceParams.ktTnt.toFixed(1)} kt TNT`}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 06. Pencari Koordinat, Sesar PuSGeN, Buffer Seismisitas & Ekspor Katalog */}
      <section className="border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <Database className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <span>Pencari Koordinat, Sesar PuSGeN &amp; Ekspor Katalog</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
            {filteredEqs.length} event aktif
          </span>
        </div>

        {/* Go-To Coordinate & DD <-> DMS Converter */}
        <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-2.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[#4B5563] dark:text-[#8B949E]">Bujur / Lon (DD)</span>
              <input
                type="number"
                step="0.001"
                value={gotoLon}
                onChange={(e) => setGotoLon(e.target.value)}
                className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 font-mono tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#4B5563] dark:text-[#8B949E]">Lintang / Lat (DD)</span>
              <input
                type="number"
                step="0.001"
                value={gotoLat}
                onChange={(e) => setGotoLat(e.target.value)}
                className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 font-mono tabular-nums"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!validGoto || !onFocusCoord}
                onClick={() => {
                  if (validGoto && onFocusCoord) {
                    setStationCoord({ lon: parsedGotoLon, lat: parsedGotoLat });
                    onFocusCoord(parsedGotoLon, parsedGotoLat);
                  }
                }}
                className="w-full min-h-[38px] px-3 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                <span>Tuju Lokasi di Peta</span>
              </button>
            </div>
          </div>
          {validGoto && (
            <div className="font-mono text-[11px] text-[#4B5563] dark:text-[#8B949E]">
              DMS: <span className="text-[#1E40AF] dark:text-blue-400">{toDms(parsedGotoLat, 'lat')}</span> ·{' '}
              <span className="text-[#1E40AF] dark:text-blue-400">{toDms(parsedGotoLon, 'lon')}</span>
            </div>
          )}
        </div>

        {/* PuSGeN Fault Finder */}
        <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-2 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#4B5563] dark:text-[#8B949E] flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
              <span>Cari Segmen Sesar Aktif &amp; Subduksi PuSGeN (264 segmen)</span>
            </span>
            <input
              type="text"
              value={faultQuery}
              onChange={(e) => setFaultQuery(e.target.value)}
              placeholder="Ketik nama sesar: mis. Renun, Toru, Lembang, Opak, Palu, Sunda…"
              className="min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>
          {faultMatches.length > 0 && (
            <div className="divide-y divide-[#CBD2D9] dark:divide-[#2B3544] border border-[#CBD2D9] dark:border-[#2B3544] rounded overflow-hidden bg-white dark:bg-[#1B222C]">
              {faultMatches.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    if (onFocusFault) {
                      onFocusFault(f.lon, f.lat);
                    } else {
                      onFocusCoord?.(f.lon, f.lat);
                    }
                  }}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span className="font-semibold text-[#111827] dark:text-[#E6EDF3] truncate">
                    {f.name}
                  </span>
                  <span className="font-mono text-[11px] text-[#1E40AF] dark:text-blue-400 shrink-0">
                    {f.lat.toFixed(2)}°, {f.lon.toFixed(2)}° →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Buffer Radius Seismicity around Survey Position */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#4B5563] dark:text-[#8B949E]">Seismisitas Radius Posko</span>
              <select
                value={bufferKm}
                onChange={(e) => setBufferKm(Number(e.target.value))}
                className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-2 py-1 text-[11px] font-mono"
              >
                <option value={50}>R ≤ 50 km</option>
                <option value={100}>R ≤ 100 km</option>
                <option value={150}>R ≤ 150 km</option>
                <option value={300}>R ≤ 300 km</option>
              </select>
            </div>
            <div className="font-mono text-xs font-semibold text-[#111827] dark:text-[#E6EDF3]">
              {bufferAndCatalogStats.insideCount} event · Max{' '}
              {bufferAndCatalogStats.insideMaxMag > 0
                ? `M ${bufferAndCatalogStats.insideMaxMag.toFixed(1)}`
                : '—'}
            </div>
          </div>

          <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] p-3 flex flex-col gap-1.5">
            <span className="text-[#4B5563] dark:text-[#8B949E]">Klasifikasi Kedalaman Katalog</span>
            <div className="font-mono text-[11px] text-[#111827] dark:text-[#E6EDF3]">
              Dangkal(&lt;60): <strong>{bufferAndCatalogStats.shallow}</strong> · Menengah:{' '}
              <strong>{bufferAndCatalogStats.intermediate}</strong> · Dalam(&gt;300):{' '}
              <strong>{bufferAndCatalogStats.deep}</strong>
            </div>
          </div>
        </div>

        {/* Office Catalog Exports */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredEqs.length === 0}
            onClick={handleExportCatalogCsv}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor Katalog CSV (Excel/Python)</span>
          </button>
          <button
            type="button"
            disabled={filteredEqs.length === 0}
            onClick={handleExportCatalogGeoJson}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor Katalog GeoJSON (QGIS)</span>
          </button>
        </div>
      </section>
    </div>
  );
};
