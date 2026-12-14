/**
 * Which DXF release to write (spec.md §13.2).
 *
 * Extracted from `dxf.ts` as a pure leaf module so settings/commands can read
 * the version type and default without pulling the entire DXF writer into the
 * initial bundle. Re-exported by `dxf.ts`.
 */
export type DxfVersion = "R12" | "R2000";

/** The default, and the one thing to change to put R12 back in front. */
export const DEFAULT_DXF_VERSION: DxfVersion = "R2000";
