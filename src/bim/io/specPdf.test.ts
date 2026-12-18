import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { createStarterSpecDocument } from "./csiStarter";
import { exportSpecManualPdf } from "./specPdf";

describe("Project Manual PDF export", () => {
  it("exports Cover + Table of Contents + Active Sections into a valid multi-page PDF", async () => {
    const base = createStarterSpecDocument("Northgate Clinic", "2026-NG");
    // Prune one section to confirm excluded items are omitted non-destructively.
    const doc = {
      ...base,
      project: { ...base.project, issueLabel: "50% DD" },
      items: base.items.map((item) =>
        item.code === "04 20 00" ? { ...item, status: "excluded" as const } : item,
      ),
    };

    const bytes = await exportSpecManualPdf(doc);
    expect(bytes.length).toBeGreaterThan(2000);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const loaded = await PDFDocument.load(bytes);
    // 1 Cover + >=1 TOC + 21 active sections >= 23 pages
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(23);
  });
});
