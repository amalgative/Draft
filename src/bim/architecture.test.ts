import { describe, expect, it } from "vitest";

const ENGINE_SOURCES = import.meta.glob("../engine/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("BIM ADR B2 architectural boundary", () => {
  it("keeps src/engine/ completely free of imports from src/bim/", () => {
    const offenders: string[] = [];
    const importRe = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
    for (const [file, src] of Object.entries(ENGINE_SOURCES)) {
      if (file.includes(".test.")) continue;
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(src))) {
        const spec = m[1];
        if (spec.includes("/bim/") || spec.endsWith("/bim") || spec.startsWith("../bim")) {
          offenders.push(`${file} -> ${spec}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
