import type { RegionPreset } from '../types/geophysics';
import indonesiaFaults from './indonesia-faults.json';

export interface PlateBoundarySegment {
  type: 'subduction' | 'thrust' | 'ridge' | 'transform';
  name: string;
  coords: Array<[number, number]>;
}

// Accurate Indonesian Subduction Trenches, Back-Arc Thrusts, and PuSGeN Active Fault Systems
// Sources: PuSGeN (Irsyam et al., 2020), Supartoyo (2017 Kalimantan), PHIVOLCS (2020)
export const PLATE_BOUNDARIES: PlateBoundarySegment[] =
  indonesiaFaults as PlateBoundarySegment[];

export const REGION_PRESETS: RegionPreset[] = [
  {
    id: 'indonesia-all',
    name: 'Indonesia Archipelago',
    subtitle: '90°E–144°E · 14°S–8°N',
    region: { west: 90, east: 144, south: -14, north: 8 },
    projection: 'M',
    crossSection: { lon1: 103.5, lat1: -10.5, lon2: 109.5, lat2: -4.5, widthKm: 240 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'sumatra-andaman',
    name: 'Sumatra–Andaman',
    subtitle: '91°E–107°E · 7°S–7°N',
    region: { west: 91, east: 107, south: -7, north: 7 },
    projection: 'M',
    crossSection: { lon1: 97.5, lat1: -2.0, lon2: 102.0, lat2: 1.2, widthKm: 240 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'sunda-west-java',
    name: 'Sunda Strait & West Java',
    subtitle: '102°E–110°E · 10°S–4°S',
    region: { west: 102, east: 110, south: -10, north: -4 },
    projection: 'M',
    crossSection: { lon1: 104.2, lat1: -9.6, lon2: 108.5, lat2: -5.2, widthKm: 200 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'java-bali',
    name: 'Central & East Java – Bali',
    subtitle: '108°E–117°E · 11°S–5°S',
    region: { west: 108, east: 117, south: -11, north: -5 },
    projection: 'M',
    crossSection: { lon1: 111.0, lat1: -10.5, lon2: 111.8, lat2: -5.5, widthKm: 220 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'nusa-tenggara',
    name: 'Nusa Tenggara & Flores',
    subtitle: '115°E–126°E · 12°S–6°S',
    region: { west: 115, east: 126, south: -12, north: -6 },
    projection: 'M',
    crossSection: { lon1: 116.4, lat1: -10.5, lon2: 116.5, lat2: -7.0, widthKm: 200 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'sulawesi',
    name: 'Sulawesi & Palu–Koro',
    subtitle: '117°E–126°E · 6°S–3°N',
    region: { west: 117, east: 126, south: -6, north: 3 },
    projection: 'M',
    crossSection: { lon1: 118.5, lat1: -0.5, lon2: 122.5, lat2: -0.5, widthKm: 200 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'maluku-banda',
    name: 'Banda Sea & Maluku',
    subtitle: '124°E–134°E · 9°S–2°N',
    region: { west: 124, east: 134, south: -9, north: 2 },
    projection: 'M',
    crossSection: { lon1: 125.0, lat1: -7.2, lon2: 130.5, lat2: -6.2, widthKm: 240 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'halmahera',
    name: 'Molucca Sea & Halmahera',
    subtitle: '124°E–130°E · 2°S–5°N',
    region: { west: 124, east: 130, south: -2, north: 5 },
    projection: 'M',
    crossSection: { lon1: 124.5, lat1: 1.5, lon2: 128.5, lat2: 1.5, widthKm: 200 },
    earthquakes: [],
    mechanisms: [],
  },
  {
    id: 'papua',
    name: 'Papua & Cenderawasih',
    subtitle: '131°E–142°E · 7°S–0.5°N',
    region: { west: 131, east: 142, south: -7, north: 0.5 },
    projection: 'M',
    crossSection: { lon1: 135.5, lat1: -0.5, lon2: 135.5, lat2: -4.5, widthKm: 200 },
    earthquakes: [],
    mechanisms: [],
  },
];
