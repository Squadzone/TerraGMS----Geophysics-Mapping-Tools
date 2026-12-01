import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Globe2,
  Layers,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type {
  BasemapId,
  BmkgFeedType,
  CptPalette,
  FrameStyle,
  MapConfig,
  ProjectionType,
  RegionPreset,
} from '../types/geophysics';
import { REGION_PRESETS } from '../data/presets';
import { CPT_PALETTES, sampleCptRgb } from '../utils/cptPalettes';

interface ParameterPanelProps {
  config: MapConfig;
  bmkgFeed: BmkgFeedType;
  verifiedOnly: boolean;
  isFetchingBmkg: boolean;
  bmkgStatus: { type: 'idle' | 'ok' | 'error'; message: string };
  eventCount: number;
  visibleCount: number;
  onUpdateConfig: (patch: Partial<MapConfig>) => void;
  onSelectPreset: (preset: RegionPreset) => void;
  onChangeBmkgFeed: (feed: BmkgFeedType) => void;
  onChangeVerifiedOnly: (v: boolean) => void;
  onFetchBmkg: (feedOverride?: BmkgFeedType) => void;
  onImportCsv: (rawCsv: string) => number;
}

const BASEMAPS: Array<{ id: BasemapId; label: string }> = [
  { id: 'esri-satellite', label: 'Satelit (Esri)' },
  { id: 'esri-topo', label: 'Topografi (Esri)' },
  { id: 'esri-ocean', label: 'Batimetri Laut' },
  { id: 'osm', label: 'OpenStreetMap' },
  { id: 'opentopo', label: 'OpenTopoMap' },
  { id: 'gmt-terrain', label: 'DEM Hillshade (Terrarium)' },
];

const PROJECTIONS: Array<{ id: ProjectionType; label: string; flag: string }> = [
  { id: 'M', label: 'Mercator', flag: 'Conformal' },
  { id: 'Q', label: 'Equirectangular', flag: 'Grid' },
  { id: 'N', label: 'Natural Earth', flag: 'Pseudocyl' },
  { id: 'G', label: 'Orthographic', flag: 'Globe' },
];

const FRAMES: Array<{ id: FrameStyle; label: string }> = [
  { id: 'fancy', label: 'Bingkai Zebra' },
  { id: 'plain', label: 'Polos' },
  { id: 'none', label: 'Tanpa' },
];

const BMKG_FEEDS: Array<{ id: BmkgFeedType; label: string }> = [
  { id: 'ql', label: 'InaTEWS QL' },
  { id: 'terkini', label: 'M ≥ 5.0' },
  { id: 'dirasakan', label: 'Dirasakan' },
];

function buildCptGradientCss(cptId: CptPalette): string {
  const zs = [-7000, -4000, -1500, -100, 0, 500, 1800, 4500];
  const colors = zs.map((z) => {
    const [r, g, b] = sampleCptRgb(cptId, z);
    return `rgb(${r}, ${g}, ${b})`;
  });
  return `linear-gradient(90deg, ${colors.join(', ')})`;
}

export const ParameterPanel: React.FC<ParameterPanelProps> = ({
  config,
  bmkgFeed,
  verifiedOnly,
  isFetchingBmkg,
  bmkgStatus,
  eventCount,
  visibleCount,
  onUpdateConfig,
  onSelectPreset,
  onChangeBmkgFeed,
  onChangeVerifiedOnly,
  onFetchBmkg,
  onImportCsv,
}) => {
  // All sections start closed (OFF) so the user activates whichever menu they need
  const [openSection, setOpenSection] = useState<'region' | 'topo' | 'seis' | null>(null);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    '# lon, lat, depth_km, mag, wilayah\n105.4, -7.2, 35, 6.2, Selat Sunda\n107.1, -8.4, 22, 5.8, Selatan Jawa Barat'
  );
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  const toggle = (id: 'region' | 'topo' | 'seis') => {
    setOpenSection((prev) => (prev === id ? null : id));
  };

  const updateBound = (key: keyof MapConfig['region'], raw: string) => {
    const num = Number(raw);
    if (Number.isNaN(num)) return;
    onUpdateConfig({
      region: {
        ...config.region,
        [key]: num,
      },
    });
  };

  return (
    <div className="flex flex-col divide-y divide-[#CBD2D9] dark:divide-[#2B3544]">
      {/* 01. Wilayah, Basemap & Proyeksi */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggle('region')}
          className="w-full flex items-center justify-between min-h-[44px] text-left"
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <Globe2 className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0" />
            <span>Wilayah, Peta Dasar &amp; Proyeksi</span>
          </span>
          {openSection === 'region' ? (
            <ChevronDown className="w-4 h-4 text-stone-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-stone-400" />
          )}
        </button>

        {openSection === 'region' && (
          <div className="mt-3 flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[#4B5563] dark:text-[#8B949E]">Judul Peta</span>
              <input
                type="text"
                value={config.title}
                onChange={(e) => onUpdateConfig({ title: e.target.value })}
                className="min-h-[42px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-3 text-sm text-[#111827] dark:text-[#E6EDF3] focus:outline-none focus:border-[#1E40AF] dark:focus:border-blue-400"
              />
            </label>

            <div>
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-2">
                Peta Dasar
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {BASEMAPS.map((bm) => (
                  <button
                    key={bm.id}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({
                        basemap: bm.id,
                        ...(bm.id === 'gmt-terrain' ? { showTopography: true } : {}),
                      })
                    }
                    className={`px-2.5 py-2 min-h-[40px] rounded border text-xs font-medium text-left transition-colors truncate ${
                      config.basemap === bm.id
                        ? 'border-[#1E40AF] dark:border-blue-500 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#1E40AF] dark:text-blue-300'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#111827] dark:text-[#E6EDF3] hover:border-[#9CA3AF]'
                    }`}
                  >
                    {bm.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-2">
                Preset Wilayah Tektonik Indonesia
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 max-h-52 overflow-y-auto pr-1">
                {REGION_PRESETS.map((preset) => {
                  const active = config.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectPreset(preset)}
                      className={`flex items-center justify-between gap-2 px-3 py-2 min-h-[44px] rounded border text-left transition-colors ${
                        active
                          ? 'border-[#1E40AF] dark:border-blue-500 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#111827] dark:text-white'
                          : 'border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] text-[#111827] dark:text-[#E6EDF3] hover:border-[#9CA3AF] dark:hover:border-[#4B5563]'
                      }`}
                    >
                      <span className="text-xs font-semibold truncate">{preset.name}</span>
                      <span className="text-[11px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E] shrink-0">
                        {preset.subtitle.split('·')[0].trim()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#4B5563] dark:text-[#8B949E] mb-1.5">
                <span>Batas Koordinat Wilayah</span>
                <span className="font-mono tabular-nums text-[11px]">
                  {config.region.west.toFixed(1)}/{config.region.east.toFixed(1)}/{config.region.south.toFixed(1)}/{config.region.north.toFixed(1)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                  <span>Barat (BT)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={72}
                    max={160}
                    value={config.region.west}
                    onChange={(e) => updateBound('west', e.target.value)}
                    className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-xs font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                  <span>Timur (BT)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={72}
                    max={160}
                    value={config.region.east}
                    onChange={(e) => updateBound('east', e.target.value)}
                    className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-xs font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                  <span>Selatan (LS)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={-26}
                    max={22}
                    value={config.region.south}
                    onChange={(e) => updateBound('south', e.target.value)}
                    className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-xs font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                  <span>Utara (LU)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={-26}
                    max={22}
                    value={config.region.north}
                    onChange={(e) => updateBound('north', e.target.value)}
                    className="min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2.5 text-xs font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
                  />
                </label>
              </div>
            </div>

            <div>
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-1.5">
                Proyeksi Peta Ekspor
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PROJECTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onUpdateConfig({ projection: p.id })}
                    className={`flex items-center justify-between px-2.5 py-2 min-h-[40px] rounded border text-xs font-medium transition-colors whitespace-nowrap ${
                      config.projection === p.id
                        ? 'border-[#1E40AF] dark:border-blue-500 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#1E40AF] dark:text-blue-300'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#111827] dark:text-[#E6EDF3]'
                    }`}
                  >
                    <span className="truncate">{p.label}</span>
                    <span className="font-mono text-[11px] opacity-75 ml-1">{p.flag}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-1.5">
                Gaya Bingkai Ekspor
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded bg-[#ECEDE8] dark:bg-[#10151B] border border-[#CBD2D9] dark:border-[#2B3544]">
                {FRAMES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdateConfig({ frameStyle: f.id })}
                    className={`min-h-[36px] rounded text-xs font-medium transition-colors whitespace-nowrap ${
                      config.frameStyle === f.id
                        ? 'bg-white dark:bg-[#1B222C] text-[#111827] dark:text-white border border-[#CBD2D9] dark:border-[#2B3544]'
                        : 'text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 02. Topografi, Batimetri & Sesar */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggle('topo')}
          className="w-full flex items-center justify-between min-h-[44px] text-left"
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <Layers className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0" />
            <span>Topografi, Batimetri &amp; Sesar</span>
          </span>
          {openSection === 'topo' ? (
            <ChevronDown className="w-4 h-4 text-stone-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-stone-400" />
          )}
        </button>

        {openSection === 'topo' && (
          <div className="mt-3 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                { key: 'showTopography', label: 'Overlay DEM' },
                { key: 'hillshade', label: 'Hillshade' },
                { key: 'showContours', label: 'Kontur 500m' },
                { key: 'showPlateBoundaries', label: 'Sesar & Subduksi' },
                { key: 'showCoastlines', label: 'Garis Pantai 10m' },
                { key: 'showBorders', label: 'Batas Negara' },
                { key: 'showGrid', label: 'Grid Koordinat' },
                { key: 'showColorbar', label: 'Colorbar' },
                { key: 'showScaleBar', label: 'Skala (km)' },
                { key: 'showWaypoints', label: 'Titik Survei' },
              ].map((item) => {
                const active = Boolean(config[item.key as keyof MapConfig]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({ [item.key]: !active } as Partial<MapConfig>)
                    }
                    className={`flex items-center justify-between px-3 min-h-[42px] rounded border text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#1E40AF]/60 dark:border-blue-500/60 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#111827] dark:text-white'
                        : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span
                      className={`font-mono text-[10px] ${
                        active ? 'text-[#1E40AF] dark:text-blue-400' : 'text-[#9CA3AF]'
                      }`}
                    >
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div>
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E] mb-2">
                Palet Warna Elevasi (CPT)
              </div>
              <div className="flex flex-col gap-1.5">
                {Object.values(CPT_PALETTES).map((cpt) => {
                  const active = config.cpt === cpt.id;
                  return (
                    <button
                      key={cpt.id}
                      type="button"
                      onClick={() => onUpdateConfig({ cpt: cpt.id })}
                      className={`flex items-center gap-3 px-3 py-2 min-h-[44px] rounded border text-left transition-colors ${
                        active
                          ? 'border-[#1E40AF] dark:border-blue-500 bg-[#1E40AF]/10 dark:bg-blue-500/15'
                          : 'border-[#CBD2D9] dark:border-[#2B3544] hover:border-[#9CA3AF] dark:hover:border-[#4B5563]'
                      }`}
                    >
                      <span
                        className="w-16 h-3.5 rounded-sm shrink-0 border border-black/20"
                        style={{ background: buildCptGradientCss(cpt.id) }}
                      />
                      <span className="text-xs font-semibold text-[#111827] dark:text-[#E6EDF3]">
                        {cpt.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {config.hillshade && config.showTopography && (
              <div className="flex flex-col gap-3 border border-[#CBD2D9] dark:border-[#2B3544] rounded p-3 bg-[#ECEDE8] dark:bg-[#10151B]">
                <div>
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="text-[#4B5563] dark:text-[#8B949E]">Azimuth Pencahayaan</span>
                    <span className="font-mono tabular-nums text-[#1E40AF] dark:text-blue-400">
                      {config.sunAzimuth}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    value={config.sunAzimuth}
                    onChange={(e) => onUpdateConfig({ sunAzimuth: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="text-[#4B5563] dark:text-[#8B949E]">Sudut Elevasi Matahari</span>
                    <span className="font-mono tabular-nums text-[#1E40AF] dark:text-blue-400">
                      {config.sunAltitude}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={85}
                    value={config.sunAltitude}
                    onChange={(e) => onUpdateConfig({ sunAltitude: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="text-[#4B5563] dark:text-[#8B949E]">Eksagerasi Relief</span>
                    <span className="font-mono tabular-nums text-[#1E40AF] dark:text-blue-400">
                      {config.exaggeration.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={4.0}
                    step={0.5}
                    value={config.exaggeration}
                    onChange={(e) => onUpdateConfig({ exaggeration: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 03. Seismisitas Live BMKG */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggle('seis')}
          className="w-full flex items-center justify-between min-h-[44px] text-left"
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-[#E6EDF3]">
            <RefreshCw className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0" />
            <span>Seismisitas Live BMKG</span>
          </span>
          {openSection === 'seis' ? (
            <ChevronDown className="w-4 h-4 text-[#9CA3AF]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
          )}
        </button>

        {openSection === 'seis' && (
          <div className="mt-3 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdateConfig({ showSeismicity: !config.showSeismicity })}
                className={`min-h-[42px] px-3 rounded border text-xs font-medium transition-colors ${
                  config.showSeismicity
                    ? 'border-[#1E40AF]/60 dark:border-blue-500/60 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#111827] dark:text-white'
                    : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                }`}
              >
                Episenter: {config.showSeismicity ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateConfig({ showFocalMechanisms: !config.showFocalMechanisms })
                }
                className={`min-h-[42px] px-3 rounded border text-xs font-medium transition-colors ${
                  config.showFocalMechanisms
                    ? 'border-[#1E40AF]/60 dark:border-blue-500/60 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#111827] dark:text-white'
                    : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                }`}
              >
                Focal Mechanism: {config.showFocalMechanisms ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs text-[#4B5563] dark:text-[#8B949E]">
                Sumber Data BMKG Indonesia
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded bg-[#ECEDE8] dark:bg-[#10151B] border border-[#CBD2D9] dark:border-[#2B3544]">
                {BMKG_FEEDS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      onChangeBmkgFeed(f.id);
                      onFetchBmkg(f.id);
                    }}
                    className={`min-h-[36px] rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                      bmkgFeed === f.id
                        ? 'bg-white dark:bg-[#1B222C] text-[#111827] dark:text-white border border-[#CBD2D9] dark:border-[#2B3544]'
                        : 'text-[#4B5563] dark:text-[#8B949E]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {bmkgFeed === 'ql' && (
                <button
                  type="button"
                  onClick={() => onChangeVerifiedOnly(!verifiedOnly)}
                  className={`flex items-center justify-between px-3 min-h-[40px] rounded border text-xs font-medium transition-colors ${
                    verifiedOnly
                      ? 'border-[#1E40AF]/60 dark:border-blue-500/60 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#111827] dark:text-white'
                      : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
                  }`}
                >
                  <span>Hanya Status Manual (M)</span>
                  <span className="font-mono text-[10px] text-[#1E40AF] dark:text-blue-400">
                    {verifiedOnly ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={isFetchingBmkg}
                onClick={() => onFetchBmkg()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full rounded bg-[#1E40AF] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${isFetchingBmkg ? 'animate-spin' : ''}`} />
                <span>{isFetchingBmkg ? 'Mengambil Data BMKG…' : 'Ambil Data BMKG Live'}</span>
              </button>

              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
                <span>
                  Tampil {visibleCount} / {eventCount} event
                </span>
                {bmkgStatus.type !== 'idle' && (
                  <span
                    className={
                      bmkgStatus.type === 'error'
                        ? 'text-[#B91C1C] dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {bmkgStatus.message}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 border border-[#CBD2D9] dark:border-[#2B3544] rounded p-3 bg-[#ECEDE8] dark:bg-[#10151B]">
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Magnitude Minimum</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                    M {config.minMag.toFixed(1)}+
                  </span>
                </div>
                <input
                  type="range"
                  min={2.0}
                  max={8.0}
                  step={0.5}
                  value={config.minMag}
                  onChange={(e) => onUpdateConfig({ minMag: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Kedalaman Maksimum</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                    {config.maxDepth} km
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={700}
                  step={50}
                  value={config.maxDepth}
                  onChange={(e) => onUpdateConfig({ maxDepth: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-[#4B5563] dark:text-[#8B949E]">Skala Simbol</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E40AF] dark:text-blue-400">
                    {config.eqScale.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={2.0}
                  step={0.1}
                  value={config.eqScale}
                  onChange={(e) => onUpdateConfig({ eqScale: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => {
                  setCsvFeedback(null);
                  setShowCsvModal((v) => !v);
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] w-full rounded border border-[#CBD2D9] dark:border-[#2B3544] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Impor Katalog CSV / Stasiun</span>
              </button>

              {showCsvModal && (
                <div className="mt-2 flex flex-col gap-2 rounded border border-[#CBD2D9] dark:border-[#2B3544] p-3 bg-[#ECEDE8] dark:bg-[#10151B]">
                  <div className="text-[11px] text-[#4B5563] dark:text-[#8B949E]">
                    Format: <span className="font-mono">lon, lat, depth_km, mag, wilayah</span>
                  </div>
                  <textarea
                    rows={4}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    className="w-full rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-2 text-xs font-mono text-[#111827] dark:text-[#E6EDF3]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {csvFeedback && (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                        {csvFeedback}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const added = onImportCsv(csvText);
                        setCsvFeedback(
                          added > 0 ? `${added} event dimuat` : 'Format baris tidak valid'
                        );
                      }}
                      className="ml-auto min-h-[38px] px-3 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-xs font-semibold"
                    >
                      Muat Data
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
