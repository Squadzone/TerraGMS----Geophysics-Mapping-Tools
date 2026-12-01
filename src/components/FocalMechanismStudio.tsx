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
  { hex: '#B91C1C', name: 'Merah Vermilion' },
  { hex: '#1E40AF', name: 'Biru Kobalt' },
  { hex: '#B45309', name: 'Oker' },
  { hex: '#334155', name: 'Slate' },
  { hex: '#0F172A', name: 'Karbon' },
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
  const [color, setColor] = useState('#B91C1C');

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
      <div className="flex flex-col sm:flex-row items-center gap-5 border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C]">
        <div className="flex flex-col items-center shrink-0">
          <canvas ref={previewCanvasRef} className="w-[164px] h-[164px]" />
          <span className="mt-1 text-xs font-medium text-[#1E40AF] dark:text-blue-400">
            {solution.regime}
          </span>
        </div>

        <div className="flex-1 w-full grid grid-cols-2 gap-3 text-xs">
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Nodal Plane 1</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-[#111827] dark:text-[#E6EDF3]">
              {solution.strike1}° / {solution.dip1}° / {solution.rake1}°
            </div>
          </div>
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">Auxiliary Plane 2</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-[#111827] dark:text-[#E6EDF3]">
              {solution.strike2}° / {solution.dip2}° / {solution.rake2}°
            </div>
          </div>
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">P-Axis (Kompresi)</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-[#111827] dark:text-[#E6EDF3]">
              Az {solution.pAxis.azimuth}° · Pl {solution.pAxis.plunge}°
            </div>
          </div>
          <div className="border border-[#CBD2D9] dark:border-[#2B3544] rounded p-2.5 bg-[#ECEDE8] dark:bg-[#10151B]">
            <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">T-Axis (Ekstensi)</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-[#111827] dark:text-[#E6EDF3]">
              Az {solution.tAxis.azimuth}° · Pl {solution.tAxis.plunge}°
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="text-xs font-medium text-[#4B5563] dark:text-[#8B949E] mb-2">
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
              className="px-3 py-2 min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C]">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-[#111827] dark:text-[#E6EDF3]">Strike (φ)</span>
            <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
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
            <span className="font-medium text-[#111827] dark:text-[#E6EDF3]">Dip (δ)</span>
            <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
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
            <span className="font-medium text-[#111827] dark:text-[#E6EDF3]">Rake (λ)</span>
            <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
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

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-[#CBD2D9] dark:border-[#2B3544] rounded-md p-4 bg-white dark:bg-[#1B222C]">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Bujur (Lon)</span>
          <input
            type="number"
            step="0.1"
            value={lon}
            onChange={(e) => setLon(Number(e.target.value))}
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Lintang (Lat)</span>
          <input
            type="number"
            step="0.1"
            value={lat}
            onChange={(e) => setLat(Number(e.target.value))}
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Magnitude (Mw)</span>
          <input
            type="number"
            step="0.1"
            min="3.0"
            max="9.5"
            value={mag}
            onChange={(e) => setMag(Number(e.target.value))}
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Kedalaman (km)</span>
          <input
            type="number"
            step="1"
            min="0"
            max="700"
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>

        <label className="col-span-2 flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Label Event</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="mis. Megathrust Sunda"
            className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-[#111827] dark:text-[#E6EDF3]"
          />
        </label>

        <div className="col-span-2 flex flex-col gap-1 text-xs">
          <span className="text-[#4B5563] dark:text-[#8B949E]">Warna Kuadran Kompresi</span>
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
                  color === c.hex ? 'border-white scale-110 ring-2 ring-[#1E40AF]' : 'border-transparent opacity-80'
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
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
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
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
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
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded border border-[#1E40AF]/60 text-[#1E40AF] dark:text-blue-300 text-xs font-semibold hover:bg-[#1E40AF]/10 transition-colors whitespace-nowrap shrink-0"
          >
            Perbarui Terpilih
          </button>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-[#4B5563] dark:text-[#8B949E] mb-2">
          <span>Daftar Focal Mechanism ({mechanisms.length})</span>
          {activeMeca && (
            <button
              type="button"
              onClick={() => onSelectMechanism(null)}
              className="text-[#1E40AF] dark:text-blue-400 hover:underline"
            >
              Batal pilih
            </button>
          )}
        </div>
        <div className="divide-y divide-[#CBD2D9] dark:divide-[#2B3544] border border-[#CBD2D9] dark:border-[#2B3544] rounded-md overflow-hidden bg-white dark:bg-[#1B222C]">
          {mechanisms.length === 0 ? (
            <div className="p-4 text-xs text-[#4B5563] dark:text-[#8B949E] text-center">
              Belum ada focal mechanism. Tambahkan di atas atau tap pada peta.
            </div>
          ) : (
            mechanisms.map((m) => {
              const isSelected = m.id === selectedMecaId;
              return (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[52px] transition-colors ${
                    isSelected ? 'bg-[#1E40AF]/10 dark:bg-blue-500/15' : 'hover:bg-[#ECEDE8] dark:hover:bg-[#10151B]'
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
                      <div className="text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] truncate">
                        {m.label}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E] truncate">
                        Mw {m.mag.toFixed(1)} · {m.strike}°/{m.dip}°/{m.rake}° · {m.depth} km
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMechanism(m.id)}
                    aria-label={`Hapus ${m.label}`}
                    className="w-10 h-10 flex items-center justify-center rounded text-[#9CA3AF] hover:text-[#B91C1C] hover:bg-red-500/10 transition-colors shrink-0"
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
