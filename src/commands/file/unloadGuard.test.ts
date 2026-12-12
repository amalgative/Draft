import { describe, expect, it } from "vitest";
import { handleBeforeUnload, holdsUnload } from "./unloadGuard";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";

/**
 * ## Closing the browser tab with unsaved work (W2) — `quitGuard`'s web analogue
 */
const clean = () => new Drawing("c", "Clean");
const dirty = () => {
  const d = new Drawing("d", "Dirty");
  d.add(makeLine("x", pt(0, 0), pt(1, 0), "0"));
  return d;
};
const event = () => {
  const e = { prevented: false, returnValue: undefined as unknown, preventDefault: () => void (e.prevented = true) };
  return e;
};

describe("⛔ the tab asks before it closes over unsaved work", () => {
  it("⛔ ONE dirty drawing among clean ones is enough to ask — both ways a browser listens", () => {
    const e = event();
    expect(handleBeforeUnload(e, [clean(), dirty()])).toBe(true);
    expect(e.prevented).toBe(true);
    expect(e.returnValue).toBe("");
  });

  it("⚠ all clean — the tab closes without a word", () => {
    const e = event();
    expect(handleBeforeUnload(e, [clean(), clean()])).toBe(false);
    expect(e.prevented).toBe(false);
    expect(e.returnValue).toBeUndefined();
    expect(holdsUnload([])).toBe(false);
  });

  it("⚠ the fixture is dirty — or the first case proves nothing", () => {
    expect(dirty().modified).toBe(true);
  });

  it("⛔ and the app REGISTERS it — a decision nothing calls guards nothing", () => {
    // Source, because the listener cannot run here: App must add AND remove it.
    const app = readFileSync(new URL("../../ui/App.tsx", import.meta.url), "utf8") as string;
    expect(app).toMatch(/addEventListener\("beforeunload", onBeforeUnload\)/);
    expect(app).toMatch(/removeEventListener\("beforeunload", onBeforeUnload\)/);
    expect(app).toMatch(/handleBeforeUnload\(e, documents\(\)\.map\(\(d\) => d\.drawing\)\)/);
  });
});
