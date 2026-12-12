import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `amdrRealFile.test.ts`
import { readFileSync } from "node:fs";
// @ts-expect-error same
import { fileURLToPath } from "node:url";
import { createDrawing } from "../engine/scene/drawing";
import type { Layer } from "../engine/scene/layer";
import { deserialize, serialize } from "./amdr";
import { forMemory, LAYER_EXTRAS, readDocument, writeDocument } from "./amdrSqlite";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";

/**
 * ## ⛔⛔ EVERY FIELD OF `Layer` SURVIVES A SAVE — on the browser AND Rust paths
 *
 * Found by W2's cross-read and pinned there until the ruling (2026-09-23,
 * to fix it, additively): the `.amdr` `layer` table has nine columns and the
 * writers removed `layers` from the `doc` blob, so a layer's `transparency`,
 * `plotStyle` and `parent` existed in no file — on the DESKTOP too. And
 * `parent` was stripped a second time by `deserialize`, whose row schema did
 * not name it. Both writers now keep every non-column field under
 * `layerExtras` in the blob.
 *
 * ⚠⚠ **The fields are ENUMERATED FROM `Layer`'s SOURCE**, the way
 * `openCarriesEveryField` enumerates `Drawing` from an instance — an instance
 * cannot be used here because the losses were all OPTIONAL fields, which a
 * fresh layer does not carry. Add a field to `Layer` and this fails until the
 * fixture below populates it, and then until it survives both paths.
 */

const LAYER_SOURCE = import.meta.glob("../engine/scene/layer.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** `Layer`'s own fields, read from the interface with its comments stripped. */
function layerFields(): string[] {
  const src = Object.values(LAYER_SOURCE)[0]!;
  const start = src.indexOf("export interface Layer {");
  expect(start, "the Layer interface moved — re-aim this enumeration").toBeGreaterThan(-1);
  const body = src
    .slice(start, src.indexOf("\n}", start))
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ");
  return [...body.matchAll(/^\s*(?:readonly\s+)?([A-Za-z_]\w*)\??\s*:/gm)].map((m) => m[1]!).sort();
}

/**
 * A layer with EVERY field set to something other than its default.
 * `satisfies Required<Layer>` makes a new required-or-optional field a TYPE
 * error here as well as a failure below.
 */
const FULL: Required<Layer> = {
  id: "walls",
  name: "Walls",
  color: "#ff8800",
  lineweight: 0.7,
  linetype: "Dashed",
  on: false,
  frozen: true,
  locked: true,
  plot: false,
  transparency: 0.5,
  plotStyle: "Screened",
  parent: "0",
  material: "acad:Concrete",
} satisfies Required<Layer>;

/** The same fields on a fresh default layer, to show FULL differs in each. */
const DEFAULTS = createDrawing().layers()[0]!;

function drawingWithFull() {
  const d = createDrawing();
  d.setLayers([...d.layers(), { ...FULL }]);
  return d;
}

const cross = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/amdr-cross/${name}`, import.meta.url));

describe("⛔⛔ the enumeration is what it claims", () => {
  it("⛔ FULL populates exactly Layer's fields — a new field fails here first", () => {
    expect(Object.keys(FULL).sort(), "Layer gained or lost a field — set it in FULL").toEqual(layerFields());
    expect(layerFields().length, "the enumeration read nothing").toBeGreaterThanOrEqual(13);
  });

  it("⚠ and every one differs from a fresh layer — a default is two absences agreeing", () => {
    const same = layerFields().filter(
      (k) => JSON.stringify((FULL as Record<string, unknown>)[k]) === JSON.stringify((DEFAULTS as unknown as Record<string, unknown>)[k]),
    );
    // `id` is the one field that must MATCH to be the same layer; it is named here.
    expect(same.filter((k) => k !== "id")).toEqual([]);
  });
});

describe("⛔⛔ the BROWSER path: serialize → amdrSqlite → the file → deserialize", () => {
  it("⛔⛔ every Layer field comes back — field by field", async () => {
    const db = await nodeSqlEngine.open(null);
    let back: Record<string, unknown> | undefined;
    try {
      writeDocument(db, JSON.stringify(serialize(drawingWithFull())));
      const read = deserialize(JSON.parse(readDocument(db)), "x").drawing;
      back = read.layers().find((l) => l.id === FULL.id) as unknown as Record<string, unknown>;
    } finally {
      db.close();
    }
    expect(back, "the layer did not come back at all").toBeDefined();
    for (const k of layerFields()) {
      expect(back![k], `layer field "${k}" was lost through the browser writer`).toEqual(
        (FULL as Record<string, unknown>)[k],
      );
    }
  });

  it("⚠ the storage key never reaches the drawing — the reader folds it back in", async () => {
    const db = await nodeSqlEngine.open(null);
    try {
      writeDocument(db, JSON.stringify(serialize(drawingWithFull())));
      const raw = db.all("SELECT value FROM document WHERE key = 'doc'")[0]!.value as string;
      expect(JSON.parse(raw)[LAYER_EXTRAS][FULL.id]).toMatchObject({ transparency: 0.5, parent: "0" });
      expect(JSON.parse(readDocument(db))[LAYER_EXTRAS]).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it("⚠ ADDITIVE — plain layers write no new key, so a plain drawing's file is unchanged", async () => {
    const db = await nodeSqlEngine.open(null);
    try {
      writeDocument(db, JSON.stringify(serialize(createDrawing())));
      const raw = db.all("SELECT value FROM document WHERE key = 'doc'")[0]!.value as string;
      expect(raw).not.toContain(LAYER_EXTRAS);
    } finally {
      db.close();
    }
  });

  it("⚠ ADDITIVE — an OLDER reader, which overlays the rows and never folds the key in, still opens it", async () => {
    // What a pre-fix build's `amdr_read` hands its `deserialize`: the blob with
    // `layerExtras` left in it, and layers as their nine columns only.
    const db = await nodeSqlEngine.open(null);
    try {
      writeDocument(db, JSON.stringify(serialize(drawingWithFull())));
      const blob = JSON.parse(db.all("SELECT value FROM document WHERE key = 'doc'")[0]!.value as string);
      const rows = db.all("SELECT id, name, color, lineweight, linetype, on_, frozen, locked, plot FROM layer");
      const old = {
        ...blob,
        version: 2,
        name: "x",
        handleSeq: 0,
        activeLayerId: "0",
        layers: rows.map((r) => ({ ...r, on: r.on_ !== 0, frozen: r.frozen !== 0, locked: r.locked !== 0, plot: r.plot !== 0 })),
        entities: [],
      };
      const { drawing, dropped } = deserialize(old, "x");
      expect(drawing.layers().find((l) => l.id === FULL.id)?.name).toBe(FULL.name);
      expect(dropped.layers, "an older reader would have dropped rows over the new key").toBe(0);
    } finally {
      db.close();
    }
  });

  it("⚠ the COLUMNS win over an extra that names one", async () => {
    const db = await nodeSqlEngine.open(null);
    try {
      const dto = serialize(drawingWithFull()) as unknown as Record<string, unknown>;
      writeDocument(db, JSON.stringify(dto));
      const blob = JSON.parse(db.all("SELECT value FROM document WHERE key = 'doc'")[0]!.value as string);
      blob[LAYER_EXTRAS][FULL.id].color = "#000000";
      db.run("UPDATE document SET value = ?1 WHERE key = 'doc'", [JSON.stringify(blob)]);
      const walls = JSON.parse(readDocument(db)).layers.find((l: Layer) => l.id === FULL.id);
      expect(walls.color).toBe(FULL.color);
    } finally {
      db.close();
    }
  });
});

/**
 * ⛔⛔ **The RUST path, read from a file Rust wrote.** `desktop-written.amdr` is
 * `amdr_write` over `input.json`; the Rust test
 * `every_layer_field_survives_the_desktop_round_trip` checks the same from its
 * side, generically over the input's keys — which is why the input must hold
 * every field enumerated here.
 */
describe("⛔⛔ the RUST path: input.json → amdr_write → desktop-written.amdr → deserialize", () => {
  const input = JSON.parse(readFileSync(cross("input.json"), "utf8")) as { doc: { layers: Record<string, unknown>[] } };
  const inWalls = input.doc.layers.find((l) => l.id === "walls")!;

  it("⚠ the Rust fixture's input populates EVERY Layer field — or the Rust side proves less", () => {
    expect(Object.keys(inWalls).sort(), "regenerate fixtures/amdr-cross (AMDR_CROSS_WRITE=1)").toEqual(layerFields());
  });

  it("⛔⛔ every Layer field comes back out of the file RUST wrote", async () => {
    const db = await nodeSqlEngine.open(forMemory(new Uint8Array(readFileSync(cross("desktop-written.amdr")))));
    let back: Record<string, unknown> | undefined;
    try {
      const read = deserialize(JSON.parse(readDocument(db)), "x").drawing;
      back = read.layers().find((l) => l.id === "walls") as unknown as Record<string, unknown>;
    } finally {
      db.close();
    }
    for (const k of layerFields()) {
      expect(back![k], `layer field "${k}" was lost through the DESKTOP writer`).toEqual(inWalls[k]);
    }
  });
});
