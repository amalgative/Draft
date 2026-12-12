import { describe, expect, it } from "vitest";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine } from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { MODEL_SPACE, PAPER_SIZES } from "../engine/scene/layout";
import { WORLD_UCS } from "../engine/scene/ucs";
import { PRESET_VIEWS } from "../engine/render3d/views";
import { pt } from "../engine/geometry/vec";
import { deserialize, serialize } from "./amdr";

/**
 * `Drawing.adoptFrom` against `serialize` — ONE FACT IN TWO PLACES, and this is
 * the thing that compares them.
 *
 * `serialize` enumerates what a drawing IS: nineteen fields, because losing any
 * of them loses a drafter's work. `adoptFrom` enumerates the same drawing again,
 * for OPEN, so the live `Drawing` instance survives a load. **Neither list can
 * fail on its own.** `deserialize` restores every field correctly; `adoptFrom`
 * then pours a subset into the instance the app actually uses, and the fields it
 * skips are gone with the whole suite green — because every test of loading
 * asserts on `deserialize`'s output, which is the OTHER instance.
 *
 * ⚠⚠ **It skipped seven.** Every layout (with its paper size, plot style table
 * and everything drawn on it), every named view, every named UCS, the plot style
 * tables, the grid limits, the annotation scale and §18.2's author tag — and,
 * because it read `all()` rather than `modelSpace()`, a drawing saved while a
 * sheet was current came back with the SHEET's contents as its model and the
 * model itself absent.
 *
 * So this gate is written as a QUESTION rather than as a list: serialize a
 * populated drawing, put it through `adoptFrom`, serialize the result, and
 * require the two documents to be identical. **Add a field to `serialize` and
 * forget `adoptFrom` and this fails**, which is the only thing that has ever
 * held two such lists together here.
 *
 * ⛔⛔ **WHAT THIS GATE CANNOT SEE: a field the WRITER never writes.**
 *
 * The question it asks begins at `serialize`, so a field with an accessor and an
 * `adoptFrom` line and **no `serialize` entry** passes here in perfect silence —
 * it is absent from both documents, and two absences are identical. On
 * 2026-09-11 `currentTextStyle` and `currentDimStyle` sat in exactly that state
 * for an hour: adopted correctly, gone on save, this gate green throughout.
 *
 * ⚠ **So a green here is not a green round trip**, and the companion that closes
 * it is `currentStateRoundTrip.test.ts`, which takes its reference BEFORE the
 * save — the only comparison that can see a dropping writer, because a round
 * trip compared to itself agrees on the default.
 *
 * ⚠ Written down because a stated limit is a claim that goes stale: the next
 * person to read this file's green needs to know which half of the journey it
 * covers, and the fields it missed were missed while every word above was true.
 */

/** A drawing with something in every field `serialize` writes. */
function populated(): Drawing {
  const d = createDrawing();
  d.name = "Clinic";
  d.setAuthorTag("k7");

  d.add(makeLine("m1", pt(0, 0), pt(10, 0), "0"));
  d.add(makeLine("m2", pt(0, 0), pt(0, 10), "0"));

  d.setLayers([
    ...d.layers(),
    {
      id: "walls",
      name: "Walls",
      color: "#ff0000",
      lineweight: 0.35,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    },
  ]);
  d.setActiveLayer("walls");

  d.setPlotStyleTables([{ name: "mono", styles: [] }]);

  const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");
  sheet.plotStyleTable = "mono";
  d.setActiveSpace(sheet.id);
  d.add(makeLine("p1", pt(1, 1), pt(2, 2), "0"));

  d.annotationScale = 1 / 48;
  d.gridLimits = { minX: 0, minY: 0, maxX: 100, maxY: 50, on: true };
  d.ucs.save("site");
  d.views.save({
    name: "north",
    target: { x: 10, y: 20, z: 0 },
    halfHeight: 50,
    azimuth: PRESET_VIEWS.sw.azimuth,
    elevation: PRESET_VIEWS.sw.elevation,
    visualStyle: "wireframe",
    ucs: WORLD_UCS,
    space: MODEL_SPACE,
  });

  /**
   * ⚠⚠ **A named PAGE SETUP, and a sheet pointing at it.**
   *
   * Added 2026-08-12 with the feature, because this gate reaches exactly as far
   * as this fixture does: page setups were dropped from `adoptFrom` on purpose
   * to check, and these two tests **stayed green** while a dedicated one
   * failed. A field absent from `populated()` is a field this file does not
   * cover, however general its name sounds.
   */
  d.savePageSetup({
    name: "Issue set",
    paperIs: "sheet",
    paperName: "ARCH-D",
    scaleMode: { kind: "actual" },
    areaId: "extents",
    monochrome: true,
  });
  sheet.pageSetup = "Issue set";

  /**
   * ⚠⚠ **A BLOCK, and a COMPONENT — and there was NEITHER until 2026-09-01.**
   *
   * The whole block table was outside this gate, which is the trap the page
   * setup note above describes, at the scale of a table rather than a field: a
   * definition dropped from `adoptFrom` would have been lost with these two
   * tests green and the file on disk perfectly correct.
   *
   * The component is §17.6's — a definition whose contents a GRAPH makes, with
   * declared parameters — and it is here rather than in a test of its own for
   * the same reason: what this file covers is exactly what this fixture holds.
   */
  d.setBlock({
    id: "Door",
    name: "Door",
    basePoint: pt(0, 0),
    entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
  });
  d.setBlock({
    id: "Ring",
    name: "Ring",
    basePoint: pt(0, 0),
    entities: [makeLine("r1", pt(0, 0), pt(1, 0), "0")],
    graph: {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 } },
        { id: "n2", type: "point", params: {} },
        { id: "n3", type: "circle", params: {} },
      ],
      wires: [
        { from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "x" } },
        { from: { node: "n2", socket: "point" }, to: { node: "n3", socket: "centre" } },
        { from: { node: "n1", socket: "value" }, to: { node: "n3", socket: "radius" } },
      ],
    },
    params: { "n1.value": 5 },
    // §17.6's named configurations, here for the reason the note above gives:
    // what this file covers is exactly what this fixture holds.
    configurations: [{ name: "Wide", params: { "n1.value": 20 } }],
    // `.amsys` §3.1's presentation, for the same reason: this fixture is the
    // whole of what `adoptFrom` is proved to carry.
    paramSchema: { "n1.value": { name: "Radius", visible: true, range: { min: 1 }, kind: "length" } },
    // `.amsys` §3.1's AUTHORED list, for the same reason.
    explicitParams: true,
  });
  d.setActiveSpace(MODEL_SPACE);
  d.add({
    id: "ref1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Ring", pt(20, 20), { params: { "n1.value": 9 } }),
    state: "Wide",
  });

  /**
   * ⚠ A MATERIAL, and an entity naming it — added 2026-09-23 with the table,
   * for the page-setup note's reason: this gate reaches exactly as far as this
   * fixture does. ⚠ The entity is in MODEL space: `adoptFrom` reads
   * `modelSpace()`, and a sheet-only entity would test a different seam.
   */
  const c = (v: number) => ({ r: v, g: v, b: v, a: 1 });
  d.setMaterial({
    id: "3f3ee214-6195-41fe-ba20-ad29de639318",
    name: "Red",
    diffuse: { r: 1, g: 0, b: 0, a: 1 },
    ambient: c(0.5),
    emission: c(0),
    specular: c(1),
    reflection: c(1),
    transparent: c(1),
    shine: 12.5,
    transparency: 0.1,
    reflectivity: 0.2,
    indexOfRefraction: 1.4,
    fresnelIndexOfRefraction: 1.56,
    fresnelReflections: true,
    reflectionGlossiness: 0.3,
    refractionGlossiness: 0.4,
    disableLighting: false,
    textures: [
      {
        slot: "bump",
        path: "bump.png",
        enabled: true,
        repeat: { u: 2, v: 2 },
        offset: { u: 0, v: 0.5 },
        rotation: 0,
      },
    ],
  });
  d.addManyTo(MODEL_SPACE, [
    { ...makeLine("mat1", pt(0, 5), pt(5, 5), "0"), material: "3f3ee214-6195-41fe-ba20-ad29de639318" },
  ]);

  // Saved while a sheet was current, which is an ordinary thing to do and the
  // case that made the model space vanish.
  d.setActiveSpace(sheet.id);
  return d;
}

describe("adoptFrom carries everything serialize writes", () => {
  it("a drawing adopted into a fresh instance serializes identically", () => {
    const source = populated();
    const target = createDrawing();
    target.adoptFrom(source);
    expect(serialize(target)).toEqual(serialize(source));
  });

  it("survives the real OPEN path: serialize, deserialize, then adopt", () => {
    // The three steps `file.open` actually takes, in order. The middle one has
    // always been tested; the third had no test at all, and this is the seam
    // between them.
    const source = populated();
    const onDisk = JSON.parse(JSON.stringify(serialize(source)));
    const { drawing: loaded } = deserialize(onDisk, "target");
    const target = createDrawing();
    target.adoptFrom(loaded);
    expect(serialize(target)).toEqual(serialize(source));
  });
});
