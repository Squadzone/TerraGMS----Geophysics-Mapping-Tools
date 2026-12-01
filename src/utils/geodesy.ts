const EARTH_RADIUS_KM = 6371;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function interpolateProfilePoints(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
  steps = 60
): Array<{ lon: number; lat: number; distKm: number }> {
  const totalKm = haversineKm(lon1, lat1, lon2, lat2);
  const pts: Array<{ lon: number; lat: number; distKm: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      lon: lon1 + (lon2 - lon1) * t,
      lat: lat1 + (lat2 - lat1) * t,
      distKm: totalKm * t,
    });
  }
  return pts;
}

/**
 * Projects a point (lon, lat) onto the local planar segment A->B.
 * Returns along-track distance (km), perpendicular offset (km), and whether it lies within [0, totalKm].
 */
export function projectPointOntoTransect(
  lon: number,
  lat: number,
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number
): { alongKm: number; perpKm: number; totalKm: number; inSegment: boolean } {
  const midLat = ((lat1 + lat2) / 2) * DEG2RAD;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos(midLat);

  const ax = 0;
  const ay = 0;
  const bx = (lon2 - lon1) * kmPerDegLon;
  const by = (lat2 - lat1) * kmPerDegLat;
  const px = (lon - lon1) * kmPerDegLon;
  const py = (lat - lat1) * kmPerDegLat;

  const abLen = Math.hypot(bx - ax, by - ay) || 1;
  const ux = bx / abLen;
  const uy = by / abLen;

  const alongKm = px * ux + py * uy;
  const perpKm = Math.abs(px * -uy + py * ux);

  return {
    alongKm,
    perpKm,
    totalKm: abLen,
    inSegment: alongKm >= 0 && alongKm <= abLen,
  };
}

export function formatCoord(val: number, axis: 'lon' | 'lat'): string {
  const abs = Math.abs(val).toFixed(2);
  if (axis === 'lon') {
    if (val > 0) return `${abs}°E`;
    if (val < 0) return `${abs}°W`;
    return `0.00°`;
  }
  if (val > 0) return `${abs}°N`;
  if (val < 0) return `${abs}°S`;
  return `0.00°`;
}

export function bearingDeg(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const f1 = lat1 * DEG2RAD;
  const f2 = lat2 * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return ((Math.atan2(y, x) * RAD2DEG) + 360) % 360;
}
