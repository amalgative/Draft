import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";
import {
  ASSISTANT_PROVIDERS,
  FREE,
  isBuilt,
  needsDrawingConsent,
  providerById,
  type ProviderId,
} from "./providers";

/**
 * §7.3's provider table — the shape, before any row does anything.
 *
 * ⚠ The point of gating a table that asks nothing is that **the invariants are
 * cheap now and expensive to retrofit** once four implementations exist.
 */

/**
 * ⚠⚠ **Declared, so this file cannot pass VACUOUSLY.** Several cases below are
 * about rows whose `ask` works, and with none built they would hold trivially —
 * *a floor under remaining work is crossed by success*. **A row landing changes
 * this number and gives those cases teeth in the same commit.**
 *
 * ⚠ 1 until 2026-09-06 (`local`), 2 from 2026-09-19 (`claude`). `openai` and
 * `google` are still `ask: null`.
 */
const BUILT_TODAY = 2;

describe("the table is complete and says what it does not do", () => {
  it("has the four that were named, and no others", () => {
    expect(ASSISTANT_PROVIDERS.map((p) => p.id).sort()).toEqual([
      "claude",
      "google",
      "local",
      "openai",
    ] satisfies ProviderId[]);
  });

  it("ids are unique", () => {
    const ids = ASSISTANT_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("⚠ the built rows are counted, and the count is DECLARED rather than assumed", () => {
    expect(ASSISTANT_PROVIDERS.filter(isBuilt).length).toBe(BUILT_TODAY);
  });

  /**
   * ⚠⚠ **`built` cannot lie any more.** It was a boolean a row declared about
   * itself; it is derived from `ask` now, so a row claiming to be built must
   * have something to call.
   */
  it("built means there is an implementation, not a flag", () => {
    for (const p of ASSISTANT_PROVIDERS) {
      expect(isBuilt(p), p.id).toBe(p.ask !== null);
    }
  });

  it("providerById refuses a name that is not one", () => {
    expect(providerById("ollama")).toBeNull();
    expect(providerById("")).toBeNull();
    expect(providerById("local")?.id).toBe("local");
  });
});

describe("⚠⚠ leavesTheMachine is a property, and every row states it", () => {
  /**
   * ⚠ `tsc` catches an omitted field, and a row built dynamically or cast with
   * `as` would slip past it. This reads the VALUE, so an `undefined` that
   * type-checks still fails.
   */
  it("every row has a real boolean, never undefined", () => {
    for (const p of ASSISTANT_PROVIDERS) {
      expect(typeof p.leavesTheMachine, p.id).toBe("boolean");
      expect(typeof p.needsKey, p.id).toBe("boolean");
    }
  });

  it("consent follows the property, not the id", () => {
    for (const p of ASSISTANT_PROVIDERS) {
      expect(needsDrawingConsent(p), p.id).toBe(p.leavesTheMachine);
    }
  });

  /**
   * ⚠⚠ **THE ONE THAT WOULD ACTUALLY CATCH THE MISTAKE.** The hazard is not a
   * missing field — it is consent code that asks whether the id is `"local"`.
   * **An id comparison is correct until a second local runner exists**, and
   * wrong in the direction that sends a drawing off the machine.
   */
  it("no source outside this file decides consent by comparing an id to \"local\"", () => {
    const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}${e.name}`;
        if (e.isDirectory()) walk(`${full}/`);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
          // ⚠⚠ COMMENTS STRIPPED FIRST. `providers.ts` says "never `id ===
          // \"local\"`" in its own prose, and the first version of this scan
          // reported that sentence as the offender — a detector reading the
          // argument against the defect as an instance of it.
          const text = stripComments(readFileSync(full, "utf8"));
          if (/===\s*"local"|"local"\s*===/.test(text)) offenders.push(full.slice(SRC.length));
        }
      }
    };
    walk(SRC);
    expect(offenders, "decide by leavesTheMachine, not by the provider's name").toEqual([]);
  });
});

/** ⚠ Line count preserved is not needed here — only whether a MATCH survives. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("⚠⚠ a price is a MEASUREMENT and carries its date", () => {
  it("free is distinct from unknown", () => {
    // ⚠ `null` means the prices have not been read. It does not mean free, and a
    // panel that showed 0 for it would be inventing a figure.
    expect(providerById("local")?.pricing).toBe(FREE);
    /**
     * ⛔ **THIS NAMED `"claude"` AND BROKE THE DAY THAT ROW WAS PRICED**
     * (2026-09-19). The claim is that the two states are DISTINCT, not that any
     * particular vendor is in one of them — so it reads the table for a row that
     * is still unpriced rather than asserting which row that is.
     */
    const unpriced = ASSISTANT_PROVIDERS.filter((p) => p.pricing === null);
    const nothingLeft = "every row is priced — this case has nothing left to compare";
    expect(unpriced.length, nothingLeft).toBeGreaterThan(0);
    for (const p of unpriced) expect(p.pricing, p.id).not.toBe(FREE);
  });

  it("⚠ a row that is BUILT must carry dated prices or be free", () => {
    const built = ASSISTANT_PROVIDERS.filter(isBuilt);
    expect(built.length, "BUILT_TODAY is stale — update it and re-read this case").toBe(
      BUILT_TODAY,
    );
    for (const p of built) {
      expect(p.pricing, `${p.id} is built with no pricing`).not.toBeNull();
      if (p.pricing !== FREE && p.pricing !== null) {
        expect(p.pricing.pricedOn, `${p.id} has prices with no date`).toMatch(
          /^\d{4}-\d{2}-\d{2}$/,
        );
        expect(p.pricing.model.length, `${p.id} names no model`).toBeGreaterThan(0);
      }
    }
  });
});
