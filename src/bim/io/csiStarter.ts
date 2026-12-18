import starterData from "./csiStarterData.json";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  normalizeSpecDocument,
  type SpecDocument,
  type SpecItem,
} from "./amspec";

export const CSI_DIVISION_TITLES: Readonly<Record<string, string>> = starterData.divisions;

/**
 * Create a fresh, Apache-2.0 clean CSI MasterFormat starter SpecDocument
 * (22 core sections across Divisions 03–31) ready for `.ambd` assignment and
 * `.amspec` / Project Manual export.
 */
export function createStarterSpecDocument(
  projectName = "",
  projectNumber = "",
): SpecDocument {
  const items = starterData.sections as readonly SpecItem[];
  return normalizeSpecDocument({
    format: AMSPEC_FORMAT,
    schemaVersion: AMSPEC_SCHEMA_VERSION,
    classification: "csi-masterformat",
    project: {
      name: projectName,
      number: projectNumber,
    },
    items,
  });
}

/** Return the human-readable CSI Division heading, or `"Division {div}"` fallback. */
export function divisionTitle(division: string): string {
  return CSI_DIVISION_TITLES[division] ?? `Div ${division}`;
}
