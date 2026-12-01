import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Plus, Trash2 } from 'lucide-react';
import type { FocalMechanism } from '../types/geophysics';
import { computeFocalSolution, drawBeachballOnCanvas } from '../utils/focalMechanism';

interface FocalMechanismStudioProps {
  mechanisms: FocalMechanism[];
  selectedMecaId: string | null;
  defaultCenter: { lon: number; lat: number };
  onSelectMechanism: (meca: FocalMechanism | null) => void;
  onAddMechanism: (meca: FocalMechanism) => void;
  onUpdateMechanism: (meca: FocalMechanism) => void;
  onDeleteMechanism: (id: string) => void;
  onRequestMapPlace: (draft: Omit<FocalMechanism, 'id' | 'lon' | 'lat'>) => void;
}

const FAULT_PRESETS = [
  { name: 'Megathrust', strike: 315, dip: 12, rake: 95 },
  { name: 'Sesar Naik (Thrust)', strike: 10, dip: 45, rake: 90 },
  { name: 'Sesar Turun (Normal)', strike: 180, dip: 50, rake: -90 },
  { name: 'Geser Sinistral', strike: 350, dip: 85, rake: 5 },
  { name: 'Geser Dekstral', strike: 320, dip: 88, rake: 175 },
];

const MECA_COLORS = [
  { hex: '#dc2626', name: 'Merah' },
  { hex: '#0891b2', name: 'Cyan' },
  { hex: '#d97706', name: 'Amber' },
  { hex: '#6366f1', name: 'Indigo' },
  { hex: '#0f172a', name: 'Gelap' },
];

export const FocalMechanismStudio: React.FC<FocalMechanismStudioProps> = ({
  mechanisms,
  selectedMecaId,
  defaultCenter,
  onSelectMechanism,
  onAddMechanism,
  onUpdateMechanism,
  onDeleteMechanism,
  onRequestMapPlace,
}) => {
  const activeMeca = useMemo(
    () => mechanisms.find((m) => m.id === selectedMecaId) || null,
    [mechanisms, selectedMecaId]
  );

  const [strike, setStrike] = useState(315);
  const [dip, setDip] = useState(14);
  const [rake, setRake] = useState(95);
  const [mag, setMag] = useState(7.2);
  const [depth, setDepth] = useState(25);
  const [lon, setLon] = useState(defaultCenter.lon);
  const [lat, setLat] = useState(defaultCenter.lat);
  const [label, setLabel] = useState('Event Baru');
  const [color, setColor] = useState('#dc2626');

  useEffect(() => {
    if (activeMeca) {
      setStrike(activeMeca.strike);
      setDip(activeMeca.dip);
      setRake(activeMeca.rake);
      setMag(activeMeca.mag);
      setDepth(activeMeca.depth);
      setLon(activeMeca.lon);
      setLat(activeMeca.lat);
      setLabel(activeMeca.label);
      setColor(activeMeca.color);
    }
  }, [activeMeca]);

  useEffect(() => {
    if (!activeMeca) {
      setLon(Number(defaultCenter.lon.toFixed(2)));
      setLat(Number(defaultCenter.lat.toFixed(2)));
    }
  }, [defaultCenter.lon, defaultCenter.lat, activeMeca]);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const solution = useMemo(() => computeFocalSolution(strike, dip, rake), [strike, dip, rake]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = 164;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);
    drawBeachballOnCanvas(
      ctx,
      size / 2,
      size / 2,
      66,
      strike,
      dip,
      rake,
      color,
      '#f8fafc',
      '#334155',
      true
    );
    ctx.restore();
  }, [strike, dip, rake, color]);

  const commitChange = (
    nextStrike = strike,
    nextDip = dip,
    nextRake = rake,
    nextColor = color
  ) => {
    if (activeMeca) {
      onUpdateMechanism({
        ...activeMeca,
        strike: nextStrike,
        dip: nextDip,
        rake: nextRake,
        mag,
        depth,
        lon,
        lat,
        label,
        color: nextColor,
      });
    }
  };

  const handleAddNew = () => {
    const newMeca: FocalMechanism = {
      id: `meca-${Date.now()}`,
      lon,
      lat,
      depth,
      mag,
      strike,
      dip,
      rake,
      label: label.trim() || 'Focal Meca',
      color,
      size: 1.0,
    };
    onAddMechanism(newMeca);
    onSelectMechanism(newMeca);
  };

  return (
    <div className="flex flex-col gap-5 p-4 max-w-5xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row items-center gap-5 border border-[#D3CFC3] dark:border-[#27312D] rounded-lg p-4 bg-[#FAF9F5] dark:bg-[#151A18]">
        <div className="flex flex-col items-center shrink-0">
          <canvas ref={previewCanvasRef} className="w-[164px] h-[164px]" />
          <span className="mt-1 text-xs font-medium text-teal-700 dark:text-teal-400">
            {solution.regime}
          </span>
        </div>

        <div className="flex-1 w-full grid grid-cols-2 gap-3 text-xs">
          <div className="border border-[#D3CFC3] dark:border-[#27312D] rounded-md p-2.5 bg-[#F3F1EC] dark:bg-[#0D100F]">
            <div className="text-[11px] text-stone-500 dark:text-stone-400">Nodal Plane 1</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
              {solution.strike1}° / {solution.dip1}° / {solution.rake1}°
            </div>
          </div>
          <div className="border border-[#D3CFC3] dark:border-[#27312D] rounded-md p-2.5 bg-[#F3F1EC] dark:bg-[#0D100F]">
            <div className="text-[11px] text-stone-500 dark:text-stone-400">Auxiliary Plane 2</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
              {solution.strike2}° / {solution.dip2}° / {solution.rake2}°
            </div>
          </div>
          <div className="border border-[#D3CFC3] dark:border-[#27312D] rounded-md p-2.5 bg-[#F3F1EC] dark:bg-[#0D100F]">
            <div className="text-[11px] text-stone-500 dark:text-stone-400">P-Axis (Kompresi)</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
              Az {solution.pAxis.azimuth}° · Pl {solution.pAxis.plunge}°
            </div>
          </div>
          <div className="border border-[#D3CFC3] dark:border-[#27312D] rounded-md p-2.5 bg-[#F3F1EC] dark:bg-[#0D100F]">
            <div className="text-[11px] text-stone-500 dark:text-stone-400">T-Axis (Ekstensi)</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
              Az {solution.tAxis.azimuth}° · Pl {solution.tAxis.plunge}°
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="text-xs font-medium text-stone-600 dark:text-stone-400 mb-2">
          Preset Jenis Sesar
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FAULT_PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => {
                setStrike(p.strike);
                setDip(p.dip);
                setRake(p.rake);
                commitChange(p.strike, p.dip, p.rake);
              }}
              className="px-3 py-2 min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#FAF9F5] dark:bg-[#151A18] text-xs font-medium text-stone-800 dark:text-stone-200 hover:border-teal-600 transition-colors whitespace-nowrap shrink-0"
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-[#D3CFC3] dark:border-[#27312D] rounded-lg p-4 bg-[#FAF9F5] dark:bg-[#151A18]">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-stone-700 dark:text-stone-300">Strike (φ)</span>
            <span className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
              {strike}°
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={360}
            value={strike}
            onChange={(e) => {
              const v = Number(e.target.value);
              setStrike(v);
              commitChange(v, dip, rake);
            }}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-stone-700 dark:text-stone-300">Dip (δ)</span>
            <span className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
              {dip}°
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={89}
            value={dip}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDip(v);
              commitChange(strike, v, rake);
            }}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-stone-700 dark:text-stone-300">Rake (λ)</span>
            <span className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
              {rake}°
            </span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            value={rake}
            onChange={(e) => {
              const v = Number(e.target.value);
              setRake(v);
              commitChange(strike, dip, v);
            }}
            className="w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-[#D3CFC3] dark:border-[#27312D] rounded-lg p-4 bg-[#FAF9F5] dark:bg-[#151A18]">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Bujur (Lon)</span>
          <input
            type="number"
            step="0.1"
            value={lon}
            onChange={(e) => setLon(Number(e.target.value))}
            className="min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#F3F1EC] dark:bg-[#0D100F] px-2.5 font-mono tabular-nums text-stone-900 dark:text-stone-100"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Lintang (Lat)</span>
          <input
            type="number"
            step="0.1"
            value={lat}
            onChange={(e) => setLat(Number(e.target.value))}
            className="min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#F3F1EC] dark:bg-[#0D100F] px-2.5 font-mono tabular-nums text-stone-900 dark:text-stone-100"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Magnitude (Mw)</span>
          <input
            type="number"
            step="0.1"
            min="3.0"
            max="9.5"
            value={mag}
            onChange={(e) => setMag(Number(e.target.value))}
            className="min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#F3F1EC] dark:bg-[#0D100F] px-2.5 font-mono tabular-nums text-stone-900 dark:text-stone-100"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Kedalaman (km)</span>
          <input
            type="number"
            step="1"
            min="0"
            max="700"
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            className="min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#F3F1EC] dark:bg-[#0D100F] px-2.5 font-mono tabular-nums text-stone-900 dark:text-stone-100"
          />
        </label>

        <label className="col-span-2 flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Label Event</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="mis. Megathrust Sunda"
            className="min-h-[40px] rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#F3F1EC] dark:bg-[#0D100F] px-2.5 text-stone-900 dark:text-stone-100"
          />
        </label>

        <div className="col-span-2 flex flex-col gap-1 text-xs">
          <span className="text-stone-500 dark:text-stone-400">Warna Kuadran Kompresi</span>
          <div className="flex items-center gap-2 min-h-[40px]">
            {MECA_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={c.name}
                onClick={() => {
                  setColor(c.hex);
                  commitChange(strike, dip, rake, c.hex);
                }}
                style={{ backgroundColor: c.hex }}
                className={`w-8 h-8 rounded-full border-2 transition-transform ${
                  color === c.hex ? 'border-white scale-110 ring-2 ring-teal-600' : 'border-transparent opacity-80'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleAddNew}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Focal Mechanism ke Peta</span>
        </button>

        <button
          type="button"
          onClick={() =>
            onRequestMapPlace({
              depth,
              mag,
              strike,
              dip,
              rake,
              label: label.trim() || 'Event Baru',
              color,
              size: 1.0,
            })
          }
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md border border-[#D3CFC3] dark:border-[#27312D] bg-[#FAF9F5] dark:bg-[#151A18] text-stone-800 dark:text-stone-200 hover:border-teal-600 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Crosshair className="w-4 h-4" />
          <span>Tap Peta untuk Letakkan</span>
        </button>

        {activeMeca && (
          <button
            type="button"
            onClick={() => {
              onUpdateMechanism({
                ...activeMeca,
                lon,
                lat,
                depth,
                mag,
                strike,
                dip,
                rake,
                label,
                color,
              });
            }}
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-md border border-teal-700/60 text-teal-800 dark:text-teal-300 text-xs font-semibold hover:bg-teal-700/10 transition-colors whitespace-nowrap shrink-0"
          >
            Perbarui Terpilih
          </button>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-400 mb-2">
          <span>Daftar Focal Mechanism ({mechanisms.length})</span>
          {activeMeca && (
            <button
              type="button"
              onClick={() => onSelectMechanism(null)}
              className="text-teal-700 dark:text-teal-400 hover:underline"
            >
              Batal pilih
            </button>
          )}
        </div>
        <div className="divide-y divide-[#D3CFC3] dark:divide-[#27312D] border border-[#D3CFC3] dark:border-[#27312D] rounded-lg overflow-hidden bg-[#FAF9F5] dark:bg-[#151A18]">
          {mechanisms.length === 0 ? (
            <div className="p-4 text-xs text-stone-500 dark:text-stone-400 text-center">
              Belum ada focal mechanism. Tambahkan di atas atau tap pada peta.
            </div>
          ) : (
            mechanisms.map((m) => {
              const isSelected = m.id === selectedMecaId;
              return (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[52px] transition-colors ${
                    isSelected ? 'bg-teal-700/12' : 'hover:bg-[#E8E5DC]/50 dark:hover:bg-[#1E2522]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectMechanism(m)}
                    className="flex-1 text-left flex items-center gap-3 min-w-0"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/60"
                      style={{ backgroundColor: m.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {m.label}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 truncate">
                        Mw {m.mag.toFixed(1)} · {m.strike}°/{m.dip}°/{m.rake}° · {m.depth} km
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMechanism(m.id)}
                    aria-label={`Hapus ${m.label}`}
                    className="w-10 h-10 flex items-center justify-center rounded-md text-stone-400 hover:text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
