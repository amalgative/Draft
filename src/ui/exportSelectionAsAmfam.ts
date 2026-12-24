import type { Drawing } from "../engine/scene/drawing";
import { exportBaseName } from "../state/documents";

/**
 * Lazy-load BIM `.amfam` builders and download the currently selected CAD entities
 * as a centered, ground-aligned custom BIM family (`.amfam`) file — keeping zero
 * static `src/bim/` imports inside `src/ui/`.
 */
export async function exportSelectionAsAmfam(drawing: Drawing): Promise<boolean> {
  const selected = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  if (selected.length === 0) return false;

  const [{ buildFamilyFromEntities }, { serializeAmfam }] = await Promise.all([
    import("../bim/element/familyCanvas"),
    import("../bim/element/customFamily"),
  ]);

  const base = exportBaseName(drawing) || "custom-family";
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom-family";
  const def = buildFamilyFromEntities(selected, {
    id: slug,
    name: base,
    discipline: "furniture",
    ifcClass: "IfcFurnishingElement",
  });
  if (!def) return false;

  const json = serializeAmfam([def]);
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = [slug, ".amfam"].join("");
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless/jsdom
    }
  }
  return true;
}
