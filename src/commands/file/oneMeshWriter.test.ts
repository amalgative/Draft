import { describe, expect, it } from "vitest";
import { codeWithoutComments } from "../../i18n/sourceScan";
import { exportMesh } from "./meshCommands";
import type { CommandContext } from "../types";
import { exportObj, exportStl, hasMeshBodies } from "../../engine/export/mesh";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import { pt } from "../../engine/geometry/vec";

/**
 * ⛔⛔ **A COMMENT SAID THE TWO EXPORT ROUTES COULD NOT DRIFT. THEY HAD.**
 *
 * `meshCommands.ts` read *"the writing is `saveFormats.ts`'s now … both routes
 * run the same writer so the loss reports cannot drift"* — and underneath it sat
 * `writeMesh`, a complete second implementation with its own emptiness check,
 * extension handling, echoes and loss reporting.
 *
 * ⛔ **And the drift was in the artefact, not just the code.** `STLOUT` called
 * `exportStl(drawing, drawing.name)` and Save As called `exportStl(drawing)`, so
 * one wrote `solid basement` and the other `solid amalgative` — *the same act,
 * two different files.* `DXFOUT` had been delegating correctly the whole time,
 * which is why the comment read as true to anyone checking one route.
 *
 * ⚠⚠ Found 2026-09-09 by sweeping the export doors and asking whether that
 * sentence was TRUE, rather than reading it. **An intention and a description
 * are the same sentence.**
 */

const BOX: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 };
const solid = (id: string): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: BOX,
});

const RAW: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Files that CALL `fn`, outside tests. */
function callersOf(fn: string): string[] {
  // ⚠ Any REFERENCE, not only a call: `meshFormat("STL", "stl", exportStl)`
  // passes the exporter by name, and a guard matching `exportStl(` would see
  // zero callers and read green over two of them.
  const call = new RegExp(`\\b${fn}\\b`);
  return Object.entries(RAW)
    .filter(([p]) => !/\.test\.tsx?$/.test(p))
    // ⚠ Its own definition is not a call site.
    .filter(([p]) => !p.endsWith("engine/export/mesh.ts"))
    .filter(([, text]) => call.test(codeWithoutComments(text)))
    // ⚠ The path is left AS THE GLOB RETURNS IT: vite normalises keys against
    // the IMPORTER, so a sibling comes back as `./saveFormats.ts` and a
    // reconstructed `src/...` path would never match. Asserted by SUFFIX below.
    .map(([p]) => p)
    .sort();
}

describe("⛔ one mesh writer, and the refusal asks what the writer asks", () => {
  it("the scan reaches real files — the control", () => {
    // Without this a wrong glob would report ZERO callers and read as a pass.
    expect(Object.keys(RAW).length).toBeGreaterThan(200);
  });

  /**
   * ⛔⛔ **ONE production caller each.** A second is not a style problem: it is
   * the file above, which drifted in its arguments and told the reader it could
   * not. If a new route genuinely needs one, it should call the SaveFormat.
   */
  it.each(["exportStl", "exportObj"])("⛔⛔ %s is called from exactly one place", (fn) => {
    const callers = callersOf(fn);
    expect(
      callers,
      `${fn} has more than one production caller — the second will drift, and the ` +
        `comment claiming it cannot is what let this happen last time`,
    ).toHaveLength(1);
    expect(callers[0]!.endsWith("saveFormats.ts"), `the one caller is ${callers[0]}`).toBe(true);
  });

  /**
   * ⛔⛔ **The refusal and the writer must answer the SAME question.** `STLOUT`
   * asks `hasMeshBodies` BEFORE the save dialog — so an empty drawing is refused
   * without the drafter first choosing where to put nothing — and `write` asks
   * again afterwards. If the two conditions ever disagree, one of them lies.
   */
  it.each([
    ["a drawing with a solid", () => { const d = new Drawing("d", "t"); d.addMany([solid("a")]); return d; }],
    ["an empty drawing", () => new Drawing("d", "t")],
    ["a drawing with no SOLIDS", () => { const d = new Drawing("d", "t"); d.add(makeLine("l", pt(0, 0), pt(1, 1), "0")); return d; }],
  ])("⛔ %s: hasMeshBodies agrees with what the writer found", (_name, make) => {
    const d = make();
    expect(hasMeshBodies(d)).toBe(exportStl(d).report.solids > 0);
    expect(hasMeshBodies(d)).toBe(exportObj(d).report.solids > 0);
  });

  /**
   * ⛔⛔ **THE ORDER: refused BEFORE the chooser opens.** The writer this
   * delegation replaced said why — *"an empty mesh file is a worse answer than
   * no file, and finding that out at the save prompt wastes the drafter's
   * decision about where to put it"* — and delegating naively moved the check
   * inside `write`, which only runs AFTER the dialog. **That was a surviving
   * mutant**: nothing could see the ordering, so the injected chooser exists to
   * make "was it opened?" an observable fact.
   */
  it.each(["stl", "obj"])("⛔⛔ %s: an empty drawing never opens the save dialog", async (ext) => {
    const said: string[] = [];
    let opened = false;
    const ctx = {
      drawing: new Drawing("d", "empty"),
      echo: (text: string) => said.push(text),
    } as unknown as CommandContext;

    await exportMesh(ctx, ext, async () => {
      opened = true;
      return "/x/should-never-be-asked." + ext;
    });

    expect(opened, "the drafter was asked where to put a file with nothing in it").toBe(false);
    expect(said.length, `nothing was said: ${said.join(" | ")}`).toBeGreaterThan(0);
  });

  /** ⚠ And the other direction: with a solid, the chooser IS opened. */
  it("⚠ a drawing WITH a solid does reach the chooser", async () => {
    const d = new Drawing("d", "box");
    d.addMany([solid("a")]);
    let opened = false;
    const ctx = { drawing: d, echo: () => {} } as unknown as CommandContext;
    // ⚠ Cancelling stops before any write, so nothing touches the filesystem.
    await exportMesh(ctx, "stl", async () => {
      opened = true;
      return null;
    });
    expect(opened, "a drawing with a body was refused before it could be saved").toBe(true);
  });

  /**
   * ⛔ **The drift itself, pinned by its own bytes.** The name reaches the file,
   * so a route that stops passing it produces a different artefact — which is
   * exactly what Save As was doing.
   */
  it("⛔ the drawing's name reaches the STL, and its absence is visible", () => {
    const d = new Drawing("d", "basement");
    d.addMany([solid("a")]);
    // ⛔⛔ **With NO name argument** — which is how Save As calls it. This is the
    // assertion that would have caught the drift: it used to produce
    // `solid amalgative` here while `STLOUT` produced `solid basement`.
    expect(exportStl(d).text).toContain("solid basement");
    expect(exportStl(d).text.trimEnd().endsWith("endsolid basement")).toBe(true);
    expect(exportObj(d).text.startsWith("# basement")).toBe(true);
    // ⚠ An explicit name still wins, and a nameless drawing still gets a name.
    expect(exportStl(d, "custom").text).toContain("solid custom");
    expect(exportStl(new Drawing("e", "")).text).toContain("solid amalgative");
  });
});
