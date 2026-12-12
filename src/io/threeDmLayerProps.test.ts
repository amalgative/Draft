import { beforeAll, describe, expect, it } from "vitest";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { importThreeDm, threeDmLayerColor, type ThreeDmLike } from "./threeDmImport";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import {
  DEFAULT_LINEWEIGHT,
  layerSelectable,
  layerVisible,
  makeLayer,
  type Layer,
} from "../engine/scene/layer";
import { BY_BACKGROUND, makeLine, type EntityId } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { tPlural } from "../i18n/t";
import { pt } from "../engine/geometry/vec";

/**
 * ⛔⛔ **A 3DM MODEL'S LAYERS ARRIVE AS THEY WERE AUTHORED — COLOUR, ON/OFF,
 * LOCK, LINEWEIGHT, PLOT, LINETYPE AND PARENT (0.6.7).**
 *
 * Until 0.6.7 the reader handed the merge a list of NAMES and the merge made
 * each with `makeLayer(name)`: every layer of every model arrived white, on and
 * unlocked, so a layer hidden in the 3DM authoring application drew in Draft
 * and plotted. `threeDmLayers.test.ts` had it pinned as a loss.
 *
 * ## ⚠ THE FIXTURES
 *
 * Every model here is BUILT with the 3DM library — the raw binding, not
 * `threeDmExport.ts` — written to bytes and read back through
 * `importThreeDm`. So the writer under test is not also the author of the
 * fixture, except in the round-trip block, where that is the point.
 * `threeDmRoundTrip.test.ts` holds the authored sample models' layer tables.
 *
 * ⚠ **One thing a library-written file cannot show**: the 3DM library stores
 * a child's OWN visibility in the archive even when it was set off by a hidden
 * parent (measured below), so the `getPersistentVisibility` branch never
 * decides anything on these files. That branch is driven with a stub whose
 * table says what a file storing the propagated state would — the one test in
 * this file that does not use real bytes, and it says so.
 */

let writer: ThreeDmWriteLike;
let reader: ThreeDmLike;
let raw: RawThreeDm;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  writer = await loadThreeDmWriter();
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
}, 120_000);

/** The slice of the 3DM library these fixtures are built with. */
interface RawThreeDm {
  File3dm: { new (): RawFile; fromByteArray(bytes: Uint8Array): RawFile | null };
  Layer: new () => RawLayer;
  Linetype: new () => { name: string; appendSegment(length: number, solid: boolean): number };
  ObjectAttributes: new () => { layerIndex: number };
}
interface RawFile {
  objects(): { addLine(a: number[], b: number[], attributes: object | null): string | null };
  layers(): { count: number; get(i: number): RawLayer; add(l: RawLayer): number };
  linetypes(): { add(l: object): void };
  toByteArray(): Uint8Array | number[];
}
interface RawLayer {
  name: string;
  id: string;
  parentLayerId: string;
  color: { r: number; g: number; b: number; a?: number };
  plotColor: { r: number; g: number; b: number; a?: number };
  visible: boolean;
  locked: boolean;
  plotWeight: number;
  linetypeIndex: number;
  setPersistentVisibility(v: boolean): void;
  setPersistentLocking(v: boolean): void;
}

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `t${++n}` as EntityId;
};

/** A layer to add: the raw fields, plus the parent by NAME. */
type LayerSpec = Partial<Omit<RawLayer, "setPersistentVisibility" | "setPersistentLocking">> & {
  name: string;
  parent?: string;
  persistentVisible?: boolean;
  persistentLocked?: boolean;
};

/**
 * Build a model with these layers, in this order, and one line on each, and
 * return its bytes. A parent must come before its children.
 */
function model(specs: LayerSpec[], linetypes: { name: string; segments: [number, boolean][] }[] = []) {
  const f = new raw.File3dm();
  for (const lt of linetypes) {
    const l = new raw.Linetype();
    l.name = lt.name;
    for (const [len, solid] of lt.segments) l.appendSegment(len, solid);
    f.linetypes().add(l);
  }
  const idOf = new Map<string, string>();
  specs.forEach((s, i) => {
    const l = new raw.Layer();
    l.name = s.name;
    l.color = s.color ?? { r: 0, g: 0, b: 0, a: 255 };
    if (s.plotColor) l.plotColor = s.plotColor;
    if (s.visible !== undefined) l.visible = s.visible;
    if (s.locked !== undefined) l.locked = s.locked;
    if (s.plotWeight !== undefined) l.plotWeight = s.plotWeight;
    if (s.linetypeIndex !== undefined) l.linetypeIndex = s.linetypeIndex;
    if (s.parent) l.parentLayerId = idOf.get(s.parent)!;
    if (s.persistentVisible !== undefined) l.setPersistentVisibility(s.persistentVisible);
    if (s.persistentLocked !== undefined) l.setPersistentLocking(s.persistentLocked);
    const index = f.layers().add(l);
    expect(index, `${s.name} was refused by the table`).toBe(i);
    idOf.set(s.name, f.layers().get(index).id);
    const a = new raw.ObjectAttributes();
    a.layerIndex = index;
    f.objects().addLine([i, 0, 0], [i, 1, 0], a);
  });
  return new Uint8Array(f.toByteArray());
}

const read = (bytes: Uint8Array) => importThreeDm(bytes, ids(), reader, "", "unitless");

/** A lookup over an import's layers — what §7.1's hierarchy walks through. */
const lookupIn = (layers: readonly Layer[]) => (id: string) => layers.find((l) => l.id === id);

const byId = (layers: readonly Layer[], id: string): Layer => {
  const l = layers.find((x) => x.id === id);
  if (!l) throw new Error(`no layer "${id}" — the import holds ${layers.map((x) => x.id).join(", ")}`);
  return l;
};

// ---------------------------------------------------------------------------

describe("⛔⛔ colour, visibility and lock arrive", () => {
  /**
   * ⚠⚠ **INSTRUMENT.** Four layers, no two alike in colour or in either flag,
   * so a reader that applied one layer's properties to all of them, or read
   * the wrong index, fails here. And an object on each must land on its own.
   */
  it("⚠⚠ four layers come back four different ways, each with its own object", () => {
    const r = read(
      model([
        { name: "Red", color: { r: 255, g: 0, b: 0, a: 255 }, locked: true },
        { name: "Green", color: { r: 0, g: 255, b: 0, a: 255 }, visible: false },
        { name: "Blue", color: { r: 0, g: 0, b: 255, a: 255 } },
        { name: "Both", color: { r: 18, g: 52, b: 86, a: 255 }, visible: false, locked: true },
      ]),
    );
    expect(r.layers.map((l) => [l.id, l.color, l.on, l.locked])).toEqual([
      ["Red", "#ff0000", true, true],
      ["Green", "#00ff00", false, false],
      ["Blue", "#0000ff", true, false],
      ["Both", "#123456", false, true],
    ]);
    expect(r.entities.map((e) => e.layerId)).toEqual(["Red", "Green", "Blue", "Both"]);
    // ⚠ 3DM has no frozen state: nothing arrives frozen, hidden is OFF.
    expect(r.layers.every((l) => !l.frozen)).toBe(true);
  }, 60_000);

  it("⚠ black is ByBackground — the inverse of the writer's rule — and alpha is not read", () => {
    expect(threeDmLayerColor({ r: 0, g: 0, b: 0 })).toBe(BY_BACKGROUND);
    expect(threeDmLayerColor(null)).toBe(BY_BACKGROUND);
    expect(threeDmLayerColor({ r: 1, g: 0, b: 0 }), "only exact black").toBe("#010000");
    expect(threeDmLayerColor({ r: 255, g: 255, b: 255 }), "white is a drafter's choice").toBe("#ffffff");
    const r = read(
      model([
        { name: "Black", color: { r: 0, g: 0, b: 0, a: 255 } },
        { name: "HalfAlpha", color: { r: 200, g: 100, b: 50, a: 128 } },
      ]),
    );
    expect(r.layers.map((l) => l.color)).toEqual([BY_BACKGROUND, "#c86432"]);
  }, 60_000);

  /**
   * ⛔ **THROUGH THE MERGE, into a drawing** — the half that ran
   * `makeLayer(name)`. A reader that read everything perfectly while the merge
   * still built white, on, unlocked layers would pass every test above.
   */
  it("⛔ the merge puts the layer itself into the drawing, and leaves an existing one alone", () => {
    const d = createDrawing();
    d.addLayer({ ...makeLayer("Kept", "#abcdef"), locked: false });
    const said: string[] = [];
    let n = 0;
    const ctx = {
      drawing: d,
      history: new History(),
      nextId: () => `m${++n}` as EntityId,
      echo: (text: string) => said.push(text),
    } as unknown as Parameters<CommandDef["run"]>[0];
    const result = importThreeDm(
      model([
        { name: "Off", color: { r: 255, g: 0, b: 0, a: 255 }, visible: false },
        { name: "Locked", color: { r: 0, g: 0, b: 255, a: 255 }, locked: true },
        { name: "Kept", color: { r: 0, g: 255, b: 0, a: 255 }, locked: true },
      ]),
      () => ctx.nextId(),
      reader,
      "",
      "unitless",
    );
    expect(mergeThreeDm(ctx, result)).toBe(true);
    const off = d.layer("Off")!;
    const locked = d.layer("Locked")!;
    expect([off.color, off.on, off.locked]).toEqual(["#ff0000", false, false]);
    expect([locked.color, locked.on, locked.locked]).toEqual(["#0000ff", true, true]);
    expect([d.layer("Kept")!.color, d.layer("Kept")!.locked], "the drawing's own layer").toEqual([
      "#abcdef",
      false,
    ]);
    const lookup = (id: string) => d.layer(id);
    expect(layerVisible(off, lookup), "nothing on a hidden layer draws").toBe(false);
    expect(layerSelectable(locked, lookup), "nothing on a locked layer picks").toBe(false);
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⛔⛔ nested layers — the parent's hidden and locked state on its children", () => {
  /**
   * ⚠⚠ **MEASURED FIRST: what the 3DM library STORES for a child of a hidden
   * parent.** A child set off by its parent, with its own persistent
   * visibility ON, reads back `visible: true` — the archive keeps the child's
   * own setting. So in a library-written file the parent's state is the ONLY
   * place the child's hiddenness lives, and a reader that ignored the hierarchy
   * would draw every child of a hidden parent.
   */
  it("⚠⚠ the archive stores the child's OWN setting, so only the parent hides it", () => {
    const f = raw.File3dm.fromByteArray(
      model([
        { name: "Parent", visible: false, locked: true },
        {
          name: "Child",
          parent: "Parent",
          visible: false,
          locked: true,
          persistentVisible: true,
          persistentLocked: false,
        },
      ]),
    )!;
    const child = f.layers().get(1);
    expect([child.visible, child.locked], "the library writes the persistent state").toEqual([
      true,
      false,
    ]);
  }, 60_000);

  it("⛔⛔ a child of a hidden, locked parent arrives hidden and locked, and keeps its own setting", () => {
    const r = read(
      model([
        { name: "Parent", visible: false, locked: true, color: { r: 255, g: 0, b: 0, a: 255 } },
        { name: "Child", parent: "Parent" },
        { name: "OwnOff", parent: "Parent", visible: false },
        { name: "Grandchild", parent: "Child" },
        { name: "Elsewhere" },
      ]),
    );
    const lookup = lookupIn(r.layers);
    expect(r.layers.map((l) => [l.id, l.parent ?? null])).toEqual([
      ["Parent", null],
      ["Child", "Parent"],
      ["OwnOff", "Parent"],
      ["Grandchild", "Child"],
      ["Elsewhere", null],
    ]);
    // What a drafter SEES: everything under Parent is hidden and locked.
    for (const id of ["Parent", "Child", "OwnOff", "Grandchild"]) {
      expect(layerVisible(byId(r.layers, id), lookup), `${id} draws`).toBe(false);
      expect(layerSelectable(byId(r.layers, id), lookup), `${id} picks`).toBe(false);
    }
    expect(layerSelectable(byId(r.layers, "Elsewhere"), lookup)).toBe(true);
    // What each returns to when the parent comes back — its OWN setting.
    expect(r.layers.map((l) => [l.id, l.on, l.locked])).toEqual([
      ["Parent", false, true],
      ["Child", true, false],
      ["OwnOff", false, false],
      ["Grandchild", true, false],
      ["Elsewhere", true, false],
    ]);
    const shown = r.layers.map((l) => (l.id === "Parent" ? { ...l, on: true, locked: false } : l));
    expect(
      shown.filter((l) => layerVisible(l, lookupIn(shown))).map((l) => l.id),
      "the parent turned back on",
    ).toEqual(["Parent", "Child", "Grandchild", "Elsewhere"]);
  }, 60_000);

  /**
   * ⚠⚠ **A FILE THAT STORES THE PROPAGATED STATE** — the child `visible: false`
   * and `locked: true` because its parent is, with its own setting only in the
   * persistent flags. The 3DM library does not write that (measured above), so
   * this is a STUB: the one place this file reads no real bytes.
   *
   * ⚠ And the persistent flags are asked ONLY under a hidden or locked parent:
   * `Stale` sits under a visible, unlocked parent with a persistent `true` left
   * behind, and its own `visible: false` is what the drafter saw.
   */
  it("⚠⚠ under a hidden parent the PERSISTENT setting is the child's own, and nowhere else", () => {
    const P = "11111111-1111-1111-1111-111111111111";
    const Q = "22222222-2222-2222-2222-222222222222";
    const NIL = "00000000-0000-0000-0000-000000000000";
    const rec = (
      name: string,
      id: string,
      parentLayerId: string,
      visible: boolean,
      locked: boolean,
      pv: boolean,
      pl: boolean,
    ) => ({
      name,
      id,
      parentLayerId,
      visible,
      locked,
      getPersistentVisibility: () => pv,
      getPersistentLocking: () => pl,
    });
    const table = [
      rec("Hidden", P, NIL, false, true, false, true),
      rec("Child", "c1", P, false, true, true, false),
      rec("Shown", Q, NIL, true, false, true, false),
      rec("Stale", "c2", Q, false, true, true, false),
    ];
    const stub = {
      ...reader,
      File3dm: {
        fromByteArray: () => ({
          objects: () => ({ count: 0, get: () => null }),
          layers: () => ({ count: table.length, get: (i: number) => table[i] ?? null }),
          materials: () => ({ count: 0, get: () => null }),
        }),
      },
    } as unknown as ThreeDmLike;
    const r = importThreeDm(new Uint8Array(0), ids(), stub, "", "unitless");
    expect(r.layers.map((l) => [l.id, l.on, l.locked])).toEqual([
      ["Hidden", false, true],
      ["Child", true, false],
      ["Shown", true, false],
      ["Stale", false, true],
    ]);
    expect(layerVisible(byId(r.layers, "Child"), lookupIn(r.layers)), "the parent still hides it").toBe(
      false,
    );
  });

  /**
   * ⚠ **A leaf repeated under two parents** would be one layer in Draft, where
   * the name is the id — the second floor's doors on the first floor's layer.
   * Each takes its full path; a leaf used once keeps its name.
   */
  it("⚠ a repeated leaf takes its full path, and each object lands on its own", () => {
    const r = read(
      model([
        { name: "Floor 1" },
        { name: "Doors", parent: "Floor 1", color: { r: 255, g: 0, b: 0, a: 255 } },
        { name: "Floor 2" },
        { name: "doors", parent: "Floor 2", visible: false },
        { name: "Windows", parent: "Floor 2" },
      ]),
    );
    expect(r.layers.map((l) => [l.id, l.parent ?? null, l.color, l.on])).toEqual([
      ["Floor 1", null, BY_BACKGROUND, true],
      ["Floor 1::Doors", "Floor 1", "#ff0000", true],
      ["Floor 2", null, BY_BACKGROUND, true],
      ["Floor 2::doors", "Floor 2", BY_BACKGROUND, false],
      ["Windows", "Floor 2", BY_BACKGROUND, true],
    ]);
    expect(r.entities.map((e) => e.layerId)).toEqual([
      "Floor 1",
      "Floor 1::Doors",
      "Floor 2",
      "Floor 2::doors",
      "Windows",
    ]);
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⚠ lineweight, plot and linetype", () => {
  it("⚠ plot weight is the lineweight; 0 is the default pen; -1 does not plot", () => {
    const r = read(
      model([
        { name: "Heavy", plotWeight: 0.5 },
        { name: "Default", plotWeight: 0 },
        { name: "NoPrint", plotWeight: -1 },
      ]),
    );
    expect(r.layers.map((l) => [l.id, l.lineweight, l.plot])).toEqual([
      ["Heavy", 0.5, true],
      ["Default", DEFAULT_LINEWEIGHT, true],
      ["NoPrint", DEFAULT_LINEWEIGHT, false],
    ]);
  }, 60_000);

  /**
   * ⚠ A name Draft defines draws dashed; a name it does not is KEPT, draws
   * solid and is counted — DXF's rule — but a one-segment linetype (the 3DM
   * authoring application's `Continuous-Cap(…)` family) draws solid anyway,
   * loses nothing, and is not counted.
   */
  it("⚠ the linetype's name arrives; one Draft lacks is counted, once, by name", () => {
    const r = read(
      model(
        [
          { name: "Plain" },
          { name: "Dash", linetypeIndex: 0 },
          { name: "Bordered", linetypeIndex: 1 },
          { name: "AlsoBordered", linetypeIndex: 1 },
          { name: "Capped", linetypeIndex: 2 },
        ],
        [
          { name: "Dashed", segments: [[2, true], [1, false]] },
          { name: "Border", segments: [[2, true], [1, false], [0.5, true], [1, false]] },
          { name: "Continuous-Cap(Flat) Join(Round)", segments: [[1, true]] },
        ],
      ),
    );
    expect(r.layers.map((l) => [l.id, l.linetype])).toEqual([
      ["Plain", "Continuous"],
      ["Dash", "Dashed"],
      ["Bordered", "Border"],
      ["AlsoBordered", "Border"],
      ["Capped", "Continuous-Cap(Flat) Join(Round)"],
    ]);
    expect(r.linetypeUndefined, "Border, once").toBe(1);
  }, 60_000);

  it("⚠ a plot colour of its own is counted, and the merge says so", () => {
    const result = read(
      model([
        { name: "Same", color: { r: 9, g: 9, b: 9, a: 255 } },
        { name: "Differs", color: { r: 9, g: 9, b: 9, a: 255 }, plotColor: { r: 1, g: 2, b: 3, a: 255 } },
        { name: "Bordered", linetypeIndex: 0 },
      ], [{ name: "Border", segments: [[2, true], [1, false]] }]),
    );
    expect([...result.layerLosses]).toEqual([["plotColor", 1]]);
    const said: string[] = [];
    let n = 0;
    const ctx = {
      drawing: createDrawing(),
      history: new History(),
      nextId: () => `m${++n}` as EntityId,
      echo: (text: string) => said.push(text),
    } as unknown as Parameters<CommandDef["run"]>[0];
    mergeThreeDm(ctx, result);
    expect(said).toContain(tPlural("fileImport.echo.threeDmLayerPlotColor", 1));
    expect(said).toContain(tPlural("fileImport.echo.linetypeUndefined", 1));
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⛔⛔ round trip — Draft → 3DM → Draft", () => {
  /**
   * Colour, visibility and lock come home. ⚠ **Except the two the writer
   * changes on purpose, each named in a sentence on export**: a FROZEN layer is
   * written hidden (`export.threeDm.layerFrozen`) and comes back merely off,
   * and the hierarchy is flattened (`layerSettings`), so a child of an off
   * parent comes back a top-level layer that is off itself — the same layer to
   * look at, without the tree.
   */
  it("⛔⛔ colour, on/off and lock come home; frozen comes home off", () => {
    const d = new Drawing("d", "roundtrip");
    d.addLayer({ ...makeLayer("Red", "#ff0000"), locked: true });
    d.addLayer({ ...makeLayer("Green", "#00ff00"), on: false });
    d.addLayer(makeLayer("Blue", "#0000ff"));
    d.addLayer({ ...makeLayer("Frozen", "#123456"), frozen: true });
    d.addLayer({ ...makeLayer("Parent", "#abcdef"), on: false });
    d.addLayer({ ...makeLayer("Child", "#fedcba"), parent: "Parent" });
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Red"));
    const out = exportThreeDm(d, writer, "millimeters");
    expect(out.approximated.get("layerFrozen"), "the writer says what frozen becomes").toBe(1);

    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless").layers;
    expect(back.map((l) => [l.id, l.color, l.on, l.frozen, l.locked, l.parent ?? null])).toEqual([
      ["0", BY_BACKGROUND, true, false, false, null],
      ["Red", "#ff0000", true, false, true, null],
      ["Green", "#00ff00", false, false, false, null],
      ["Blue", "#0000ff", true, false, false, null],
      ["Frozen", "#123456", false, false, false, null],
      ["Parent", "#abcdef", false, false, false, null],
      ["Child", "#fedcba", false, false, false, null],
    ]);
  }, 60_000);
});
