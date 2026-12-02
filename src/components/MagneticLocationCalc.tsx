import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  Compass,
  Globe,
  LocateFixed,
  Navigation,
  RefreshCw,
  Send,
} from 'lucide-react';
import {
  BMKG_GEOMAGNET_OBSERVATORIES,
  computeGeomagneticAtLocation,
  dateStrToDecimalYear,
  fetchLiveKpIndex,
  findNearestBmkgObservatory,
  formatDegToDmsString,
  type LiveKpResult,
} from '../utils/geomagnetModel';

export interface MeasuredDimComparison {
  declinationDeg: number | null;
  inclinationDeg: number | null;
  protonTotalNt: number | null;
}

interface MagneticLocationCalcProps {
  initialLat: number;
  initialLon: number;
  measuredComparison: MeasuredDimComparison;
  onApplyCoordToDim: (lat: number, lon: number) => void;
}

interface BmkgCalibrationOffset {
  dDeg: string;
  iDeg: string;
  fNt: string;
}

const BMKG_OFFSET_STORAGE_KEY = 'terragms_bmkg_mag_offset_v1';

function loadSavedOffset(): BmkgCalibrationOffset {
  try {
    const raw = localStorage.getItem(BMKG_OFFSET_STORAGE_KEY);
    if (!raw) return { dDeg: '0', iDeg: '0', fNt: '0' };
    const parsed = JSON.parse(raw) as Partial<BmkgCalibrationOffset>;
    return {
      dDeg: typeof parsed.dDeg === 'string' ? parsed.dDeg : '0',
      iDeg: typeof parsed.iDeg === 'string' ? parsed.iDeg : '0',
      fNt: typeof parsed.fNt === 'string' ? parsed.fNt : '0',
    };
  } catch {
    return { dDeg: '0', iDeg: '0', fNt: '0' };
  }
}

function getKpStatusMeta(kp: number): {
  label: string;
  advice: string;
  toneCls: string;
  fill: string;
} {
  if (kp >= 5) {
    return {
      label: `Badai Geomagnetik (G${Math.min(5, Math.floor(kp - 4))})`,
      advice:
        'Medan magnet terganggu kuat. Pengukuran absolut DI-flux sebaiknya ditunda atau dikoreksi ketat terhadap variometer.',
      toneCls:
        'border-[#B91C1C]/40 bg-[#B91C1C]/10 text-[#B91C1C] dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300',
      fill: '#DC2626',
    };
  }
  if (kp >= 3.5) {
    return {
      label: 'Aktif / Unsettled',
      advice:
        'Variasi harian sedang meningkat. Catat jam UTC seteliti mungkin pada setiap pembacaan Deklinasi & Inklinasi.',
      toneCls:
        'border-[#B45309]/40 bg-[#B45309]/10 text-[#B45309] dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300',
      fill: '#D97706',
    };
  }
  return {
    label: 'Tenang (Quiet)',
    advice: 'Kondisi geomagnetik stabil dan sangat baik untuk pengamatan absolut teodolite DI-flux.',
    toneCls:
      'border-[#15803D]/40 bg-[#15803D]/10 text-[#15803D] dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300',
    fill: '#16A34A',
  };
}

export const MagneticLocationCalc: React.FC<MagneticLocationCalcProps> = ({
  initialLat,
  initialLon,
  measuredComparison,
  onApplyCoordToDim,
}) => {
  const [latInput, setLatInput] = useState<string>(() =>
    Number.isFinite(initialLat) ? initialLat.toFixed(5) : '3.59520'
  );
  const [lonInput, setLonInput] = useState<string>(() =>
    Number.isFinite(initialLon) ? initialLon.toFixed(5) : '98.67220'
  );
  const [elevInput, setElevInput] = useState<string>('25');
  const [dateInput, setDateInput] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [bmkgOffset, setBmkgOffset] = useState<BmkgCalibrationOffset>(loadSavedOffset);

  const [kpData, setKpData] = useState<LiveKpResult | null>(null);
  const [kpLoading, setKpLoading] = useState(false);
  const [kpError, setKpError] = useState<string | null>(null);

  // Compass Azimuth correction tool
  const [compassBearingInput, setCompassBearingInput] = useState<string>('90');
  const [trueBearingInput, setTrueBearingInput] = useState<string>('90');

  // Quick DMS <-> Decimal converter
  const [convDeg, setConvDeg] = useState<string>('0');
  const [convMin, setConvMin] = useState<string>('25');
  const [convSec, setConvSec] = useState<string>('0');
  const [convDecimal, setConvDecimal] = useState<string>('0.4167');

  useEffect(() => {
    try {
      localStorage.setItem(BMKG_OFFSET_STORAGE_KEY, JSON.stringify(bmkgOffset));
    } catch {
      // ignore storage errors
    }
  }, [bmkgOffset]);

  const loadKp = useCallback(async () => {
    setKpLoading(true);
    setKpError(null);
    try {
      const data = await fetchLiveKpIndex();
      setKpData(data);
    } catch (err) {
      setKpError(err instanceof Error ? err.message : 'Gagal memuat indeks Kp live');
    } finally {
      setKpLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKp();
  }, [loadKp]);

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS tidak tersedia pada perangkat/browser ini.');
      return;
    }
    setGpsLoading(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatInput(pos.coords.latitude.toFixed(5));
        setLonInput(pos.coords.longitude.toFixed(5));
        if (pos.coords.altitude !== null && Number.isFinite(pos.coords.altitude)) {
          setElevInput(String(Math.round(pos.coords.altitude)));
        }
        setGpsLoading(false);
        setGpsStatus(
          `GPS berhasil diambil (akurasi ±${Math.round(pos.coords.accuracy || 0)} m).`
        );
      },
      () => {
        setGpsLoading(false);
        setGpsStatus('Gagal mengambil lokasi GPS. Pastikan izin lokasi & GPS HP aktif.');
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const parsedCoords = useMemo(() => {
    const lat = Number(latInput);
    const lon = Number(lonInput);
    const elev = Number(elevInput);
    const valid =
      latInput.trim() !== '' &&
      lonInput.trim() !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180;
    const decYear = dateStrToDecimalYear(dateInput);
    return {
      valid,
      lat: valid ? lat : 0,
      lon: valid ? lon : 107,
      elevM: Number.isFinite(elev) ? elev : 0,
      decYear,
    };
  }, [latInput, lonInput, elevInput, dateInput]);

  const field = useMemo(() => {
    if (!parsedCoords.valid) return null;
    return computeGeomagneticAtLocation(
      parsedCoords.lat,
      parsedCoords.lon,
      parsedCoords.elevM,
      parsedCoords.decYear
    );
  }, [parsedCoords]);

  const calibratedField = useMemo(() => {
    if (!field) return null;
    const offD = Number(bmkgOffset.dDeg) || 0;
    const offI = Number(bmkgOffset.iDeg) || 0;
    const offF = Number(bmkgOffset.fNt) || 0;
    const dCal = Number((field.declination + offD).toFixed(3));
    const iCal = Number((field.inclination + offI).toFixed(3));
    const fCal = Number((field.f + offF).toFixed(1));
    const iRad = (iCal * Math.PI) / 180;
    const dRad = (dCal * Math.PI) / 180;
    const hCal = fCal * Math.cos(iRad);
    const zCal = fCal * Math.sin(iRad);
    const xCal = hCal * Math.cos(dRad);
    const yCal = hCal * Math.sin(dRad);
    return {
      declination: dCal,
      inclination: iCal,
      f: fCal,
      h: Number(hCal.toFixed(1)),
      z: Number(zCal.toFixed(1)),
      x: Number(xCal.toFixed(1)),
      y: Number(yCal.toFixed(1)),
      hasOffset: offD !== 0 || offI !== 0 || offF !== 0,
    };
  }, [field, bmkgOffset]);

  const nearestObs = useMemo(() => {
    if (!parsedCoords.valid) return null;
    return findNearestBmkgObservatory(parsedCoords.lat, parsedCoords.lon, parsedCoords.decYear);
  }, [parsedCoords]);

  const allObsFields = useMemo(() => {
    return BMKG_GEOMAGNET_OBSERVATORIES.map((obs) => ({
      obs,
      field: computeGeomagneticAtLocation(obs.lat, obs.lon, obs.elevM, parsedCoords.decYear),
    }));
  }, [parsedCoords.decYear]);

  const activeDeclination = calibratedField?.declination ?? field?.declination ?? 0;

  const trueFromCompass = useMemo(() => {
    const raw = Number(compassBearingInput);
    if (!Number.isFinite(raw)) return null;
    return (((raw + activeDeclination) % 360) + 360) % 360;
  }, [compassBearingInput, activeDeclination]);

  const compassFromTrue = useMemo(() => {
    const raw = Number(trueBearingInput);
    if (!Number.isFinite(raw)) return null;
    return (((raw - activeDeclination) % 360) + 360) % 360;
  }, [trueBearingInput, activeDeclination]);

  const handleDmsChange = (nextD: string, nextM: string, nextS: string) => {
    setConvDeg(nextD);
    setConvMin(nextM);
    setConvSec(nextS);
    const d = Number(nextD) || 0;
    const m = Number(nextM) || 0;
    const s = Number(nextS) || 0;
    const sign = d < 0 ? -1 : 1;
    const val = sign * (Math.abs(d) + Math.abs(m) / 60 + Math.abs(s) / 3600);
    setConvDecimal(val.toFixed(5));
  };

  const handleDecimalChange = (raw: string) => {
    setConvDecimal(raw);
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    const sign = v < 0 ? -1 : 1;
    const abs = Math.abs(v);
    const d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    let m = Math.floor(mFloat);
    let s = Number(((mFloat - m) * 60).toFixed(1));
    if (s >= 60) {
      s = 0;
      m += 1;
    }
    setConvDeg(String(sign * d));
    setConvMin(String(m));
    setConvSec(String(s));
  };

  const inputCls =
    'w-full min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] px-2.5 py-1.5 font-mono tabular-nums text-xs sm:text-sm text-[#111827] dark:text-[#E6EDF3] focus:outline-none focus:border-[#1E40AF] dark:focus:border-blue-400';

  const latestKpMeta = kpData ? getKpStatusMeta(kpData.latestKp) : null;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* 01. Lokasi GPS & Waktu Epoch */}
      <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold tracking-tight">
              Kalkulator Medan Magnet Lokasi &amp; Referensi BMKG
            </h2>
            <p className="text-xs text-[#4B5563] dark:text-[#8B949E] mt-0.5">
              Hitung Deklinasi (D), Inklinasi (I), Intensitas Total (F), serta komponen H, Z, X, Y pada koordinat GPS saat ini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCaptureGps}
              disabled={gpsLoading}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <LocateFixed className="w-4 h-4" />
              <span>{gpsLoading ? 'Mengambil GPS...' : 'Ambil GPS Saat Ini'}</span>
            </button>
            <button
              type="button"
              disabled={!parsedCoords.valid}
              onClick={() => onApplyCoordToDim(parsedCoords.lat, parsedCoords.lon)}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] hover:border-[#1E40AF] disabled:opacity-50 px-3 py-2 text-xs font-semibold transition-colors"
            >
              <Send className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
              <span>Kirim ke Form DIM</span>
            </button>
          </div>
        </div>

        {gpsStatus && (
          <div className="rounded border border-[#1E40AF]/40 bg-[#1E40AF]/10 dark:border-blue-400/40 dark:bg-blue-500/15 px-3 py-2 text-xs text-[#1E40AF] dark:text-blue-300">
            {gpsStatus}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Latitude (° LU+/LS-)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              placeholder="3.59520"
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Longitude (° BT+/BB-)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              placeholder="98.67220"
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Elevasi (m dpl)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={elevInput}
              onChange={(e) => setElevInput(e.target.value)}
              placeholder="25"
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Tanggal (Epoch {parsedCoords.decYear.toFixed(3)})
            </span>
            <input
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>

        {/* Preset cepat observatorium BMKG */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-[#4B5563] dark:text-[#8B949E] mr-1">
            Stasiun BMKG:
          </span>
          {BMKG_GEOMAGNET_OBSERVATORIES.map((obs) => (
            <button
              key={obs.code}
              type="button"
              onClick={() => {
                setLatInput(obs.lat.toFixed(4));
                setLonInput(obs.lon.toFixed(4));
                setElevInput(String(obs.elevM));
                setGpsStatus(`Koordinat disetel ke ${obs.name} (${obs.code}).`);
              }}
              className="min-h-[30px] px-2.5 py-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] hover:border-[#1E40AF] text-[11px] font-medium transition-colors"
            >
              {obs.code} · {obs.city.split(',')[0]}
            </button>
          ))}
        </div>
      </section>

      {/* 02. Hasil Deklinasi (D), Inklinasi (I), Intensitas Total (F) */}
      {field && calibratedField ? (
        <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
              <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
                Parameter Medan Magnet Lokasi ({calibratedField.hasOffset ? 'Terkalibrasi BMKG + WMM2025' : 'Referensi WMM2025–2030'})
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[#4B5563] dark:text-[#8B949E]">
              Epoch {field.decimalYear.toFixed(3)}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded border border-[#1E40AF]/30 dark:border-blue-500/30 bg-[#1E40AF]/5 dark:bg-blue-500/10 p-3.5">
              <div className="text-xs font-semibold text-[#4B5563] dark:text-[#8B949E]">
                Deklinasi (D)
              </div>
              <div className="font-mono tabular-nums text-2xl font-bold text-[#1E40AF] dark:text-blue-400 mt-1">
                {calibratedField.declination >= 0 ? '+' : ''}
                {calibratedField.declination.toFixed(2)}°
              </div>
              <div className="font-mono tabular-nums text-xs text-[#111827] dark:text-[#E6EDF3] mt-0.5">
                {formatDegToDmsString(calibratedField.declination, 'Timur (E)', 'Barat (W)')}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E] mt-1">
                Variasi sekuler: {field.svDeclination >= 0 ? '+' : ''}
                {field.svDeclination.toFixed(3)}°/thn
              </div>
            </div>

            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-3.5">
              <div className="text-xs font-semibold text-[#4B5563] dark:text-[#8B949E]">
                Inklinasi (I)
              </div>
              <div className="font-mono tabular-nums text-2xl font-bold text-[#111827] dark:text-[#E6EDF3] mt-1">
                {calibratedField.inclination >= 0 ? '+' : ''}
                {calibratedField.inclination.toFixed(2)}°
              </div>
              <div className="font-mono tabular-nums text-xs text-[#111827] dark:text-[#E6EDF3] mt-0.5">
                {formatDegToDmsString(calibratedField.inclination, 'Down (+)', 'Up (-)')}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E] mt-1">
                Variasi sekuler: {field.svInclination >= 0 ? '+' : ''}
                {field.svInclination.toFixed(3)}°/thn
              </div>
            </div>

            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-3.5">
              <div className="text-xs font-semibold text-[#4B5563] dark:text-[#8B949E]">
                Intensitas Total (F)
              </div>
              <div className="font-mono tabular-nums text-2xl font-bold text-[#111827] dark:text-[#E6EDF3] mt-1">
                {calibratedField.f.toLocaleString('en-US', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}{' '}
                <span className="text-sm font-semibold">nT</span>
              </div>
              <div className="font-mono tabular-nums text-xs text-[#4B5563] dark:text-[#8B949E] mt-0.5">
                Proton Magnetometer Reference
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#4B5563] dark:text-[#8B949E] mt-1">
                Variasi sekuler: {field.svF >= 0 ? '+' : ''}
                {field.svF.toFixed(1)} nT/thn
              </div>
            </div>
          </div>

          {/* Komponen Vektor H, Z, X, Y */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { label: 'Horizontal (H)', val: calibratedField.h },
              { label: 'Vertikal (Z)', val: calibratedField.z },
              { label: 'Utara (X)', val: calibratedField.x },
              { label: 'Timur (Y)', val: calibratedField.y },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-3 py-2"
              >
                <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">{item.label}</div>
                <div className="font-mono tabular-nums text-sm font-bold mt-0.5">
                  {item.val.toFixed(1)} nT
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="rounded border border-[#B91C1C]/40 bg-[#B91C1C]/10 px-4 py-3 text-xs text-[#B91C1C] dark:text-red-300">
          Masukkan koordinat Latitude (-90 sampai 90) dan Longitude (-180 sampai 180) yang valid.
        </div>
      )}

      {/* 03. Integrasi Referensi BMKG & Kalibrasi Epoch Lokal */}
      <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
            Referensi Stasiun Geomagnetik BMKG &amp; Kalibrasi Regional
          </h3>
          {nearestObs && (
            <span className="text-xs font-mono text-[#1E40AF] dark:text-blue-400">
              Terdekat: {nearestObs.observatory.code} ({nearestObs.distanceKm.toFixed(1)} km · {nearestObs.bearingFromStationDeg}°)
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-[#4B5563] dark:text-[#8B949E]">
          Perhitungan dasar menggunakan model harmonik global <strong>WMM2025–2030</strong>. Karena layanan{' '}
          <em>Kalkulator Magnet Bumi &amp; Epoch BMKG</em> (<span className="font-mono">bmkg.go.id</span>) tidak menyediakan API JSON terbuka untuk publik, Anda dapat memasukkan nilai koreksi/anomali regional dari buku Epoch atau stasiun BMKG terdekat di bawah ini untuk kalibrasi lokal:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Koreksi Regional ΔD (°)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={bmkgOffset.dDeg}
              onChange={(e) => setBmkgOffset((p) => ({ ...p, dDeg: e.target.value }))}
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Koreksi Regional ΔI (°)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={bmkgOffset.iDeg}
              onChange={(e) => setBmkgOffset((p) => ({ ...p, iDeg: e.target.value }))}
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#8B949E]">
              Koreksi Regional ΔF (nT)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={bmkgOffset.fNt}
              onChange={(e) => setBmkgOffset((p) => ({ ...p, fNt: e.target.value }))}
              className={inputCls}
            />
          </label>
        </div>

        {/* Perbandingan langsung dengan Form Pengamatan DIM */}
        {(measuredComparison.declinationDeg !== null ||
          measuredComparison.inclinationDeg !== null ||
          measuredComparison.protonTotalNt !== null) &&
          calibratedField && (
            <div className="rounded border border-[#1E40AF]/30 bg-[#1E40AF]/5 dark:bg-blue-500/10 p-3 space-y-2">
              <div className="text-xs font-bold text-[#1E40AF] dark:text-blue-300">
                Perbandingan Pengukuran Form DIM vs Referensi Lokasi
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Deklinasi Ukur: </span>
                  {measuredComparison.declinationDeg !== null ? (
                    <>
                      <strong>{measuredComparison.declinationDeg.toFixed(3)}°</strong> (Δ{' '}
                      {(measuredComparison.declinationDeg - calibratedField.declination).toFixed(3)}°)
                    </>
                  ) : (
                    '-'
                  )}
                </div>
                <div>
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Inklinasi Rata2: </span>
                  {measuredComparison.inclinationDeg !== null ? (
                    <>
                      <strong>{measuredComparison.inclinationDeg.toFixed(3)}°</strong> (Δ{' '}
                      {(measuredComparison.inclinationDeg - calibratedField.inclination).toFixed(3)}°)
                    </>
                  ) : (
                    '-'
                  )}
                </div>
                <div>
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Proton F Ukur: </span>
                  {measuredComparison.protonTotalNt !== null ? (
                    <>
                      <strong>{measuredComparison.protonTotalNt.toFixed(1)} nT</strong> (Δ{' '}
                      {(measuredComparison.protonTotalNt - calibratedField.f).toFixed(1)} nT)
                    </>
                  ) : (
                    '-'
                  )}
                </div>
              </div>
            </div>
          )}

        {/* Tabel Observatorium BMKG */}
        <div className="overflow-x-auto border border-[#CBD2D9] dark:border-[#2B3544] rounded">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]">
              <tr>
                <th className="py-2 px-3 font-semibold">Observatorium BMKG</th>
                <th className="py-2 px-3 font-semibold">Koordinat</th>
                <th className="py-2 px-3 font-semibold text-right">D (°)</th>
                <th className="py-2 px-3 font-semibold text-right">I (°)</th>
                <th className="py-2 px-3 font-semibold text-right">F (nT)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#CBD2D9]/60 dark:divide-[#2B3544]/60">
              {allObsFields.map(({ obs, field: fObs }) => {
                const isNearest = nearestObs?.observatory.code === obs.code;
                return (
                  <tr
                    key={obs.code}
                    className={
                      isNearest ? 'bg-[#1E40AF]/5 dark:bg-blue-500/10 font-semibold' : ''
                    }
                  >
                    <td className="py-2 px-3">
                      <span className="font-mono font-bold text-[#1E40AF] dark:text-blue-400 mr-1.5">
                        {obs.code}
                      </span>
                      <span>{obs.city}</span>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
                      {obs.lat.toFixed(3)}°, {obs.lon.toFixed(3)}°
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {fObs.declination >= 0 ? '+' : ''}
                      {fObs.declination.toFixed(2)}°
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {fObs.inclination >= 0 ? '+' : ''}
                      {fObs.inclination.toFixed(2)}°
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {fObs.f.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 04. Indeks Aktivitas Geomagnetik Live (Kp Index) */}
      <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
              Kondisi Gangguan Medan Magnet Real-Time (Indeks Kp)
            </h3>
          </div>
          <button
            type="button"
            onClick={loadKp}
            disabled={kpLoading}
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] hover:border-[#1E40AF] text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${kpLoading ? 'animate-spin' : ''}`} />
            <span>Perbarui Kp</span>
          </button>
        </div>

        {kpData && latestKpMeta ? (
          <div className="space-y-3">
            <div className={`rounded border px-3 py-2.5 text-xs ${latestKpMeta.toneCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span>
                  Kp Terkini: {kpData.latestKp.toFixed(2)} — {latestKpMeta.label}
                </span>
                <span className="font-mono font-normal">
                  {kpData.latestTime.slice(0, 16)} UTC
                </span>
              </div>
              <p className="mt-1 opacity-95">{latestKpMeta.advice}</p>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 600 110"
                className="w-full min-w-[460px] h-28"
                role="img"
                aria-label="Grafik Indeks Kp Geomagnetik 36 jam terakhir"
              >
                <line x1="0" y1="84" x2="600" y2="84" stroke="#CBD2D9" strokeWidth="1" />
                {kpData.entries.map((e, idx) => {
                  const colW = 600 / kpData.entries.length;
                  const barW = Math.max(18, colW - 10);
                  const x = idx * colW + (colW - barW) / 2;
                  const clamped = Math.min(9, Math.max(0.2, e.kp));
                  const barH = (clamped / 9) * 70;
                  const y = 84 - barH;
                  const meta = getKpStatusMeta(e.kp);
                  return (
                    <g key={e.timeTag}>
                      <rect x={x} y={y} width={barW} height={barH} rx="2" fill={meta.fill} />
                      <text
                        x={x + barW / 2}
                        y={Math.max(11, y - 3)}
                        textAnchor="middle"
                        fontSize="10"
                        className="fill-[#111827] dark:fill-[#E6EDF3] font-mono"
                      >
                        {e.kp.toFixed(1)}
                      </text>
                      <text
                        x={x + barW / 2}
                        y="100"
                        textAnchor="middle"
                        fontSize="9"
                        className="fill-[#4B5563] dark:fill-[#8B949E] font-mono"
                      >
                        {e.timeTag.slice(11, 16)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        ) : kpError ? (
          <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
            Data indeks Kp live belum termuat ({kpError}). Perhitungan D, I, F lokal tetap berjalan offline.
          </div>
        ) : (
          <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
            Memuat indeks aktivitas geomagnetik...
          </div>
        )}
      </section>

      {/* 05. Alat Bantu Tambahan: Koreksi Utara Sejati & Konverter DMS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
              Koreksi Utara Kompas ↔ Utara Sejati
            </h3>
          </div>
          <p className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
            Menggunakan Deklinasi aktif:{' '}
            <strong className="font-mono text-[#1E40AF] dark:text-blue-400">
              {activeDeclination >= 0 ? '+' : ''}
              {activeDeclination.toFixed(2)}°
            </strong>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Bearing Kompas Magnetik (°)</span>
              <input
                type="text"
                inputMode="decimal"
                value={compassBearingInput}
                onChange={(e) => setCompassBearingInput(e.target.value)}
                className={inputCls}
              />
              <div className="font-mono tabular-nums text-[11px] text-[#1E40AF] dark:text-blue-400">
                <Navigation className="w-3 h-3 inline mr-1" />
                Utara Sejati: {trueFromCompass !== null ? `${trueFromCompass.toFixed(2)}°` : '-'}
              </div>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Azimuth Utara Sejati (°)</span>
              <input
                type="text"
                inputMode="decimal"
                value={trueBearingInput}
                onChange={(e) => setTrueBearingInput(e.target.value)}
                className={inputCls}
              />
              <div className="font-mono tabular-nums text-[11px] text-[#1E40AF] dark:text-blue-400">
                <Compass className="w-3 h-3 inline mr-1" />
                Arah Kompas: {compassFromTrue !== null ? `${compassFromTrue.toFixed(2)}°` : '-'}
              </div>
            </label>
          </div>
        </section>

        <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
              Konverter Sudut DMS ↔ Derajat Desimal
            </h3>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Deg (°)</span>
              <input
                type="text"
                inputMode="decimal"
                value={convDeg}
                onChange={(e) => handleDmsChange(e.target.value, convMin, convSec)}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Min (&apos;)</span>
              <input
                type="text"
                inputMode="decimal"
                value={convMin}
                onChange={(e) => handleDmsChange(convDeg, e.target.value, convSec)}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Sec (&quot;)</span>
              <input
                type="text"
                inputMode="decimal"
                value={convSec}
                onChange={(e) => handleDmsChange(convDeg, convMin, e.target.value)}
                className={inputCls}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-semibold">Derajat Desimal (°)</span>
            <input
              type="text"
              inputMode="decimal"
              value={convDecimal}
              onChange={(e) => handleDecimalChange(e.target.value)}
              className={inputCls}
            />
          </label>
        </section>
      </div>
    </div>
  );
};
