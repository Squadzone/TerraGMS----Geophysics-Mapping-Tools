export interface RegionBounds {
  west: number;
  east: number;
  south: number;
  north: number;
}

export type ProjectionType = 'M' | 'Q' | 'N' | 'G';

export type BasemapId =
  | 'esri-satellite'
  | 'esri-topo'
  | 'esri-ocean'
  | 'osm'
  | 'opentopo'
  | 'gmt-terrain';

export type CptPalette =
  | 'etopo1'
  | 'relief'
  | 'geo'
  | 'abyss'
  | 'gray'
  | 'viridis'
  | 'inferno';

export type FrameStyle = 'fancy' | 'plain' | 'none';

export type BmkgFeedType = 'ql' | 'terkini' | 'dirasakan';

export interface EarthquakeEvent {
  id: string;
  lon: number;
  lat: number;
  depth: number;
  mag: number;
  time: string;
  place: string;
  source: 'BMKG' | 'Preset' | 'Custom';
  status?: string;
  fase?: string;
  felt?: string;
  potential?: string;
}

export interface FocalMechanism {
  id: string;
  lon: number;
  lat: number;
  depth: number;
  mag: number;
  strike: number;
  dip: number;
  rake: number;
  label: string;
  color: string;
  size: number;
}

export interface CrossSectionLine {
  enabled: boolean;
  lon1: number;
  lat1: number;
  lon2: number;
  lat2: number;
  widthKm: number;
}

export type WaypointCategory = 'station' | 'rupture' | 'landslide' | 'outcrop' | 'post';

export interface FieldWaypoint {
  id: string;
  lon: number;
  lat: number;
  elevationM?: number;
  accuracyM?: number;
  category: WaypointCategory;
  name: string;
  note: string;
  strike?: number;
  dip?: number;
  time: string;
}

export interface RulerMeasure {
  enabled: boolean;
  lon1: number;
  lat1: number;
  lon2: number;
  lat2: number;
}

export interface MapConfig {
  title: string;
  presetId: string;
  basemap: BasemapId;
  region: RegionBounds;
  projection: ProjectionType;
  frameStyle: FrameStyle;
  cpt: CptPalette;
  showTopography: boolean;
  hillshade: boolean;
  sunAzimuth: number;
  sunAltitude: number;
  exaggeration: number;
  showContours: boolean;
  showCoastlines: boolean;
  showBorders: boolean;
  showPlateBoundaries: boolean;
  showGrid: boolean;
  showColorbar: boolean;
  showScaleBar: boolean;
  showSeismicity: boolean;
  showFocalMechanisms: boolean;
  showWaypoints: boolean;
  minMag: number;
  maxDepth: number;
  eqScale: number;
  paperDark: boolean;
}

export interface RegionPreset {
  id: string;
  name: string;
  subtitle: string;
  region: RegionBounds;
  projection: ProjectionType;
  crossSection: Omit<CrossSectionLine, 'enabled'>;
  earthquakes: EarthquakeEvent[];
  mechanisms: FocalMechanism[];
}

export type AlertTargetMode = 'region' | 'gps-radius' | 'both';

export interface AlertRuleConfig {
  enabled: boolean;
  targetMode: AlertTargetMode;
  feed: BmkgFeedType;
  minMag: number;
  maxDepth: number;
  radiusKm: number;
  userLon: number;
  userLat: number;
  hasGpsFix: boolean;
  pollIntervalSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  systemNotifEnabled: boolean;
}

export interface EarthquakeAlertItem {
  id: string;
  event: EarthquakeEvent;
  detectedAt: string;
  matchedBy: 'region' | 'gps-radius' | 'both' | 'test';
  distanceKm?: number;
  backAzimuthDeg?: number;
  pgaGal?: number;
  mmiEstimate?: number;
  read: boolean;
}

