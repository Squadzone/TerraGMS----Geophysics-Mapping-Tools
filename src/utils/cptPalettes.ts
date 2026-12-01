import type { CptPalette } from '../types/geophysics';

export interface CptStop {
  z: number;
  r: number;
  g: number;
  b: number;
}

export interface CptDefinition {
  id: CptPalette;
  name: string;
  description: string;
  stops: CptStop[];
  oceanBase: string;
  landBase: string;
}

export const CPT_PALETTES: Record<CptPalette, CptDefinition> = {
  etopo1: {
    id: 'etopo1',
    name: 'ETOPO1',
    description: 'Standard bathymetry & continental hypsometry',
    oceanBase: '#1b4f72',
    landBase: '#7d9e64',
    stops: [
      { z: -8000, r: 9, g: 28, b: 68 },
      { z: -5000, r: 18, g: 64, b: 122 },
      { z: -2500, r: 34, g: 115, b: 170 },
      { z: -500, r: 74, g: 168, b: 207 },
      { z: -1, r: 145, g: 215, b: 230 },
      { z: 0, r: 92, g: 150, b: 92 },
      { z: 300, r: 142, g: 182, b: 108 },
      { z: 900, r: 204, g: 196, b: 130 },
      { z: 1800, r: 188, g: 144, b: 96 },
      { z: 3200, r: 162, g: 120, b: 98 },
      { z: 4800, r: 222, g: 224, b: 228 },
      { z: 6500, r: 252, g: 253, b: 255 },
    ],
  },
  relief: {
    id: 'relief',
    name: 'GMT Relief',
    description: 'High-contrast tectonic relief & trench shading',
    oceanBase: '#163d66',
    landBase: '#6f9c5b',
    stops: [
      { z: -8500, r: 6, g: 22, b: 56 },
      { z: -4500, r: 19, g: 68, b: 132 },
      { z: -1500, r: 46, g: 128, b: 185 },
      { z: -200, r: 112, g: 192, b: 218 },
      { z: -1, r: 178, g: 228, b: 236 },
      { z: 0, r: 70, g: 140, b: 82 },
      { z: 400, r: 154, g: 194, b: 102 },
      { z: 1100, r: 224, g: 204, b: 122 },
      { z: 2200, r: 182, g: 122, b: 74 },
      { z: 3600, r: 144, g: 94, b: 76 },
      { z: 5200, r: 235, g: 235, b: 238 },
    ],
  },
  geo: {
    id: 'geo',
    name: 'Geo',
    description: 'Muted geologic atlas tones for dense overlays',
    oceanBase: '#20415c',
    landBase: '#8da17b',
    stops: [
      { z: -8000, r: 16, g: 38, b: 64 },
      { z: -3500, r: 36, g: 82, b: 122 },
      { z: -400, r: 88, g: 146, b: 176 },
      { z: -1, r: 148, g: 196, b: 212 },
      { z: 0, r: 128, g: 158, b: 116 },
      { z: 500, r: 168, g: 182, b: 132 },
      { z: 1500, r: 196, g: 174, b: 132 },
      { z: 3000, r: 172, g: 142, b: 116 },
      { z: 5000, r: 230, g: 228, b: 224 },
    ],
  },
  abyss: {
    id: 'abyss',
    name: 'Abyss',
    description: 'Deep ocean trench emphasis with slate continents',
    oceanBase: '#0d2542',
    landBase: '#334155',
    stops: [
      { z: -9000, r: 4, g: 10, b: 26 },
      { z: -6000, r: 10, g: 34, b: 78 },
      { z: -3500, r: 18, g: 76, b: 136 },
      { z: -1000, r: 34, g: 132, b: 182 },
      { z: -1, r: 86, g: 178, b: 210 },
      { z: 0, r: 48, g: 60, b: 76 },
      { z: 800, r: 74, g: 88, b: 106 },
      { z: 2500, r: 118, g: 130, b: 146 },
      { z: 5000, r: 196, g: 204, b: 214 },
    ],
  },
  gray: {
    id: 'gray',
    name: 'Grayscale',
    description: 'Publication-ready monochrome terrain relief',
    oceanBase: '#1e293b',
    landBase: '#94a3b8',
    stops: [
      { z: -8000, r: 20, g: 24, b: 30 },
      { z: -3000, r: 52, g: 60, b: 70 },
      { z: -1, r: 102, g: 112, b: 124 },
      { z: 0, r: 138, g: 144, b: 150 },
      { z: 1200, r: 178, g: 184, b: 190 },
      { z: 3200, r: 218, g: 222, b: 226 },
      { z: 5500, r: 248, g: 250, b: 252 },
    ],
  },
  viridis: {
    id: 'viridis',
    name: 'Viridis',
    description: 'Perceptually uniform scientific elevation ramp',
    oceanBase: '#281d4f',
    landBase: '#21918c',
    stops: [
      { z: -7000, r: 68, g: 1, b: 84 },
      { z: -3500, r: 65, g: 68, b: 135 },
      { z: -500, r: 42, g: 120, b: 142 },
      { z: 0, r: 34, g: 168, b: 132 },
      { z: 1200, r: 122, g: 209, b: 81 },
      { z: 3200, r: 214, g: 226, b: 46 },
      { z: 5500, r: 253, g: 231, b: 37 },
    ],
  },
  inferno: {
    id: 'inferno',
    name: 'Inferno',
    description: 'Thermal intensity topographic ramp',
    oceanBase: '#190c38',
    landBase: '#bb3754',
    stops: [
      { z: -7000, r: 12, g: 8, b: 38 },
      { z: -3500, r: 66, g: 10, b: 104 },
      { z: -500, r: 147, g: 38, b: 103 },
      { z: 0, r: 206, g: 68, b: 70 },
      { z: 1200, r: 242, g: 118, b: 32 },
      { z: 3000, r: 251, g: 182, b: 26 },
      { z: 5500, r: 252, g: 255, b: 164 },
    ],
  },
};

export function sampleCptRgb(paletteId: CptPalette, elevMeters: number): [number, number, number] {
  const stops = CPT_PALETTES[paletteId].stops;
  if (elevMeters <= stops[0].z) {
    return [stops[0].r, stops[0].g, stops[0].b];
  }
  const last = stops[stops.length - 1];
  if (elevMeters >= last.z) {
    return [last.r, last.g, last.b];
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (elevMeters >= a.z && elevMeters <= b.z) {
      const t = (elevMeters - a.z) / (b.z - a.z || 1);
      return [
        Math.round(a.r + (b.r - a.r) * t),
        Math.round(a.g + (b.g - a.g) * t),
        Math.round(a.b + (b.b - a.b) * t),
      ];
    }
  }
  return [last.r, last.g, last.b];
}

export interface DepthBin {
  label: string;
  min: number;
  max: number;
  color: string;
}

export const DEPTH_BINS: DepthBin[] = [
  { label: '0–35 km', min: 0, max: 35, color: '#ef4444' },
  { label: '35–70 km', min: 35, max: 70, color: '#f59e0b' },
  { label: '70–150 km', min: 70, max: 150, color: '#10b981' },
  { label: '150–300 km', min: 150, max: 300, color: '#06b6d4' },
  { label: '300+ km', min: 300, max: 9999, color: '#6366f1' },
];

export function getDepthColor(depthKm: number): string {
  for (const bin of DEPTH_BINS) {
    if (depthKm < bin.max) return bin.color;
  }
  return DEPTH_BINS[DEPTH_BINS.length - 1].color;
}
