import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Compass,
  Download,
  FileSpreadsheet,
  History,
  LocateFixed,
  Magnet,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { bearingDeg } from '../utils/geodesy';
import { isNativeAndroidRuntime, saveNativeExportFile } from '../utils/nativeAlertBridge';
import { MagneticLocationCalc } from './MagneticLocationCalc';

interface MagneticDimPanelProps {
  defaultCoord?: { lon: number; lat: number };
}

interface DmsFields {
  deg: string;
  min: string;
  sec: string;
}

interface FixMarkRow {
  id: string;
  mark: 'CR 1' | 'CL 1' | 'CR 2';
  dms: DmsFields;
}

interface DeclinationRow {
  arah: 'WU' | 'ED' | 'WD' | 'EU';
  timeUtc: string;
  dms: DmsFields;
}

interface InclinationRow {
  arah: 'NU' | 'SD' | 'ND' | 'SU';
  timeUtc: string;
  dms: DmsFields;
  protonNt: string;
}

interface MeridianNotes {
  wuEdAvg: string;
  wdEuAvg: string;
  nilaiKecil: string;
  nilaiBesar: string;
  jumlah: string;
  dibagi2: string;
  meridianPertama: string;
  meridianKedua: string;
}

interface DimFormState {
  lokasi: string;
  kabKota: string;
  propinsi: string;
  hari: string;
  tanggal: string;
  observer: string;
  stationLon: string;
  stationLat: string;
  fixedMarkName: string;
  fixedMarkLon: string;
  fixedMarkLat: string;
  fixMarks: FixMarkRow[];
  fixNoteAwal: string;
  fixNotePenutup: string;
  declination: DeclinationRow[];
  inclination: InclinationRow[];
  meridianNotes: MeridianNotes;
}

interface SavedDimSession {
  id: string;
  savedAtUtc: string;
  form: DimFormState;
}

const DIM_STORAGE_KEY = 'terragms_dim_form_v1';
const DIM_HISTORY_KEY = 'terragms_dim_history_v1';

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function emptyDms(): DmsFields {
  return { deg: '', min: '', sec: '' };
}

function getCurrentUtcTimeString(): string {
  return new Date().toISOString().slice(11, 19);
}

function getCurrentUtcDateMeta(): { hari: string; tanggal: string } {
  const now = new Date();
  const hari = INDONESIAN_DAYS[now.getUTCDay()] || '';
  const tanggal = now.toISOString().slice(0, 10);
  return { hari, tanggal };
}

function createInitialFormState(defaultCoord?: { lon: number; lat: number }): DimFormState {
  const { hari, tanggal } = getCurrentUtcDateMeta();
  return {
    lokasi: '',
    kabKota: '',
    propinsi: '',
    hari,
    tanggal,
    observer: '',
    stationLon: defaultCoord ? defaultCoord.lon.toFixed(5) : '',
    stationLat: defaultCoord ? defaultCoord.lat.toFixed(5) : '',
    fixedMarkName: '',
    fixedMarkLon: '',
    fixedMarkLat: '',
    fixMarks: [
      { id: 'fm-cr1', mark: 'CR 1', dms: emptyDms() },
      { id: 'fm-cl1-awal', mark: 'CL 1', dms: emptyDms() },
      { id: 'fm-cr2', mark: 'CR 2', dms: emptyDms() },
      { id: 'fm-cl1-penutup', mark: 'CL 1', dms: emptyDms() },
    ],
    fixNoteAwal: 'Pengukuran Awal',
    fixNotePenutup: 'Pengukuran Penutup',
    declination: [
      { arah: 'WU', timeUtc: '', dms: emptyDms() },
      { arah: 'ED', timeUtc: '', dms: emptyDms() },
      { arah: 'WD', timeUtc: '', dms: emptyDms() },
      { arah: 'EU', timeUtc: '', dms: emptyDms() },
    ],
    inclination: [
      { arah: 'NU', timeUtc: '', dms: emptyDms(), protonNt: '' },
      { arah: 'SD', timeUtc: '', dms: emptyDms(), protonNt: '' },
      { arah: 'ND', timeUtc: '', dms: emptyDms(), protonNt: '' },
      { arah: 'SU', timeUtc: '', dms: emptyDms(), protonNt: '' },
    ],
    meridianNotes: {
      wuEdAvg: '',
      wdEuAvg: '',
      nilaiKecil: '',
      nilaiBesar: '',
      jumlah: '',
      dibagi2: '',
      meridianPertama: '',
      meridianKedua: '',
    },
  };
}

function loadSavedDimForm(defaultCoord?: { lon: number; lat: number }): DimFormState {
  const fallback = createInitialFormState(defaultCoord);
  try {
    const raw = localStorage.getItem(DIM_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DimFormState>;
    return {
      ...fallback,
      ...parsed,
      fixMarks:
        Array.isArray(parsed.fixMarks) && parsed.fixMarks.length === 4
          ? parsed.fixMarks
          : fallback.fixMarks,
      declination:
        Array.isArray(parsed.declination) && parsed.declination.length === 4
          ? parsed.declination
          : fallback.declination,
      inclination:
        Array.isArray(parsed.inclination) && parsed.inclination.length === 4
          ? parsed.inclination
          : fallback.inclination,
      meridianNotes: {
        ...fallback.meridianNotes,
        ...(parsed.meridianNotes || {}),
      },
    };
  } catch {
    return fallback;
  }
}

function loadSavedHistory(): SavedDimSession[] {
  try {
    const raw = localStorage.getItem(DIM_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

function parseDmsToArcsec(dms: DmsFields): number | null {
  const hasAny = dms.deg.trim() !== '' || dms.min.trim() !== '' || dms.sec.trim() !== '';
  if (!hasAny) return null;
  const d = dms.deg.trim() === '' ? 0 : Number(dms.deg);
  const m = dms.min.trim() === '' ? 0 : Number(dms.min);
  const s = dms.sec.trim() === '' ? 0 : Number(dms.sec);
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  const sign = d < 0 ? -1 : 1;
  return sign * (Math.abs(d) * 3600 + Math.abs(m) * 60 + Math.abs(s));
}

interface FormattedDms {
  deg: string;
  min: string;
  sec: string;
}

function formatArcsecToDms(totalArcsec: number | null, wrap360 = false): FormattedDms {
  if (totalArcsec === null || !Number.isFinite(totalArcsec)) {
    return { deg: '-', min: '-', sec: '-' };
  }
  const FULL_CIRCLE = 360 * 3600;
  let val = totalArcsec;
  if (wrap360) {
    val = ((val % FULL_CIRCLE) + FULL_CIRCLE) % FULL_CIRCLE;
  }
  const sign = val < 0 ? '-' : '';
  const absTenths = Math.round(Math.abs(val) * 10);
  let totalWholeSec = Math.floor(absTenths / 10);
  let tenth = absTenths % 10;

  let secWhole = totalWholeSec % 60;
  let totalMin = Math.floor(totalWholeSec / 60);
  let min = totalMin % 60;
  let deg = Math.floor(totalMin / 60);

  if (secWhole === 60) {
    secWhole = 0;
    min += 1;
  }
  if (min === 60) {
    min = 0;
    deg += 1;
  }

  const secStr = tenth === 0 ? String(secWhole).padStart(2, '0') : `${String(secWhole).padStart(2, '0')}.${tenth}`;
  return {
    deg: `${sign}${deg}`,
    min: String(min).padStart(2, '0'),
    sec: secStr,
  };
}

function formatDmsInline(dms: FormattedDms): string {
  if (dms.deg === '-') return '-';
  return `${dms.deg}° ${dms.min}' ${dms.sec}"`;
}

export const MagneticDimPanel: React.FC<MagneticDimPanelProps> = ({ defaultCoord }) => {
  const [magSubTab, setMagSubTab] = useState<'dim' | 'calc'>('dim');
  const [form, setForm] = useState<DimFormState>(() => loadSavedDimForm(defaultCoord));
  const [history, setHistory] = useState<SavedDimSession[]>(loadSavedHistory);
  const [utcNow, setUtcNow] = useState<string>(() => getCurrentUtcTimeString());
  const [utcDateNow, setUtcDateNow] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setUtcNow(now.toISOString().slice(11, 19));
      setUtcDateNow(now.toISOString().slice(0, 10));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(DIM_STORAGE_KEY, JSON.stringify(form));
    } catch {
      // ignore storage quota errors
    }
  }, [form]);

  useEffect(() => {
    try {
      localStorage.setItem(DIM_HISTORY_KEY, JSON.stringify(history));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  // Meridian automatic computation matching BMKG / DI-flux Form Pengamatan DIM
  const meridianCalc = useMemo(() => {
    const wu = parseDmsToArcsec(form.declination[0].dms);
    const ed = parseDmsToArcsec(form.declination[1].dms);
    const wd = parseDmsToArcsec(form.declination[2].dms);
    const eu = parseDmsToArcsec(form.declination[3].dms);

    const wuEdAvgArcsec = wu !== null && ed !== null ? (wu + ed) / 2 : null;
    const wdEuAvgArcsec = wd !== null && eu !== null ? (wd + eu) / 2 : null;

    const bothReady = wuEdAvgArcsec !== null && wdEuAvgArcsec !== null;
    const nilaiKecilArcsec = bothReady ? Math.min(wuEdAvgArcsec, wdEuAvgArcsec) : null;
    const nilaiBesarArcsec = bothReady ? Math.max(wuEdAvgArcsec, wdEuAvgArcsec) : null;
    const jumlahArcsec =
      nilaiKecilArcsec !== null && nilaiBesarArcsec !== null
        ? nilaiKecilArcsec + nilaiBesarArcsec
        : null;
    const dibagi2Arcsec = jumlahArcsec !== null ? jumlahArcsec / 2 : null;

    const DEG_90 = 90 * 3600;
    const meridianPertamaArcsec =
      nilaiKecilArcsec !== null ? nilaiKecilArcsec - DEG_90 : null;
    const meridianKeduaArcsec =
      nilaiKecilArcsec !== null ? nilaiKecilArcsec + DEG_90 : null;

    return {
      wuEdAvgArcsec,
      wdEuAvgArcsec,
      nilaiKecilArcsec,
      nilaiBesarArcsec,
      jumlahArcsec,
      dibagi2Arcsec,
      meridianPertamaArcsec,
      meridianKeduaArcsec,
      wuEdAvgDms: formatArcsecToDms(wuEdAvgArcsec, true),
      wdEuAvgDms: formatArcsecToDms(wdEuAvgArcsec, true),
      nilaiKecilDms: formatArcsecToDms(nilaiKecilArcsec, true),
      nilaiBesarDms: formatArcsecToDms(nilaiBesarArcsec, true),
      jumlahDms: formatArcsecToDms(jumlahArcsec, false),
      dibagi2Dms: formatArcsecToDms(dibagi2Arcsec, true),
      meridianPertamaDms: formatArcsecToDms(meridianPertamaArcsec, true),
      meridianKeduaDms: formatArcsecToDms(meridianKeduaArcsec, true),
    };
  }, [form.declination]);

  // Auxiliary geomagnetic summary (Fix mark average, geodetic azimuth, inclination & proton F/H/Z)
  const fieldSummary = useMemo(() => {
    const fmVals = form.fixMarks
      .map((r) => parseDmsToArcsec(r.dms))
      .filter((v): v is number => v !== null);
    const fixAvgArcsec =
      fmVals.length > 0 ? fmVals.reduce((acc, v) => acc + v, 0) / fmVals.length : null;

    const sLon = Number(form.stationLon);
    const sLat = Number(form.stationLat);
    const fLon = Number(form.fixedMarkLon);
    const fLat = Number(form.fixedMarkLat);
    const hasBothCoords =
      form.stationLon.trim() !== '' &&
      form.stationLat.trim() !== '' &&
      form.fixedMarkLon.trim() !== '' &&
      form.fixedMarkLat.trim() !== '' &&
      Number.isFinite(sLon) &&
      Number.isFinite(sLat) &&
      Number.isFinite(fLon) &&
      Number.isFinite(fLat) &&
      (sLon !== fLon || sLat !== fLat);

    const azimuthTargetDeg = hasBothCoords ? bearingDeg(sLon, sLat, fLon, fLat) : null;

    let estimatedDeclinationArcsec: number | null = null;
    if (
      azimuthTargetDeg !== null &&
      fixAvgArcsec !== null &&
      meridianCalc.dibagi2Arcsec !== null
    ) {
      const trueNorthCircleArcsec = fixAvgArcsec - azimuthTargetDeg * 3600;
      let diff = meridianCalc.dibagi2Arcsec - trueNorthCircleArcsec;
      const FULL = 360 * 3600;
      const HALF = 180 * 3600;
      diff = ((diff % FULL) + FULL) % FULL;
      if (diff > HALF) diff -= FULL;
      estimatedDeclinationArcsec = diff;
    }

    // Inclination average from valid readings (folded to 0..90 deg deviation when needed, or simple mean of absolute dip)
    const incValsDeg = form.inclination
      .map((r) => parseDmsToArcsec(r.dms))
      .filter((v): v is number => v !== null)
      .map((sec) => sec / 3600);

    const incMeanDeg =
      incValsDeg.length > 0
        ? incValsDeg.reduce((a, b) => a + b, 0) / incValsDeg.length
        : null;

    const protonVals = form.inclination
      .map((r) => (r.protonNt.trim() === '' ? NaN : Number(r.protonNt)))
      .filter((v) => Number.isFinite(v));
    const protonAvgNt =
      protonVals.length > 0
        ? protonVals.reduce((a, b) => a + b, 0) / protonVals.length
        : null;

    const rad = incMeanDeg !== null ? (incMeanDeg * Math.PI) / 180 : null;
    const hCompNt =
      protonAvgNt !== null && rad !== null ? protonAvgNt * Math.cos(rad) : null;
    const zCompNt =
      protonAvgNt !== null && rad !== null ? protonAvgNt * Math.sin(rad) : null;

    return {
      fixAvgDms: formatArcsecToDms(fixAvgArcsec, true),
      azimuthTargetDeg,
      estimatedDeclinationDeg:
        estimatedDeclinationArcsec !== null ? estimatedDeclinationArcsec / 3600 : null,
      estimatedDeclinationDms: formatArcsecToDms(estimatedDeclinationArcsec, false),
      incMeanDeg,
      protonAvgNt,
      hCompNt,
      zCompNt,
    };
  }, [
    form.fixMarks,
    form.stationLon,
    form.stationLat,
    form.fixedMarkLon,
    form.fixedMarkLat,
    form.inclination,
    meridianCalc.dibagi2Arcsec,
  ]);

  const handleSaveDeclinationTime = (index: number) => {
    const utc = getCurrentUtcTimeString();
    setForm((prev) => {
      const next = [...prev.declination];
      next[index] = { ...next[index], timeUtc: utc };
      return { ...prev, declination: next };
    });
    setStatusMsg(`Jam UTC ${form.declination[index].arah} disimpan: ${utc} UTC`);
  };

  const handleSaveInclinationTime = (index: number) => {
    const utc = getCurrentUtcTimeString();
    setForm((prev) => {
      const next = [...prev.inclination];
      next[index] = { ...next[index], timeUtc: utc };
      return { ...prev, inclination: next };
    });
    setStatusMsg(`Jam UTC ${form.inclination[index].arah} disimpan: ${utc} UTC`);
  };

  const handleUpdateFixDms = (index: number, key: keyof DmsFields, value: string) => {
    setForm((prev) => {
      const next = [...prev.fixMarks];
      next[index] = { ...next[index], dms: { ...next[index].dms, [key]: value } };
      return { ...prev, fixMarks: next };
    });
  };

  const handleUpdateDeclination = (
    index: number,
    patch: Partial<DeclinationRow> | { dmsKey: keyof DmsFields; dmsVal: string }
  ) => {
    setForm((prev) => {
      const next = [...prev.declination];
      if ('dmsKey' in patch) {
        next[index] = {
          ...next[index],
          dms: { ...next[index].dms, [patch.dmsKey]: patch.dmsVal },
        };
      } else {
        next[index] = { ...next[index], ...patch };
      }
      return { ...prev, declination: next };
    });
  };

  const handleUpdateInclination = (
    index: number,
    patch: Partial<InclinationRow> | { dmsKey: keyof DmsFields; dmsVal: string }
  ) => {
    setForm((prev) => {
      const next = [...prev.inclination];
      if ('dmsKey' in patch) {
        next[index] = {
          ...next[index],
          dms: { ...next[index].dms, [patch.dmsKey]: patch.dmsVal },
        };
      } else {
        next[index] = { ...next[index], ...patch };
      }
      return { ...prev, inclination: next };
    });
  };

  const handleFillGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg('GPS browser/perangkat tidak tersedia.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          stationLat: pos.coords.latitude.toFixed(5),
          stationLon: pos.coords.longitude.toFixed(5),
        }));
        setGpsLoading(false);
        setStatusMsg('Koordinat titik pengukuran berhasil diisi dari GPS.');
      },
      () => {
        setGpsLoading(false);
        setStatusMsg('Gagal memperoleh lokasi GPS. Pastikan izin lokasi aktif.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveSession = () => {
    const snapshot: SavedDimSession = {
      id: `dim-${Date.now()}`,
      savedAtUtc: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
      form: JSON.parse(JSON.stringify(form)) as DimFormState,
    };
    setHistory((prev) => [snapshot, ...prev].slice(0, 30));
    setStatusMsg(`Sesi pengamatan DIM tersimpan (${snapshot.savedAtUtc}).`);
  };

  const handleResetForm = () => {
    setForm(createInitialFormState(defaultCoord));
    setStatusMsg('Form Pengamatan DIM direset.');
  };

  const handleExportCsv = async () => {
    const lines: string[] = [];
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    lines.push('FORM PENGAMATAN DIM');
    lines.push(`Lokasi,${esc(form.lokasi)},Hari,${esc(form.hari)}`);
    lines.push(`Kab / Kotamadya,${esc(form.kabKota)},Tanggal,${esc(form.tanggal)}`);
    lines.push(`Propinsi,${esc(form.propinsi)},Observer,${esc(form.observer)}`);
    lines.push('');
    lines.push('Koordinat Titik Pengukuran');
    lines.push(`Longitude,${esc(form.stationLon)},Latitude,${esc(form.stationLat)}`);
    lines.push('Titik Tetap');
    lines.push(
      `Titik Tetap,${esc(form.fixedMarkName)},Longitude,${esc(form.fixedMarkLon)},Latitude,${esc(form.fixedMarkLat)}`
    );
    lines.push('');
    lines.push('Fix Mark Reading');
    lines.push('Mark,Deg,Min,Sc,Note');
    form.fixMarks.forEach((row, idx) => {
      const note = idx < 2 ? form.fixNoteAwal : form.fixNotePenutup;
      lines.push(
        `${esc(row.mark)},${esc(row.dms.deg)},${esc(row.dms.min)},${esc(row.dms.sec)},${esc(note)}`
      );
    });
    lines.push('');
    lines.push('Pengukuran Deklinasi');
    lines.push('Arah,Time (UTC),Deg,Min,Sec');
    form.declination.forEach((row) => {
      lines.push(
        `${esc(row.arah)},${esc(row.timeUtc ? `${row.timeUtc} UTC` : '')},${esc(row.dms.deg)},${esc(row.dms.min)},${esc(row.dms.sec)}`
      );
    });
    lines.push('');
    lines.push('Nilai Meridian');
    lines.push('Parameter,Deg,Min,Sec,Ket');
    const meridianRows: Array<[string, FormattedDms, string]> = [
      ['Jumlah WU dan ED dibagi 2', meridianCalc.wuEdAvgDms, form.meridianNotes.wuEdAvg],
      ['Jumlah WD dan EU dibagi 2', meridianCalc.wdEuAvgDms, form.meridianNotes.wdEuAvg],
      ['Nilai Kecil', meridianCalc.nilaiKecilDms, form.meridianNotes.nilaiKecil],
      ['Nilai Besar', meridianCalc.nilaiBesarDms, form.meridianNotes.nilaiBesar],
      ['Jumlah', meridianCalc.jumlahDms, form.meridianNotes.jumlah],
      ['Dibagi 2 (meridian)', meridianCalc.dibagi2Dms, form.meridianNotes.dibagi2],
      ['Meridian (pertama)', meridianCalc.meridianPertamaDms, form.meridianNotes.meridianPertama],
      ['Meridian (kedua)', meridianCalc.meridianKeduaDms, form.meridianNotes.meridianKedua],
    ];
    meridianRows.forEach(([label, dms, ket]) => {
      lines.push(`${esc(label)},${esc(dms.deg)},${esc(dms.min)},${esc(dms.sec)},${esc(ket)}`);
    });
    lines.push('');
    lines.push('Pengukuran Inklinasi');
    lines.push('Arah,Time (UTC),Deg,Min,Sec,Proton (nT)');
    form.inclination.forEach((row) => {
      lines.push(
        `${esc(row.arah)},${esc(row.timeUtc ? `${row.timeUtc} UTC` : '')},${esc(row.dms.deg)},${esc(row.dms.min)},${esc(row.dms.sec)},${esc(row.protonNt)}`
      );
    });

    const csvText = lines.join('\n');
    const stamp = (form.tanggal || utcDateNow).replace(/[^0-9-]/g, '');
    const fileName = `form-pengamatan-dim-${stamp || 'terragms'}.csv`;

    if (isNativeAndroidRuntime()) {
      const saved = await saveNativeExportFile(fileName, 'text/csv', csvText, true);
      if (saved.ok) {
        setStatusMsg(`CSV Form DIM tersimpan di ${saved.path || 'Download/TerraGMS/' + fileName}.`);
      } else {
        setStatusMsg(saved.error || 'Gagal menyimpan CSV ke penyimpanan Android.');
      }
      return;
    }

    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`File CSV diunduh (${fileName}).`);
  };

  const handleExportPng = async () => {
    const W = 1240;
    const H = 1754;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';

    // Title
    ctx.font = 'bold 28px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('FORM PENGAMATAN DIM', W / 2, 74);

    // Header metadata
    ctx.textAlign = 'left';
    const leftX = 95;
    const leftColonX = 285;
    const rightX = 685;
    const rightColonX = 815;

    const drawMetaRow = (x: number, cx: number, y: number, label: string, val: string) => {
      ctx.font = 'bold 18px Georgia, serif';
      ctx.fillText(label, x, y);
      ctx.font = '18px Georgia, serif';
      ctx.fillText(`:  ${val || ''}`, cx, y);
    };

    drawMetaRow(leftX, leftColonX, 130, 'Lokasi', form.lokasi);
    drawMetaRow(leftX, leftColonX, 162, 'Kab / Kotamadya', form.kabKota);
    drawMetaRow(leftX, leftColonX, 194, 'Propinsi', form.propinsi);

    drawMetaRow(rightX, rightColonX, 130, 'Hari', form.hari);
    drawMetaRow(rightX, rightColonX, 162, 'Tanggal', form.tanggal);
    drawMetaRow(rightX, rightColonX, 194, 'Observer', form.observer);

    // Coordinates block
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText('Koordinat Titik pengukuran', leftX, 248);
    drawMetaRow(leftX, leftColonX, 280, 'Longitude', form.stationLon);
    drawMetaRow(leftX, leftColonX, 312, 'Latitude', form.stationLat);

    drawMetaRow(leftX, leftColonX, 362, 'Titik Tetap', form.fixedMarkName);
    drawMetaRow(leftX, leftColonX, 394, 'Longitude', form.fixedMarkLon);
    drawMetaRow(leftX, leftColonX, 426, 'Latitude', form.fixedMarkLat);

    const drawGridTable = (
      startX: number,
      startY: number,
      colWidths: number[],
      rowHeight: number,
      headers: string[],
      rows: Array<{ cells: string[]; centerCols?: number[] }>
    ) => {
      const totalW = colWidths.reduce((a, b) => a + b, 0);
      let y = startY;

      // Header row
      ctx.lineWidth = 1.6;
      ctx.strokeRect(startX, y, totalW, rowHeight);
      let cx = startX;
      ctx.font = 'bold 17px Georgia, serif';
      headers.forEach((h, i) => {
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, y);
          ctx.lineTo(cx, y + rowHeight);
          ctx.stroke();
        }
        ctx.textAlign = 'center';
        ctx.fillText(h, cx + colWidths[i] / 2, y + rowHeight * 0.65);
        cx += colWidths[i];
      });
      y += rowHeight;

      ctx.font = '17px "JetBrains Mono", monospace';
      rows.forEach((row) => {
        ctx.strokeRect(startX, y, totalW, rowHeight);
        let rx = startX;
        row.cells.forEach((cell, i) => {
          if (i > 0) {
            ctx.beginPath();
            ctx.moveTo(rx, y);
            ctx.lineTo(rx, y + rowHeight);
            ctx.stroke();
          }
          const isCenter = !row.centerCols || row.centerCols.includes(i);
          ctx.textAlign = isCenter ? 'center' : 'left';
          const textX = isCenter ? rx + colWidths[i] / 2 : rx + 10;
          ctx.fillText(cell || '', textX, y + rowHeight * 0.65);
          rx += colWidths[i];
        });
        y += rowHeight;
      });
      return y;
    };

    // Fix Mark Reading
    ctx.textAlign = 'left';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText('Fix Mark Reading', leftX, 474);
    let nextY = drawGridTable(
      leftX,
      484,
      [180, 175, 175, 175, 345],
      34,
      ['Mark', 'Deg', 'Min', 'Sc', 'Note'],
      form.fixMarks.map((r, idx) => ({
        cells: [
          r.mark,
          r.dms.deg,
          r.dms.min,
          r.dms.sec,
          idx === 0 ? form.fixNoteAwal : idx === 2 ? form.fixNotePenutup : '',
        ],
        centerCols: [0, 1, 2, 3],
      }))
    );

    // Pengukuran Deklinasi
    nextY += 36;
    ctx.textAlign = 'left';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText('Pengukuran Deklinasi', leftX, nextY);
    nextY = drawGridTable(
      leftX,
      nextY + 10,
      [180, 215, 218, 218, 219],
      34,
      ['Arah', 'Time', 'Deg', 'Min', 'Sec'],
      form.declination.map((r) => ({
        cells: [
          r.arah,
          r.timeUtc ? `${r.timeUtc} UTC` : '',
          r.dms.deg,
          r.dms.min,
          r.dms.sec,
        ],
      }))
    );

    // Nilai Meridian
    nextY += 36;
    ctx.textAlign = 'left';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText('Nilai Meridian', leftX, nextY);
    nextY = drawGridTable(
      leftX,
      nextY + 10,
      [350, 175, 175, 175, 175],
      34,
      ['', 'Deg', 'Min', 'Sec', 'Ket'],
      [
        {
          cells: [
            'Jumlah WU dan ED dibagi 2',
            meridianCalc.wuEdAvgDms.deg,
            meridianCalc.wuEdAvgDms.min,
            meridianCalc.wuEdAvgDms.sec,
            form.meridianNotes.wuEdAvg,
          ],
          centerCols: [1, 2, 3],
        },
        {
          cells: [
            'Jumlah WD dan EU dibagi 2',
            meridianCalc.wdEuAvgDms.deg,
            meridianCalc.wdEuAvgDms.min,
            meridianCalc.wdEuAvgDms.sec,
            form.meridianNotes.wdEuAvg,
          ],
          centerCols: [1, 2, 3],
        },
      ]
    );

    nextY = drawGridTable(
      leftX,
      nextY + 18,
      [350, 175, 175, 175, 175],
      34,
      ['', 'Deg', 'Min', 'Sec', 'Ket'],
      [
        {
          cells: [
            'Nilai Kecil',
            meridianCalc.nilaiKecilDms.deg,
            meridianCalc.nilaiKecilDms.min,
            meridianCalc.nilaiKecilDms.sec,
            form.meridianNotes.nilaiKecil,
          ],
          centerCols: [1, 2, 3],
        },
        {
          cells: [
            'Nilai Besar',
            meridianCalc.nilaiBesarDms.deg,
            meridianCalc.nilaiBesarDms.min,
            meridianCalc.nilaiBesarDms.sec,
            form.meridianNotes.nilaiBesar,
          ],
          centerCols: [1, 2, 3],
        },
        {
          cells: [
            'Jumlah',
            meridianCalc.jumlahDms.deg,
            meridianCalc.jumlahDms.min,
            meridianCalc.jumlahDms.sec,
            form.meridianNotes.jumlah,
          ],
          centerCols: [1, 2, 3],
        },
        {
          cells: [
            'Dibagi 2 (meridian)',
            meridianCalc.dibagi2Dms.deg,
            meridianCalc.dibagi2Dms.min,
            meridianCalc.dibagi2Dms.sec,
            form.meridianNotes.dibagi2,
          ],
          centerCols: [1, 2, 3],
        },
      ]
    );

    nextY += 28;
    ctx.textAlign = 'left';
    ctx.font = '16px Georgia, serif';
    ctx.fillText(
      'Ambil nilai kecil dan kurangi dengan 90 derajat (untuk pengukuran inklinasi pertama), dan nilai',
      leftX,
      nextY
    );
    ctx.fillText('kecil ditambah 90 derajat (untuk pengukuran inklinasi kedua)', leftX, nextY + 22);

    nextY = drawGridTable(
      leftX,
      nextY + 32,
      [350, 175, 175, 175, 175],
      34,
      ['', 'Deg', 'Min', 'Sec', 'Ket'],
      [
        {
          cells: [
            'Meridian (pertama)',
            meridianCalc.meridianPertamaDms.deg,
            meridianCalc.meridianPertamaDms.min,
            meridianCalc.meridianPertamaDms.sec,
            form.meridianNotes.meridianPertama,
          ],
          centerCols: [1, 2, 3],
        },
        {
          cells: [
            'Meridian (kedua)',
            meridianCalc.meridianKeduaDms.deg,
            meridianCalc.meridianKeduaDms.min,
            meridianCalc.meridianKeduaDms.sec,
            form.meridianNotes.meridianKedua,
          ],
          centerCols: [1, 2, 3],
        },
      ]
    );

    // Pengukuran Inklinasi
    nextY += 36;
    ctx.textAlign = 'left';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText('Pengukuran Inklinasi', leftX, nextY);
    drawGridTable(
      leftX,
      nextY + 10,
      [150, 200, 165, 165, 165, 205],
      34,
      ['Arah', 'Time', 'Deg', 'Min', 'Sec', 'Proton (nT)'],
      form.inclination.map((r) => ({
        cells: [
          r.arah,
          r.timeUtc ? `${r.timeUtc} UTC` : '',
          r.dms.deg,
          r.dms.min,
          r.dms.sec,
          r.protonNt,
        ],
      }))
    );

    ctx.textAlign = 'right';
    ctx.font = '13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#4B5563';
    ctx.fillText(`TerraGMS MAG Studio · Dicetak ${utcDateNow} ${utcNow} UTC`, W - leftX, H - 36);

    const dataUrl = canvas.toDataURL('image/png');
    const stamp = (form.tanggal || utcDateNow).replace(/[^0-9-]/g, '');
    const fileName = `form-pengamatan-dim-${stamp || 'terragms'}.png`;

    if (isNativeAndroidRuntime()) {
      const saved = await saveNativeExportFile(fileName, 'image/png', dataUrl, false);
      if (saved.ok) {
        setStatusMsg(`PNG Form DIM tersimpan di ${saved.path || 'Pictures/TerraGMS/' + fileName}.`);
      } else {
        setStatusMsg(saved.error || 'Gagal menyimpan PNG ke penyimpanan Android.');
      }
      return;
    }

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
    setStatusMsg(`Gambar PNG Form DIM diunduh (${fileName}).`);
  };

  const cellInputCls =
    'w-full min-h-[38px] px-2 py-1 text-center font-mono tabular-nums text-xs sm:text-sm bg-transparent text-[#111827] dark:text-[#E6EDF3] placeholder:text-[#9CA3AF] dark:placeholder:text-[#6B7280] focus:outline-none focus:bg-[#1E40AF]/5 dark:focus:bg-blue-500/10';

  const metaInputCls =
    'w-full min-h-[36px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] px-2.5 py-1 text-xs sm:text-sm text-[#111827] dark:text-[#E6EDF3] focus:outline-none focus:border-[#1E40AF] dark:focus:border-blue-400';

  const initialCalcLat = Number(form.stationLat) || defaultCoord?.lat || 3.5952;
  const initialCalcLon = Number(form.stationLon) || defaultCoord?.lon || 98.6722;

  return (
    <div className="min-h-full bg-[#F5F6F3] dark:bg-[#141920] text-[#111827] dark:text-[#E6EDF3] flex flex-col">
      {/* Top Sub-Window Switcher (Mirrors Survei Menu Top Bar) */}
      <div className="sticky top-0 z-20 flex items-center gap-2 px-3 sm:px-6 py-2 border-b border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] shrink-0">
        <button
          type="button"
          onClick={() => setMagSubTab('dim')}
          className={`flex-1 sm:flex-none sm:min-w-[200px] min-h-[38px] px-3 rounded text-xs font-semibold border transition-all duration-200 inline-flex items-center justify-center gap-1.5 ${
            magSubTab === 'dim'
              ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
              : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
          }`}
        >
          <Magnet className="w-3.5 h-3.5" />
          <span>Form Pengamatan DIM</span>
        </button>
        <button
          type="button"
          onClick={() => setMagSubTab('calc')}
          className={`flex-1 sm:flex-none sm:min-w-[220px] min-h-[38px] px-3 rounded text-xs font-semibold border transition-all duration-200 inline-flex items-center justify-center gap-1.5 ${
            magSubTab === 'calc'
              ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
              : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E] hover:text-[#111827] dark:hover:text-[#E6EDF3]'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Medan Magnet Lokasi (GPS)</span>
        </button>
      </div>

      {magSubTab === 'calc' ? (
        <div key="mag-calc-view" className="tab-panel-enter px-3 sm:px-6 py-4 sm:py-6">
          <MagneticLocationCalc
            initialLat={initialCalcLat}
            initialLon={initialCalcLon}
            measuredComparison={{
              declinationDeg: fieldSummary.estimatedDeclinationDeg,
              inclinationDeg: fieldSummary.incMeanDeg,
              protonTotalNt: fieldSummary.protonAvgNt,
            }}
            onApplyCoordToDim={(lat, lon) => {
              setForm((prev) => ({
                ...prev,
                stationLat: lat.toFixed(5),
                stationLon: lon.toFixed(5),
              }));
              setMagSubTab('dim');
              setStatusMsg(
                `Koordinat (${lat.toFixed(5)}, ${lon.toFixed(5)}) berhasil diterapkan ke Form Pengamatan DIM.`
              );
            }}
          />
        </div>
      ) : (
      <div key="mag-dim-view" className="tab-panel-enter px-3 sm:px-6 py-4 sm:py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Scientific Header & Action Toolbar */}
        <div className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#1E40AF]/10 dark:bg-blue-500/15 flex items-center justify-center shrink-0">
              <Magnet className="w-5 h-5 text-[#1E40AF] dark:text-blue-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
                  MAG — Pengamatan Absolut Theodolite (DI-Flux / DIM)
                </h1>
              </div>
              <p className="text-xs text-[#4B5563] dark:text-[#8B949E] mt-0.5">
                Formulir digital pengukuran medan magnet bumi absolut (Deklinasi, Nilai Meridian otomatis, dan Inklinasi + Proton).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 py-1.5 font-mono tabular-nums text-xs">
              <Clock className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
              <span className="font-semibold text-[#111827] dark:text-[#E6EDF3]">{utcNow}</span>
              <span className="text-[10px] font-bold text-[#1E40AF] dark:text-blue-400">UTC</span>
            </div>

            <button
              type="button"
              onClick={handleSaveSession}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] hover:border-[#1E40AF] dark:hover:border-blue-400 px-3 py-1.5 text-xs font-semibold transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
              <span>Simpan Sesi</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] hover:border-[#1E40AF] dark:hover:border-blue-400 px-3 py-1.5 text-xs font-semibold transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded bg-[#1E40AF] hover:bg-[#1D4ED8] text-white px-3 py-1.5 text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor PNG</span>
            </button>

            <button
              type="button"
              onClick={handleResetForm}
              title="Reset Form Pengamatan DIM"
              className="inline-flex items-center gap-1 min-h-[38px] rounded border border-[#CBD2D9] dark:border-[#2B3544] hover:border-[#B91C1C] hover:text-[#B91C1C] dark:hover:border-red-400 dark:hover:text-red-400 px-2.5 py-1.5 text-xs font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded border border-[#1E40AF]/40 bg-[#1E40AF]/10 dark:border-blue-400/40 dark:bg-blue-500/15 px-3 py-2 text-xs font-medium text-[#1E40AF] dark:text-blue-300">
            {statusMsg}
          </div>
        )}

        {/* Official Form Sheet Container */}
        <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4 sm:p-6 space-y-6 shadow-sm">
          <div className="text-center border-b border-[#CBD2D9] dark:border-[#2B3544] pb-3">
            <h2 className="font-display text-base sm:text-xl font-bold tracking-wide uppercase">
              FORM PENGAMATAN DIM
            </h2>
          </div>

          {/* Top 2-Column Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
            <div className="space-y-2.5">
              <div className="grid grid-cols-[130px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Lokasi</label>
                <input
                  type="text"
                  value={form.lokasi}
                  onChange={(e) => setForm((p) => ({ ...p, lokasi: e.target.value }))}
                  placeholder="Contoh: Stasiun Geofisika Deli Serdang"
                  className={metaInputCls}
                />
              </div>
              <div className="grid grid-cols-[130px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Kab / Kotamadya</label>
                <input
                  type="text"
                  value={form.kabKota}
                  onChange={(e) => setForm((p) => ({ ...p, kabKota: e.target.value }))}
                  placeholder="Kabupaten / Kota"
                  className={metaInputCls}
                />
              </div>
              <div className="grid grid-cols-[130px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Propinsi</label>
                <input
                  type="text"
                  value={form.propinsi}
                  onChange={(e) => setForm((p) => ({ ...p, propinsi: e.target.value }))}
                  placeholder="Propinsi"
                  className={metaInputCls}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Hari</label>
                <input
                  type="text"
                  value={form.hari}
                  onChange={(e) => setForm((p) => ({ ...p, hari: e.target.value }))}
                  placeholder="Senin / Selasa / ..."
                  className={metaInputCls}
                />
              </div>
              <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Tanggal</label>
                <input
                  type="date"
                  value={form.tanggal}
                  onChange={(e) => setForm((p) => ({ ...p, tanggal: e.target.value }))}
                  className={`${metaInputCls} font-mono tabular-nums`}
                />
              </div>
              <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                <label className="text-xs font-semibold">Observer</label>
                <input
                  type="text"
                  value={form.observer}
                  onChange={(e) => setForm((p) => ({ ...p, observer: e.target.value }))}
                  placeholder="Nama Observer"
                  className={metaInputCls}
                />
              </div>
            </div>
          </div>

          {/* Coordinate Blocks */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8 pt-1">
            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3]/60 dark:bg-[#141920]/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold">Koordinat Titik pengukuran</h3>
                <button
                  type="button"
                  onClick={handleFillGps}
                  disabled={gpsLoading}
                  className="inline-flex items-center gap-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] hover:border-[#1E40AF] px-2 py-1 text-[11px] font-semibold text-[#1E40AF] dark:text-blue-400"
                >
                  <LocateFixed className="w-3 h-3" />
                  <span>{gpsLoading ? 'Mencari GPS...' : 'Ambil GPS'}</span>
                </button>
              </div>
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-xs font-medium">Longitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.stationLon}
                  onChange={(e) => setForm((p) => ({ ...p, stationLon: e.target.value }))}
                  placeholder="98.67220"
                  className={`${metaInputCls} font-mono tabular-nums`}
                />
              </div>
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-xs font-medium">Latitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.stationLat}
                  onChange={(e) => setForm((p) => ({ ...p, stationLat: e.target.value }))}
                  placeholder="3.59520"
                  className={`${metaInputCls} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3]/60 dark:bg-[#141920]/60 p-3 space-y-2">
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-xs font-bold">Titik Tetap</label>
                <input
                  type="text"
                  value={form.fixedMarkName}
                  onChange={(e) => setForm((p) => ({ ...p, fixedMarkName: e.target.value }))}
                  placeholder="Nama / Kode Azimuth Mark"
                  className={metaInputCls}
                />
              </div>
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-xs font-medium">Longitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.fixedMarkLon}
                  onChange={(e) => setForm((p) => ({ ...p, fixedMarkLon: e.target.value }))}
                  placeholder="98.67510"
                  className={`${metaInputCls} font-mono tabular-nums`}
                />
              </div>
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-xs font-medium">Latitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.fixedMarkLat}
                  onChange={(e) => setForm((p) => ({ ...p, fixedMarkLat: e.target.value }))}
                  placeholder="3.59800"
                  className={`${metaInputCls} font-mono tabular-nums`}
                />
              </div>
            </div>
          </div>

          {/* Table 1: Fix Mark Reading */}
          <div className="space-y-1.5">
            <h3 className="text-xs sm:text-sm font-bold">Fix Mark Reading</h3>
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[540px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Mark
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Sc
                    </th>
                    <th className="px-3 py-2 text-left font-bold">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {form.fixMarks.map((row, idx) => (
                    <tr
                      key={row.id}
                      className="border-b last:border-b-0 border-[#111827] dark:border-[#4B5563]"
                    >
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono font-semibold">
                        {row.mark}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${row.mark} Deg`}
                          value={row.dms.deg}
                          onChange={(e) => handleUpdateFixDms(idx, 'deg', e.target.value)}
                          placeholder="0"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${row.mark} Min`}
                          value={row.dms.min}
                          onChange={(e) => handleUpdateFixDms(idx, 'min', e.target.value)}
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${row.mark} Sc`}
                          value={row.dms.sec}
                          onChange={(e) => handleUpdateFixDms(idx, 'sec', e.target.value)}
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                      {idx === 0 && (
                        <td rowSpan={2} className="p-2 align-middle">
                          <input
                            type="text"
                            aria-label="Note Pengukuran Awal"
                            value={form.fixNoteAwal}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, fixNoteAwal: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 text-xs sm:text-sm font-semibold bg-transparent focus:outline-none focus:bg-[#1E40AF]/5"
                          />
                        </td>
                      )}
                      {idx === 2 && (
                        <td rowSpan={2} className="p-2 align-middle">
                          <input
                            type="text"
                            aria-label="Note Pengukuran Penutup"
                            value={form.fixNotePenutup}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, fixNotePenutup: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 text-xs sm:text-sm font-semibold bg-transparent focus:outline-none focus:bg-[#1E40AF]/5"
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 2: Pengukuran Deklinasi */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-bold">Pengukuran Deklinasi</h3>
              <span className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Klik <strong className="text-[#1E40AF] dark:text-blue-400">Save Jam</strong> untuk mencatat waktu UTC saat pembacaan
              </span>
            </div>
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[640px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Arah
                    </th>
                    <th className="w-56 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Time (UTC)
                    </th>
                    <th className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="px-2 py-2 text-center font-bold">Sec</th>
                  </tr>
                </thead>
                <tbody>
                  {form.declination.map((row, idx) => (
                    <tr
                      key={row.arah}
                      className="border-b last:border-b-0 border-[#111827] dark:border-[#4B5563]"
                    >
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono font-bold">
                        {row.arah}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-1.5 py-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={`Time UTC Deklinasi ${row.arah}`}
                            value={row.timeUtc}
                            onChange={(e) =>
                              handleUpdateDeclination(idx, { timeUtc: e.target.value })
                            }
                            placeholder="HH:MM:SS"
                            className="w-[88px] min-h-[34px] px-1.5 text-center font-mono tabular-nums text-xs rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] focus:outline-none focus:border-[#1E40AF]"
                          />
                          <span className="text-[10px] font-mono font-semibold text-[#4B5563] dark:text-[#8B949E]">
                            UTC
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSaveDeclinationTime(idx)}
                            className="ml-auto min-h-[34px] px-2.5 py-1 rounded bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold whitespace-nowrap transition-colors"
                          >
                            Save Jam
                          </button>
                        </div>
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Deklinasi ${row.arah} Deg`}
                          value={row.dms.deg}
                          onChange={(e) =>
                            handleUpdateDeclination(idx, { dmsKey: 'deg', dmsVal: e.target.value })
                          }
                          placeholder="0"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Deklinasi ${row.arah} Min`}
                          value={row.dms.min}
                          onChange={(e) =>
                            handleUpdateDeclination(idx, { dmsKey: 'min', dmsVal: e.target.value })
                          }
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Deklinasi ${row.arah} Sec`}
                          value={row.dms.sec}
                          onChange={(e) =>
                            handleUpdateDeclination(idx, { dmsKey: 'sec', dmsVal: e.target.value })
                          }
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 3: Nilai Meridian */}
          <div className="space-y-3">
            <h3 className="text-xs sm:text-sm font-bold">Nilai Meridian</h3>

            {/* Sub-table 3a */}
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[600px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-64 border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 text-left font-bold" />
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Sec
                    </th>
                    <th className="px-2 py-2 text-center font-bold">Ket</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#111827] dark:border-[#4B5563]">
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 font-medium">
                      Jumlah WU dan ED dibagi 2
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wuEdAvgDms.deg}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wuEdAvgDms.min}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wuEdAvgDms.sec}
                    </td>
                    <td className="p-0">
                      <input
                        type="text"
                        aria-label="Keterangan Jumlah WU dan ED dibagi 2"
                        value={form.meridianNotes.wuEdAvg}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            meridianNotes: { ...p.meridianNotes, wuEdAvg: e.target.value },
                          }))
                        }
                        className={cellInputCls}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 font-medium">
                      Jumlah WD dan EU dibagi 2
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wdEuAvgDms.deg}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wdEuAvgDms.min}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                      {meridianCalc.wdEuAvgDms.sec}
                    </td>
                    <td className="p-0">
                      <input
                        type="text"
                        aria-label="Keterangan Jumlah WD dan EU dibagi 2"
                        value={form.meridianNotes.wdEuAvg}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            meridianNotes: { ...p.meridianNotes, wdEuAvg: e.target.value },
                          }))
                        }
                        className={cellInputCls}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Sub-table 3b */}
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[600px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-64 border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 text-left font-bold" />
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Sec
                    </th>
                    <th className="px-2 py-2 text-center font-bold">Ket</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      {
                        label: 'Nilai Kecil',
                        dms: meridianCalc.nilaiKecilDms,
                        noteKey: 'nilaiKecil' as const,
                      },
                      {
                        label: 'Nilai Besar',
                        dms: meridianCalc.nilaiBesarDms,
                        noteKey: 'nilaiBesar' as const,
                      },
                      {
                        label: 'Jumlah',
                        dms: meridianCalc.jumlahDms,
                        noteKey: 'jumlah' as const,
                      },
                      {
                        label: 'Dibagi 2 (meridian)',
                        dms: meridianCalc.dibagi2Dms,
                        noteKey: 'dibagi2' as const,
                      },
                    ] as const
                  ).map((item) => (
                    <tr
                      key={item.noteKey}
                      className="border-b last:border-b-0 border-[#111827] dark:border-[#4B5563]"
                    >
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 font-medium">
                        {item.label}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                        {item.dms.deg}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                        {item.dms.min}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold">
                        {item.dms.sec}
                      </td>
                      <td className="p-0">
                        <input
                          type="text"
                          aria-label={`Keterangan ${item.label}`}
                          value={form.meridianNotes[item.noteKey]}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              meridianNotes: {
                                ...p.meridianNotes,
                                [item.noteKey]: e.target.value,
                              },
                            }))
                          }
                          className={cellInputCls}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs leading-relaxed text-[#374151] dark:text-[#D1D5DB] pt-1">
              Ambil nilai kecil dan kurangi dengan 90 derajat (untuk pengukuran inklinasi pertama),
              dan nilai kecil ditambah 90 derajat (untuk pengukuran inklinasi kedua)
            </p>

            {/* Sub-table 3c */}
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[600px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-64 border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 text-left font-bold" />
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="w-24 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Sec
                    </th>
                    <th className="px-2 py-2 text-center font-bold">Ket</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#111827] dark:border-[#4B5563]">
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 font-medium">
                      Meridian (pertama)
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianPertamaDms.deg}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianPertamaDms.min}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianPertamaDms.sec}
                    </td>
                    <td className="p-0">
                      <input
                        type="text"
                        aria-label="Keterangan Meridian pertama"
                        value={form.meridianNotes.meridianPertama}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            meridianNotes: { ...p.meridianNotes, meridianPertama: e.target.value },
                          }))
                        }
                        className={cellInputCls}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-3 py-2 font-medium">
                      Meridian (kedua)
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianKeduaDms.deg}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianKeduaDms.min}
                    </td>
                    <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                      {meridianCalc.meridianKeduaDms.sec}
                    </td>
                    <td className="p-0">
                      <input
                        type="text"
                        aria-label="Keterangan Meridian kedua"
                        value={form.meridianNotes.meridianKedua}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            meridianNotes: { ...p.meridianNotes, meridianKedua: e.target.value },
                          }))
                        }
                        className={cellInputCls}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 4: Pengukuran Inklinasi */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-bold">Pengukuran Inklinasi</h3>
              <span className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Klik <strong className="text-[#1E40AF] dark:text-blue-400">Save Jam</strong> untuk mencatat jam UTC saat pembacaan inklinasi
              </span>
            </div>
            <div className="overflow-x-auto border border-[#111827] dark:border-[#4B5563]">
              <table className="w-full min-w-[700px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#ECEDE8] dark:bg-[#10151B] border-b border-[#111827] dark:border-[#4B5563]">
                    <th className="w-20 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Arah
                    </th>
                    <th className="w-56 border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Time (UTC)
                    </th>
                    <th className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Deg
                    </th>
                    <th className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Min
                    </th>
                    <th className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-bold">
                      Sec
                    </th>
                    <th className="w-36 px-2 py-2 text-center font-bold">Proton (nT)</th>
                  </tr>
                </thead>
                <tbody>
                  {form.inclination.map((row, idx) => (
                    <tr
                      key={row.arah}
                      className="border-b last:border-b-0 border-[#111827] dark:border-[#4B5563]"
                    >
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-2 py-2 text-center font-mono font-bold">
                        {row.arah}
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] px-1.5 py-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={`Time UTC Inklinasi ${row.arah}`}
                            value={row.timeUtc}
                            onChange={(e) =>
                              handleUpdateInclination(idx, { timeUtc: e.target.value })
                            }
                            placeholder="HH:MM:SS"
                            className="w-[88px] min-h-[34px] px-1.5 text-center font-mono tabular-nums text-xs rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] focus:outline-none focus:border-[#1E40AF]"
                          />
                          <span className="text-[10px] font-mono font-semibold text-[#4B5563] dark:text-[#8B949E]">
                            UTC
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSaveInclinationTime(idx)}
                            className="ml-auto min-h-[34px] px-2.5 py-1 rounded bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold whitespace-nowrap transition-colors"
                          >
                            Save Jam
                          </button>
                        </div>
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Inklinasi ${row.arah} Deg`}
                          value={row.dms.deg}
                          onChange={(e) =>
                            handleUpdateInclination(idx, { dmsKey: 'deg', dmsVal: e.target.value })
                          }
                          placeholder="0"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Inklinasi ${row.arah} Min`}
                          value={row.dms.min}
                          onChange={(e) =>
                            handleUpdateInclination(idx, { dmsKey: 'min', dmsVal: e.target.value })
                          }
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="border-r border-[#111827] dark:border-[#4B5563] p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Inklinasi ${row.arah} Sec`}
                          value={row.dms.sec}
                          onChange={(e) =>
                            handleUpdateInclination(idx, { dmsKey: 'sec', dmsVal: e.target.value })
                          }
                          placeholder="00"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="p-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Proton ${row.arah} nT`}
                          value={row.protonNt}
                          onChange={(e) =>
                            handleUpdateInclination(idx, { protonNt: e.target.value })
                          }
                          placeholder="42000.0"
                          className={cellInputCls}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Computed Geomagnetic Field Readout Strip */}
        <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
              Ringkasan Parameter Medan Magnet Absolut
            </h3>
            <span className="text-[11px] font-mono text-[#4B5563] dark:text-[#8B949E]">
              Auto-Calculated
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-2.5">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Rata-rata Fix Mark
              </div>
              <div className="font-mono tabular-nums text-sm font-bold mt-0.5">
                {formatDmsInline(fieldSummary.fixAvgDms)}
              </div>
            </div>
            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-2.5">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Azimuth Titik Tetap
              </div>
              <div className="font-mono tabular-nums text-sm font-bold mt-0.5">
                {fieldSummary.azimuthTargetDeg !== null
                  ? `${fieldSummary.azimuthTargetDeg.toFixed(4)}°`
                  : '-'}
              </div>
            </div>
            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-2.5">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Meridian (Dibagi 2)
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-[#1E40AF] dark:text-blue-400 mt-0.5">
                {formatDmsInline(meridianCalc.dibagi2Dms)}
              </div>
            </div>
            <div className="rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#F5F6F3] dark:bg-[#141920] p-2.5">
              <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                Proton F / Komponen H, Z
              </div>
              <div className="font-mono tabular-nums text-xs font-bold mt-0.5">
                {fieldSummary.protonAvgNt !== null
                  ? `F ${fieldSummary.protonAvgNt.toFixed(1)} nT`
                  : '-'}
                {fieldSummary.hCompNt !== null && fieldSummary.zCompNt !== null ? (
                  <div className="text-[11px] font-normal text-[#4B5563] dark:text-[#8B949E]">
                    H {fieldSummary.hCompNt.toFixed(1)} · Z {fieldSummary.zCompNt.toFixed(1)}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          {fieldSummary.estimatedDeclinationDms.deg !== '-' && (
            <div className="mt-2.5 text-xs font-mono text-[#1E40AF] dark:text-blue-400">
              Estimasi Deklinasi (D) dari Azimuth Titik Tetap &amp; Meridian:{' '}
              <strong>{formatDmsInline(fieldSummary.estimatedDeclinationDms)}</strong>
            </div>
          )}
        </section>

        {/* Saved Observation Sessions */}
        {history.length > 0 && (
          <section className="rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#8B949E]">
                  Riwayat Sesi Pengamatan DIM ({history.length})
                </h3>
              </div>
            </div>
            <div className="divide-y divide-[#CBD2D9] dark:divide-[#2B3544]">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      {item.form.lokasi || 'Tanpa Nama Lokasi'}{' '}
                      <span className="font-mono text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                        ({item.form.tanggal || '-'})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E] font-mono">
                      Observer: {item.form.observer || '-'} · Disimpan {item.savedAtUtc}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setForm(item.form);
                        setStatusMsg(`Sesi ${item.savedAtUtc} dimuat ke form.`);
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] hover:border-[#1E40AF] font-semibold"
                    >
                      Muat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setHistory((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      aria-label="Hapus sesi"
                      className="min-h-[34px] px-2 py-1 rounded border border-[#CBD2D9] dark:border-[#2B3544] hover:border-[#B91C1C] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      </div>
      )}
    </div>
  );
};
