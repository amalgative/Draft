import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { refusalKeyStatus } from "@amalgative/geometry-kernel";

/**
 * ⚠⚠ **A GREEN SUITE AFTER A DEPENDENCY BUMP IS AMBIGUOUS.**
 *
 * Moving the kernel pin from `cc664211` to `75c421ea` (ten commits, 2026-09-17)
 * changed nothing in 10,929 tests. That is the outcome wanted **and it is exactly
 * what a pin that never actually moved looks like** — `npm install` reads
 * `node_modules/.package-lock.json`, and a reflinked tree lies in it, so a
 * SUCCESSFUL install can do nothing at all.
 *
 * ▶ So this records a **second observable**: something true of the new kernel and
 * false of the old one, checked against what is INSTALLED rather than what
 * `package.json` asks for. The two disagreeing is the failure this exists to name.
 */
const PKG = JSON.parse(readFileSync("package.json", "utf8")) as {
  dependencies: Record<string, string>;
};

describe("⚠ the kernel that is INSTALLED is the kernel that was asked for", () => {
  it("⚠ package.json pins a full 40-character sha", () => {
    const spec = PKG.dependencies["@amalgative/geometry-kernel"];
    expect(spec, "the kernel dependency vanished").toBeDefined();
    // ⚠ A short sha resolves and then drifts — git will happily fetch a prefix.
    expect(spec).toMatch(/#[0-9a-f]{40}$/);
  });

  /**
   * ⛔⛔ **The lock, the pin and the INSTALLED package agree on the kernel** (2026-10-18).
   *
   * Written for the move to the public repository (`tools/kernelSwitch.mjs`), whose
   * code is the private kernel's and whose observable difference is therefore its
   * `license` field, LicenseRef- before and Apache-2.0 after. Asked generally rather
   * than as either literal, so it holds on both sides of the switch and on every pin
   * move after it: the lock must resolve the sha `package.json` asks for, and what is
   * on disk must carry the licence and version the lock recorded. A switch that moved
   * the lock and not the install fails here, before the notices tool reads the stale
   * licence and refuses for a reason that names neither.
   */
  it("⛔⛔ the lock resolves the pinned sha, and the installed kernel is the one it recorded", () => {
    const spec = PKG.dependencies["@amalgative/geometry-kernel"];
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
      packages: Record<string, { version: string; resolved: string; license?: string }>;
    };
    const row = lock.packages["node_modules/@amalgative/geometry-kernel"];
    expect(row, "package-lock.json has no kernel entry").toBeDefined();
    expect(row.resolved.split("#")[1], "the lock resolves a different sha from the one package.json pins").toBe(
      spec.split("#")[1],
    );
    const installed = JSON.parse(
      readFileSync("node_modules/@amalgative/geometry-kernel/package.json", "utf8"),
    ) as { version: string; license?: string };
    const why = "the installed kernel is not the one the lock records — run npm ci";
    expect(installed.version, why).toBe(row.version);
    expect(installed.license, why).toBe(row.license);
  });

  /**
   * ⛔⛔ **THE SECOND OBSERVABLE.** `geometry.refuse.trimRunsAlongSeam` was added
   * by the ten commits this pin move brought in; it does not exist at `cc664211`.
   * If the install silently kept the old tree, this file is where it says so —
   * rather than in a subtle geometry difference nobody looks for.
   *
   * ⚠ Reading the installed source, not importing it: the refusal table is data
   * and this must fail LOUDLY on absence rather than throw on an import.
   */
  it("⛔⛔ the installed kernel KNOWS a refusal the OLD pin did not have", () => {
    /**
     * ⚠⚠ Review list 5.5. This grepped refusal.ts's TEXT for the key, and the
     * kernel RETIRED the key on 2026-09-18 while keeping its literal in
     * `RETIRED_REFUSAL_KEYS` — so the grep passed at every pin since, and the
     * kernel's own note names this guard as the trap. Asked as DATA instead:
     * at `cc664211` the key is "unknown"; added it is "live"; retired it is
     * "retired". Either of the last two proves the install moved.
     */
    const status = refusalKeyStatus("geometry.refuse.trimRunsAlongSeam");
    expect(
      status,
      "the installed kernel predates the 2026-09-17 pin move — the install did nothing. " +
        "npm reads node_modules/.package-lock.json and a copied tree lies in it.",
    ).not.toBe("unknown");
  });

  /**
   * ⛔⛔ **THE SECOND OBSERVABLE FOR THE 2026-09-23 MOVE, `db442e8` → `73ec76e`.**
   * The kernel's `d2dc042` began pushing `step.lost.looseGeometry`; at `db442e8`
   * the key does not exist. The check is the PUSH SITE, not the name — a name
   * can survive in a comment about its own deletion, which is how Draft once
   * read `unitNotApplied` as emitted (see the note above `STEP_LOSS`).
   *
   * ⚠ The observable above is kept: it is still true, and a tree older than
   * BOTH moves fails both, which says how far back the install fell.
   */
  it("⛔⛔ the installed kernel pushes a loss key the 0.0.2 pin did not have", () => {
    const src = readFileSync(
      "node_modules/@amalgative/geometry-kernel/src/step/import.ts",
      "utf8",
    );
    expect(
      src.includes('lost.push("step.lost.looseGeometry")'),
      "the installed kernel predates the 2026-09-23 pin move to 73ec76e — the install did nothing. " +
        "npm reads node_modules/.package-lock.json and a copied tree lies in it.",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **THE SECOND OBSERVABLE FOR THE 2026-09-24 MOVE, `73ec76e` → `6f75b29`.**
   * The kernel's `e364a1f` gave the `nurbs` surface a `periods` field, filled
   * where it is read; at `73ec76e` that line does not exist (checked against a
   * `git archive` of both). The behavioural observable is a triangle count —
   * `bspline-refkernel.step` 1,352 → 188 at 0.05 mm — which nothing pins exactly, so
   * this is the one that says the install did nothing.
   */
  it("⛔⛔ the installed kernel gives a B-spline surface its periods, which 73ec76e did not", () => {
    const src = readFileSync("node_modules/@amalgative/geometry-kernel/src/step/surface.ts", "utf8");
    expect(
      src.includes("periods: nurbsPeriods(surface.value)"),
      "the installed kernel predates the 2026-09-24 pin move to 6f75b29 — the install did nothing. " +
        "npm reads node_modules/.package-lock.json and a copied tree lies in it.",
    ).toBe(true);
  });

  /**
   * ⚠ Draft MAPS that refusal to its own sentence, so a drafter meets Draft's
   * words rather than `stepUnmapped` naming a raw key. The mapping and the key it
   * points at must both exist — a mapping to a missing key renders as nothing.
   */
  it("⚠ Draft maps the new refusal, and the sentence it maps to exists", () => {
    const map = readFileSync("src/commands/file/importFormats.ts", "utf8");
    expect(map).toContain('"geometry.refuse.trimRunsAlongSeam": "fileImport.refuse.stepTrimAlongSeam"');
    const cat = readFileSync("src/i18n/catalog.ts", "utf8");
    expect(cat, "the mapping points at a catalogue key that is not there").toContain(
      '"fileImport.refuse.stepTrimAlongSeam"',
    );
    // ⚠ PINNED, so it tells you (review list 5.5): the kernel retired this
    // refusal on 2026-09-18, so the mapping above can no longer fire. Kept for
    // a file read by an older install; the day this says "live" again, the
    // kernel brought it back and the mapping is current, not dead.
    expect(refusalKeyStatus("geometry.refuse.trimRunsAlongSeam")).toBe("retired");
  });
});
