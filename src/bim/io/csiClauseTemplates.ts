import { divisionFromCode, type SpecDocument } from "./amspec";
import presetData from "./csiClauseTemplatesData.json";

export interface CsiClauseTemplate {
  readonly code: string;
  readonly division: string;
  readonly title: string;
  readonly keynote: string;
  readonly general: string;
  readonly products: string;
  readonly execution: string;
  readonly submittals: readonly string[];
}

export const STANDARD_SUBMITTAL_CHIPS = [
  "Product Data",
  "Shop Drawings",
  "Samples",
  "Mockup",
  "Warranty",
  "Test Reports",
] as const;

export const CSI_CATALOG_PRESETS: readonly CsiClauseTemplate[] = presetData;

export function findCsiTemplateForCode(code: string): CsiClauseTemplate | undefined {
  const clean = code.trim().replace(/\s+/g, " ");
  const exact = CSI_CATALOG_PRESETS.find((t) => t.code === clean);
  if (exact) return exact;
  const div = divisionFromCode(clean);
  return CSI_CATALOG_PRESETS.find((t) => t.division === div);
}

export interface SpecCompletenessSummary {
  readonly activeCount: number;
  readonly threePartCount: number;
  readonly withSubmittalsCount: number;
  readonly submittalTotal: number;
  readonly completenessPct: number;
}

export function computeSpecCompleteness(doc: SpecDocument | null): SpecCompletenessSummary {
  if (!doc) {
    return { activeCount: 0, threePartCount: 0, withSubmittalsCount: 0, submittalTotal: 0, completenessPct: 0 };
  }
  const active = doc.items.filter((i) => i.status === "active");
  const threePartCount = active.filter((i) => i.mode === "threePart").length;
  const withSubmittalsCount = active.filter((i) => (i.metadata.submittals?.length ?? 0) > 0).length;
  const submittalTotal = active.reduce((acc, i) => acc + (i.metadata.submittals?.length ?? 0), 0);
  const completedScore = active.reduce((acc, i) => {
    let pts = 0;
    const hasText =
      i.mode === "threePart"
        ? Boolean(i.parts?.general?.trim() || i.parts?.products?.trim() || i.parts?.execution?.trim())
        : Boolean(i.outlineNotes?.trim());
    if (hasText) pts += 0.5;
    if ((i.metadata.submittals?.length ?? 0) > 0) pts += 0.5;
    return acc + pts;
  }, 0);
  const completenessPct = active.length > 0 ? Math.round((completedScore / active.length) * 100) : 0;
  return {
    activeCount: active.length,
    threePartCount,
    withSubmittalsCount,
    submittalTotal,
    completenessPct,
  };
}

function csvCell(val: string): string {
  if (/[",\n\r]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

export function buildSubmittalLogCsv(doc: SpecDocument | null): string {
  const header = ["Code", "Section", "Keynote", "Submittal", "Manufacturer", "Product", "Status"].join(",");
  if (!doc) return header + "\n";
  const rows: string[] = [header];
  for (const item of doc.items) {
    if (item.status !== "active") continue;
    const subs = item.metadata.submittals ?? [];
    if (subs.length === 0) continue;
    for (const sub of subs) {
      rows.push(
        [
          csvCell(item.code),
          csvCell(item.title),
          csvCell(item.keynote),
          csvCell(sub),
          csvCell(item.metadata.manufacturer ?? ""),
          csvCell(item.metadata.product ?? ""),
          csvCell(item.status),
        ].join(","),
      );
    }
  }
  return rows.join("\n") + "\n";
}
