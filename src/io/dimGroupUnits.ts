/**
 * ⚠ A LEAF: `dimStyleImport` (the readers) and `dwgExportDimensions` (the
 * writers) both need it, and the first imports the second.
 */

/**
 * ⛔⛔ **A DIMSTYLE group in DXF's angle range holds DEGREES** (0.6.7) — group
 * 50, `DIMJOGANG`, the only one a dimension style has there — while §20.4.68's
 * DWG field and the `$DIMJOGANG` header variable (group 40) hold RADIANS.
 *
 * ⚠⚠ Settled from primary sources, since no reference-application DXF writes
 * the group (every corpus style holds the default and omits it):
 * - DXF's own rule: groups 50–58 are angles in degrees, everywhere;
 * - **LibreDWG**, an independent implementation of both formats: its DXF
 *   writer passes a DWG `BD` with group 50–54 through `rad2deg`
 *   (`out_dxf.c`'s `VALUE_BD`, which `FIELD_BD0 (DIMJOGANG, 50)` uses), and
 *   its reader converts 50–55 back with `deg2rad` (`in_dxf.c`);
 * - the reference application's own DXFs write `$DIMJOGANG` (group 40, not an
 *   angle group) as `0.7853981633974483` — radians, as the DWG — so the unit
 *   follows the GROUP, not the variable;
 * - ezdxf 1.4.4 declares `dimjogang` at group 50 with default `90`: a value in
 *   degrees (its default is not the format's 45°, but its unit is degrees).
 * ⚠ Draft wrote and read radians here until 0.6.7: self-consistent, and a
 * 45° jog reached every other reader as 0.785°.
 *
 * `DSTYLE` xdata names a variable by the same group code, so it holds degrees
 * too — in a DWG's EED as in a DXF.
 */
export const ACAD_DIMSTYLE_DEGREE_GROUPS: ReadonlySet<number> = new Set([50]);

/** A DIMSTYLE or `DSTYLE` group's number as Draft holds it: degrees to radians for an angle group. */
export function acadDimGroupValue(code: number, value: number): number {
  return ACAD_DIMSTYLE_DEGREE_GROUPS.has(code) ? (value * Math.PI) / 180 : value;
}

/** The inverse, for a writer: radians to degrees for an angle group. */
export function acadDimGroupWritten(code: number, value: number): number {
  return ACAD_DIMSTYLE_DEGREE_GROUPS.has(code) ? (value * 180) / Math.PI : value;
}
