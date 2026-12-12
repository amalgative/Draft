import { describe, expect, it } from "vitest";
import {
  ACTIVITY_PANELS,
  VISIBLE_PANELS,
  isPanelEnabled,
  panelUnavailableKey,
  type ActivityPanelDef,
} from "./panels";
import type { Stage } from "../licensing/core/stage.ts";
import { CATALOG } from "../i18n/catalog";

/**
 * **A panel's refusal must name the right REASON** (spec.md §11.1, §16.3's
 * lesson applied one surface over).
 *
 * ⚠⚠ **Both refusals hardcoded *"not built yet"* until 2026-09-01, and the
 * condition they hang off answers a different question.** `isPanelEnabled` is
 * `enabled(stage, channel)` = `visible && (shipped || preview)`, so it is false
 * for three distinct reasons:
 *
 * | stage | `stage.ts` says | is it built? |
 * |---|---|---|
 * | `planned` | *"Not built"* | no |
 * | `preview` | *"Built enough to try"* | **YES** |
 * | `internal` | *"Never visible outside a dev build"* | **YES** |
 *
 * Telling a drafter that something built is *not built* is exactly the failure
 * `UCS`'s own two refusals made — one of them false for months — and the thing
 * that made it survive was that **nothing tested either sentence**.
 *
 * ⚠ **This could not lie yet, and that is why the guard is here rather than a
 * fix alone.** Today the only non-`shipped` panel is the node graph at
 * `planned`, and on the `beta` channel `visible()` filters it out before a
 * command is ever built — so the sentence was unreachable in this build and
 * TRUE in a dev one. **The `preview` branch has no live instance to exercise
 * it**, which is precisely the shape that rots unseen, so it is exercised here
 * against the stage vocabulary itself rather than against today's panels.
 */

const asStage = (stage: Stage): ActivityPanelDef => ({
  id: "probe",
  icon: "nodegraph",
  stage,
  reason: "fixture",
});

describe("the refusal names why, and 'not built' is only one of the reasons", () => {
  it("says NOT BUILT only for `planned`", () => {
    expect(panelUnavailableKey(asStage("planned"))).toEqual({
      command: "panelCmd.refuse.notBuilt",
      rail: "shell.panel.notBuilt",
    });
  });

  it("says NOT IN THIS BUILD for the stages that ARE built", () => {
    // The branch with no live instance. `preview` is "built enough to try" and
    // `internal` is built too — a release build hides both, and hiding is not
    // the same claim as not existing.
    for (const stage of ["preview", "internal"] as const) {
      expect(panelUnavailableKey(asStage(stage)), stage).toEqual({
        command: "panelCmd.refuse.notInThisBuild",
        rail: "shell.panel.notInThisBuild",
      });
    }
  });

  it("covers every stage in the vocabulary, so a new one cannot be silently missed", () => {
    // ⚠ `shipped` never reaches this function — `isPanelEnabled` is true — but
    // it must still resolve rather than throw, and the list below is what makes
    // this test fail if `Stage` gains a fifth member the mapping has not
    // considered. Without it the mapping's `else` would quietly absorb it.
    const stages: Stage[] = ["shipped", "preview", "planned", "internal"];
    for (const s of stages) {
      const k = panelUnavailableKey(asStage(s));
      expect(Object.keys(CATALOG), `${s} names a key the catalogue lacks`).toContain(k.command);
      expect(Object.keys(CATALOG), `${s} names a key the catalogue lacks`).toContain(k.rail);
    }
  });

  it("keeps the command and the rail saying the SAME thing", () => {
    // Two surfaces, one sentence. They drifted apart once already in this
    // codebase's history — the French said "pas encore construit" in one and
    // "pas encore réalisé" in the other — so the shape is pinned even though
    // the wording is deliberately not.
    for (const p of ACTIVITY_PANELS) {
      const k = panelUnavailableKey(p);
      const suffix = (s: string) => s.slice(s.lastIndexOf(".") + 1);
      expect(suffix(k.command), p.id).toBe(suffix(k.rail));
    }
  });
});

describe("what is actually reachable today, recorded rather than assumed", () => {
  it("has no visible-but-disabled panel on this channel, so neither refusal fires", () => {
    // ⚠ This is a MEASUREMENT, not a requirement — it will change the moment a
    // panel is staged `preview`, and it should. It is here so that a reader who
    // finds these two strings does not have to re-derive why nothing reaches
    // them: `planned` is filtered out by `visible()` before a command exists.
    expect(VISIBLE_PANELS.filter((p) => !isPanelEnabled(p))).toEqual([]);
    /**
     * ⚠ Was `["planned"]` — the node graph — until 2026-09-04, when it was
     * staged `shipped`. Was `[]` from then until 2026-09-07, when §7.3's
     * assistant landed as `preview`.
     *
     * ⚠⚠ **AND THE REFUSALS ARE STILL UNREACHABLE, which is why the assertion
     * ABOVE did not move.** `preview` is *visible and ENABLED* on dev and beta
     * and *invisible* on release — so a `preview` panel is never the
     * visible-but-disabled case those two sentences exist for. **A `planned`
     * panel would bring them back; this one does not**, and saying so is the
     * point of a measurement rather than a requirement.
     *
     * ⚠ `["preview", "preview"]` from 2026-10-02: the *System Definition Spec*
     * §3.3 Parameters panel landed as `preview` too — the same case, so the
     * assertion above still did not move.
     */
    // ⚠ `[]` from 2026-12-12: Parameters and Assistant promoted to `shipped` for 0.6.6 release.
    expect(ACTIVITY_PANELS.filter((p) => p.stage !== "shipped").map((p) => p.stage)).toEqual([]);
  });

  it("requires a reason on anything not shipped, which is where the ideal wording lives", () => {
    // ⚠ `reason` is unkeyed English and `Staged` is VENDORED, so the refusals
    // cannot use it without a change to `amalgative-support` and all three
    // apps. Pinned anyway: if it ever becomes a key, this is the row that says
    // the data was there all along.
    for (const p of ACTIVITY_PANELS.filter((x) => x.stage !== "shipped")) {
      expect(p.reason, `${p.id} is not shipped and gives no reason`).toBeTruthy();
    }
  });
});
