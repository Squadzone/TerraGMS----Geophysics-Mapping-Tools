import React, { useMemo, useRef } from 'react';
import { Crosshair, Download, Eye, EyeOff } from 'lucide-react';
import type { CrossSectionLine, EarthquakeEvent } from '../types/geophysics';
import { getDepthColor } from '../utils/cptPalettes';
import { bearingDeg, haversineKm, projectPointOntoTransect } from '../utils/geodesy';

interface CrossSectionPanelProps {
  crossSection: CrossSectionLine;
  earthquakes: EarthquakeEvent[];
  maxDepth: number;
  minMag: number;
  selectedEqId: string | null;
  onChange: (next: CrossSectionLine) => void;
  onPickEndpoint: (end: 'A' | 'B') => void;
  onSelectEarthquake: (eq: EarthquakeEvent) => void;
}

export const CrossSectionPanel: React.FC<CrossSectionPanelProps> = ({
  crossSection,
  earthquakes,
  maxDepth,
  minMag,
  selectedEqId,
  onChange,
  onPickEndpoint,
  onSelectEarthquake,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const totalKm = useMemo(
    () =>
      Math.max(
        10,
        haversineKm(crossSection.lon1, crossSection.lat1, crossSection.lon2, crossSection.lat2)
      ),
    [crossSection]
  );

  const azimuth = useMemo(
    () =>
      Math.round(
        bearingDeg(crossSection.lon1, crossSection.lat1, crossSection.lon2, crossSection.lat2)
      ),
    [crossSection]
  );

  const projectedEvents = useMemo(() => {
    const halfSwath = crossSection.widthKm / 2;
    return earthquakes
      .filter((eq) => eq.mag >= minMag && eq.depth <= maxDepth)
      .map((eq) => {
        const proj = projectPointOntoTransect(
          eq.lon,
          eq.lat,
          crossSection.lon1,
          crossSection.lat1,
          crossSection.lon2,
          crossSection.lat2
        );
        return { eq, ...proj };
      })
      .filter((item) => item.inSegment && item.perpKm <= halfSwath);
  }, [earthquakes, minMag, maxDepth, crossSection]);

  const svgW = 720;
  const svgH = 215;
  const padL = 50;
  const padR = 22;
  const padT = 22;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const depthScaleMax = Math.min(700, Math.max(100, maxDepth));

  // Estimate Wadati-Benioff subduction slab dip via linear regression when depth span >= 50 km
  const slabTrend = useMemo(() => {
    const n = projectedEvents.length;
    if (n < 4) return null;

    let minDepthVal = Infinity;
    let maxDepthVal = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let sumX = 0;
    let sumY = 0;

    for (const p of projectedEvents) {
      const d = p.eq.depth;
      if (d < minDepthVal) minDepthVal = d;
      if (d > maxDepthVal) maxDepthVal = d;
      if (p.alongKm < minX) minX = p.alongKm;
      if (p.alongKm > maxX) maxX = p.alongKm;
      sumX += p.alongKm;
      sumY += d;
    }

    if (maxDepthVal - minDepthVal < 50) return null;

    const meanX = sumX / n;
    const meanY = sumY / n;

    let num = 0;
    let den = 0;
    for (const p of projectedEvents) {
      const dx = p.alongKm - meanX;
      num += dx * (p.eq.depth - meanY);
      den += dx * dx;
    }
    if (den < 10) return null;

    const slope = num / den; // km depth per km distance
    const dipDeg = Math.round(Math.abs(Math.atan(slope) * (180 / Math.PI)));
    if (dipDeg < 5 || dipDeg > 85) return null;

    const y1 = Math.max(0, Math.min(depthScaleMax, meanY + slope * (minX - meanX)));
    const y2 = Math.max(0, Math.min(depthScaleMax, meanY + slope * (maxX - meanX)));

    return { dipDeg, minX, maxX, y1, y2 };
  }, [projectedEvents, depthScaleMax]);

  const depthTicks = useMemo(() => {
    const step = depthScaleMax <= 150 ? 50 : depthScaleMax <= 350 ? 100 : 150;
    const ticks: number[] = [];
    for (let d = 0; d <= depthScaleMax; d += step) ticks.push(d);
    return ticks;
  }, [depthScaleMax]);

  const distStep = totalKm > 1500 ? 400 : totalKm > 700 ? 200 : totalKm > 300 ? 100 : 50;
  const distTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let d = 0; d <= totalKm; d += distStep) ticks.push(d);
    return ticks;
  }, [totalKm, distStep]);

  const tectonicZones = useMemo(
    () =>
      [
        { depth: 35, label: 'Moho ~35 km' },
        { depth: 60, label: 'Dangkal 60 km' },
        { depth: 300, label: 'Transisi 300 km' },
      ].filter((z) => z.depth < depthScaleMax - 12),
    [depthScaleMax]
  );

  const handleExportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgEl);
    const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = `penampang_hiposenter_${Math.round(totalKm)}km.svg`;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => onChange({ ...crossSection, enabled: !crossSection.enabled })}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              crossSection.enabled
                ? 'border-[#1E40AF]/60 dark:border-blue-500/60 bg-[#1E40AF]/10 dark:bg-blue-500/15 text-[#1E40AF] dark:text-blue-300'
                : 'border-[#CBD2D9] dark:border-[#2B3544] text-[#4B5563] dark:text-[#8B949E]'
            }`}
          >
            {crossSection.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{crossSection.enabled ? 'Transek Aktif' : 'Tampilkan Transek'}</span>
          </button>

          <div className="text-xs font-mono tabular-nums text-[#4B5563] dark:text-[#8B949E]">
            Panjang {Math.round(totalKm)} km · Az {azimuth}° · {projectedEvents.length} hiposenter (swath ±
            {Math.round(crossSection.widthKm / 2)} km)
            {slabTrend && (
              <span className="ml-2 text-[#1E40AF] dark:text-blue-400 font-semibold">
                · Dip Slab ~{slabTrend.dipDeg}°
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPickEndpoint('A')}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
            <span>Pilih A</span>
          </button>
          <button
            type="button"
            onClick={() => onPickEndpoint('B')}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
            <span>Pilih A&apos;</span>
          </button>

          <label className="flex items-center gap-2 text-xs text-[#4B5563] dark:text-[#8B949E]">
            <span className="whitespace-nowrap">Lebar Swath (km)</span>
            <input
              type="number"
              min={20}
              max={800}
              step={20}
              value={crossSection.widthKm}
              onChange={(e) =>
                onChange({ ...crossSection, widthKm: Math.max(20, Number(e.target.value) || 200) })
              }
              className="w-20 min-h-[40px] rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#ECEDE8] dark:bg-[#10151B] px-2 font-mono tabular-nums text-[#111827] dark:text-[#E6EDF3]"
            />
          </label>

          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:border-[#1E40AF] dark:hover:border-blue-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
        </div>
      </div>

      <div className="w-full overflow-x-auto border border-[#CBD2D9] dark:border-[#2B3544] rounded-md bg-white dark:bg-[#10151B] p-2">
        <svg ref={svgRef} viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[440px] h-auto block">
          {depthTicks.map((d) => {
            const y = padT + (d / depthScaleMax) * plotH;
            return (
              <g key={`d-${d}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke="currentColor"
                  className="text-[#CBD2D9] dark:text-[#2B3544]"
                  strokeDasharray={d === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-[#4B5563] dark:fill-[#8B949E] text-[10px] font-mono"
                >
                  {d}
                </text>
              </g>
            );
          })}

          {distTicks.map((km) => {
            const x = padL + (km / totalKm) * plotW;
            return (
              <g key={`x-${km}`}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + plotH}
                  stroke="currentColor"
                  className="text-[#CBD2D9] dark:text-[#2B3544]"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={padT + plotH + 16}
                  textAnchor="middle"
                  className="fill-[#4B5563] dark:fill-[#8B949E] text-[10px] font-mono"
                >
                  {km} km
                </text>
              </g>
            );
          })}

          {/* Tectonic Depth Layer Horizons (Moho, Shallow, Transition Zone) */}
          {tectonicZones.map((zone) => {
            const y = padT + (zone.depth / depthScaleMax) * plotH;
            return (
              <g key={zone.depth}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke="#1E40AF"
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  strokeDasharray="6 4"
                />
                <text
                  x={padL + plotW - 4}
                  y={y - 3}
                  textAnchor="end"
                  className="fill-[#1E40AF] dark:fill-blue-400 text-[9px] font-mono opacity-85"
                >
                  {zone.label}
                </text>
              </g>
            );
          })}

          {/* Wadati-Benioff Slab Trendline */}
          {slabTrend && (
            <line
              x1={padL + (slabTrend.minX / totalKm) * plotW}
              y1={padT + (slabTrend.y1 / depthScaleMax) * plotH}
              x2={padL + (slabTrend.maxX / totalKm) * plotW}
              y2={padT + (slabTrend.y2 / depthScaleMax) * plotH}
              stroke="#2563EB"
              strokeWidth={1.6}
              strokeDasharray="5 3"
              strokeOpacity={0.85}
            />
          )}

          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="currentColor"
            className="text-[#9CA3AF] dark:text-[#374151]"
          />

          <text
            x={padL}
            y={padT - 7}
            className="fill-[#B91C1C] dark:fill-red-400 text-[11px] font-mono font-bold"
          >
            A ({crossSection.lat1.toFixed(1)}°, {crossSection.lon1.toFixed(1)}°)
          </text>
          <text
            x={padL + plotW}
            y={padT - 7}
            textAnchor="end"
            className="fill-[#B91C1C] dark:fill-red-400 text-[11px] font-mono font-bold"
          >
            A&apos; ({crossSection.lat2.toFixed(1)}°, {crossSection.lon2.toFixed(1)}°)
          </text>

          <text
            x={14}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${padT + plotH / 2})`}
            className="fill-[#4B5563] dark:fill-[#8B949E] text-[10px] font-mono"
          >
            Kedalaman (km)
          </text>

          {projectedEvents.map(({ eq, alongKm }) => {
            const cx = padL + (alongKm / totalKm) * plotW;
            const cy = padT + (Math.min(depthScaleMax, eq.depth) / depthScaleMax) * plotH;
            const r = Math.max(3, 2.5 * Math.pow(1.38, Math.max(0, eq.mag - 2.8)));
            const isSel = eq.id === selectedEqId;
            return (
              <circle
                key={eq.id}
                cx={cx}
                cy={cy}
                r={r}
                fill={getDepthColor(eq.depth)}
                fillOpacity={0.88}
                stroke={isSel ? '#ffffff' : '#0f172a'}
                strokeWidth={isSel ? 2 : 0.8}
                className="cursor-pointer"
                onClick={() => onSelectEarthquake(eq)}
              >
                <title>{`M ${eq.mag} · ${eq.depth} km · ${eq.place}`}</title>
              </circle>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
