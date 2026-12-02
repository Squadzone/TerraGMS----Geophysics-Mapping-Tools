declare module 'magvar' {
  export interface MagneticFieldResult {
    declination: number;
    inclination: number;
    x: number;
    y: number;
    z: number;
    h: number;
    f: number;
    decimalYear: number;
  }

  export function magvar(
    latitude: number,
    longitude: number,
    altitudeKm?: number,
    when?: number | Date
  ): number;

  export function magneticField(
    latitude: number,
    longitude: number,
    altitudeKm?: number,
    when?: number | Date
  ): MagneticFieldResult;

  export function calculateMagneticField(
    decimalYear: number,
    latitude: number,
    longitude: number,
    altitudeKm?: number
  ): MagneticFieldResult;

  export const MODEL_EPOCH: number;
  export const MODEL_VALID_UNTIL: number;
}
