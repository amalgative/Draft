/**
 * Shared Coordinates & Georeferencing (BIM 3.0 Phase D).
 *
 * Maps between local Project Base Point coordinates (mm) and Survey / Map
 * coordinates (Easting, Northing, Elevation, True North rotation, CRS metadata)
 * with exact IFC4 `IFCMAPCONVERSION` / `IFCPROJECTEDCRS` interoperability.
 */

export interface SharedCoordinates {
  readonly projectBasePoint: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly surveyPoint: {
    readonly easting: number;
    readonly northing: number;
    readonly elevation: number;
  };
  /** Clockwise angle from Project North (+Y) to True North (degrees). */
  readonly trueNorthDeg: number;
  readonly crsName?: string;
  readonly geodeticDatum?: string;
  readonly verticalDatum?: string;
  readonly mapScale?: number;
}

export const DEFAULT_SHARED_COORDINATES: SharedCoordinates = {
  projectBasePoint: { x: 0, y: 0, z: 0 },
  surveyPoint: { easting: 0, northing: 0, elevation: 0 },
  trueNorthDeg: 0,
};

export function isGeoreferenced(coords: SharedCoordinates | undefined): boolean {
  if (!coords) return false;
  if (coords.crsName && coords.crsName.trim().length > 0) return true;
  if (Math.abs(coords.trueNorthDeg) > 1e-6) return true;
  return (
    Math.abs(coords.surveyPoint.easting) > 1e-6 ||
    Math.abs(coords.surveyPoint.northing) > 1e-6 ||
    Math.abs(coords.surveyPoint.elevation) > 1e-6
  );
}

/** Convert clockwise True North rotation (deg) to IFC4 `IFCMAPCONVERSION` X-axis direction cosines. */
export function mapConversionAxes(trueNorthDeg: number): {
  xAxisAbscissa: number;
  xAxisOrdinate: number;
} {
  const rad = (-trueNorthDeg * Math.PI) / 180;
  return {
    xAxisAbscissa: Math.cos(rad),
    xAxisOrdinate: Math.sin(rad),
  };
}

/** Recover clockwise True North angle (deg) from IFC4 `IFCMAPCONVERSION` X-axis direction cosines. */
export function trueNorthDegFromAxes(xAxisAbscissa: number, xAxisOrdinate: number): number {
  if (!Number.isFinite(xAxisAbscissa) || !Number.isFinite(xAxisOrdinate)) return 0;
  const deg = (-Math.atan2(xAxisOrdinate, xAxisAbscissa) * 180) / Math.PI;
  const norm = ((deg % 360) + 360) % 360;
  return norm > 180 ? norm - 360 : norm;
}

/** Transform a local model-space point (mm) into Survey / Map coordinates. */
export function projectToSurvey(
  local: { readonly x: number; readonly y: number; readonly z: number },
  coords: SharedCoordinates,
): { easting: number; northing: number; elevation: number } {
  const scale = coords.mapScale && coords.mapScale > 0 ? coords.mapScale : 1;
  const dx = (local.x - coords.projectBasePoint.x) * scale;
  const dy = (local.y - coords.projectBasePoint.y) * scale;
  const dz = local.z - coords.projectBasePoint.z;
  const { xAxisAbscissa: c, xAxisOrdinate: s } = mapConversionAxes(coords.trueNorthDeg);
  return {
    easting: coords.surveyPoint.easting + dx * c - dy * s,
    northing: coords.surveyPoint.northing + dx * s + dy * c,
    elevation: coords.surveyPoint.elevation + dz,
  };
}

/** Transform a Survey / Map point back into local model-space coordinates (mm). */
export function surveyToProject(
  world: { readonly easting: number; readonly northing: number; readonly elevation: number },
  coords: SharedCoordinates,
): { x: number; y: number; z: number } {
  const scale = coords.mapScale && coords.mapScale > 0 ? coords.mapScale : 1;
  const dx = world.easting - coords.surveyPoint.easting;
  const dy = world.northing - coords.surveyPoint.northing;
  const dz = world.elevation - coords.surveyPoint.elevation;
  const { xAxisAbscissa: c, xAxisOrdinate: s } = mapConversionAxes(coords.trueNorthDeg);
  return {
    x: coords.projectBasePoint.x + (dx * c + dy * s) / scale,
    y: coords.projectBasePoint.y + (-dx * s + dy * c) / scale,
    z: coords.projectBasePoint.z + dz,
  };
}
