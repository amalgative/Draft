import { describe, expect, it } from "vitest";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  activeSpecItems,
  parseSpecDocument,
  serializeSpecDocument,
} from "./amspec";
import { createStarterSpecDocument } from "./csiStarter";

describe("amspec wire contract & CSI starter library", () => {
  it("builds a deterministic Apache-2.0 CSI MasterFormat starter library with >= 20 sections", () => {
    const doc = createStarterSpecDocument("Civic Library", "2026-04");
    expect(doc.format).toBe(AMSPEC_FORMAT);
    expect(doc.schemaVersion).toBe(AMSPEC_SCHEMA_VERSION);
    expect(doc.classification).toBe("csi-masterformat");
    expect(doc.items.length).toBeGreaterThanOrEqual(20);

    const ids = new Set(doc.items.map((i) => i.id));
    expect(ids.size).toBe(doc.items.length);
    for (const item of doc.items) {
      expect(item.status).toBe("active");
      expect(item.keynote.length).toBeGreaterThan(3);
    }

    // Two serializations produce byte-identical JSON with no timestamps (Invariant 11).
    const a = serializeSpecDocument(doc);
    const b = serializeSpecDocument(doc);
    expect(a).toBe(b);
  });

  it("round-trips through serializeSpecDocument and parseSpecDocument", () => {
    const original = createStarterSpecDocument("Harbor Pavilion", "2026-11");
    const raw = serializeSpecDocument(original);
    const parsed = parseSpecDocument(raw);
    expect(parsed.error).toBeNull();
    expect(parsed.doc).toEqual(original);
  });

  it("supports non-destructive pruning via excluded status while keeping sections intact", () => {
    const doc = createStarterSpecDocument();
    const updated = {
      ...doc,
      items: doc.items.map((item) =>
        item.code === "04 20 00" ? { ...item, status: "excluded" as const } : item,
      ),
    };
    expect(updated.items.some((i) => i.code === "04 20 00")).toBe(true);
    expect(activeSpecItems(updated).some((i) => i.code === "04 20 00")).toBe(false);
    expect(activeSpecItems(updated).length).toBe(updated.items.length - 1);
  });

  it("refuses malformed JSON and invalid schemas cleanly", () => {
    expect(parseSpecDocument("{not valid").doc).toBeNull();
    expect(parseSpecDocument("{not valid").error).toBeTruthy();
    expect(parseSpecDocument(JSON.stringify({ format: "wrong" })).doc).toBeNull();
  });
});
