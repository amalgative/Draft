import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine, type BlockRefEntity } from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { defaultLayers, type Layer } from "../engine/scene/layer";
import { isNested, type XrefMode } from "../engine/scene/xref";
import { serialize } from "./amdr";
import { loadXref, type ReadDrawing } from "./xrefLoad";

/**
 * Reading an external reference, and the three rules that only appear once one
 * file references another (spec.md §7.5).
 *
 * **The filesystem is a Record of drawings**, which is the whole reason the read
 * is injected: nesting, overlays, broken cycles and a missing file are all
 * arrangements of FILES, and none of them is reachable from a test that can only
 * make one drawing in memory.
 */

const layer = (id: string, color = "#888888"): Layer => ({
  id,
  name: id,
  color,
  lineweight: 0.25,
  linetype: "Continuous",
  on: true,
  frozen: false,
  locked: false,
  plot: true,
});

/** A drawing with one line, on a layer named for it, at a distinctive place. */
function drawingWith(name: string, layerId: string, x: number): Drawing {
  const d = new Drawing(name, name);
  d.setLayers([...defaultLayers(), layer(layerId)]);
  d.add(makeLine(d.nextId(), { x, y: 0 }, { x: x + 1, y: 0 }, layerId));
  return d;
}

/** Give `host` a reference to `path`, as a save would have written it. */
function reference(host: Drawing, path: string, prefix: string, mode: XrefMode): void {
  const inner = drawingWith(prefix, `${prefix}|CACHED`, -99);
  host.setBlock({
    id: prefix,
    name: prefix,
    basePoint: { x: 0, y: 0 },
    entities: [...inner.all()],
    source: { path, mode, status: "loaded", via: [] },
  });
  const ref: BlockRefEntity = {
    id: host.nextId(),
    layerId: host.activeLayer,
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeBlockRefFields(prefix, { x: 0, y: 0 }),
  } as BlockRefEntity;
  host.add(ref);
}

const fs = (files: Record<string, Drawing>): ReadDrawing => {
  return async (path) => (files[path] ? JSON.stringify(serialize(files[path])) : null);
};

describe("attaching a file", () => {
  it("names the definition after the file and mangles everything inside it", () => {
    return loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/site.amdr": drawingWith("Site", "A-WALL", 10) }),
    }).then((load) => {
      expect(load.definition.name).toBe("site");
      expect(load.definition.source).toMatchObject({ mode: "attach", status: "loaded", via: [] });
      // The one identifier that is NOT prefixed is the reference's own name —
      // there is nothing outside it to collide with.
      expect(load.definition.entities.map((e) => e.layerId)).toEqual(["site|A-WALL"]);
      expect(load.layers.map((l) => l.id)).toEqual(["site|0", "site|A-WALL"]);
      expect(load.layers.map((l) => l.name)).toEqual(["site|0", "site|A-WALL"]);
    });
  });

  it("brings the file's own STYLES in, prefixed, so its text keeps its font", () => {
    return loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/site.amdr": drawingWith("Site", "A-WALL", 10) }),
    }).then((load) => {
      expect(load.textStyles.map((s) => s.id)).toContain("site|Standard");
      expect(load.dimStyles.map((s) => s.id)).toContain("site|Standard");
    });
  });

  it("reports a file that is not there rather than throwing", async () => {
    const load = await loadXref({
      path: "/j/gone.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({}),
    });
    expect(load.definition.source).toMatchObject({ status: "unresolved" });
    expect(load.definition.source!.problem).toMatch(/no file at \/j\/gone\.amdr/);
    // A row still exists, so the panel has something to point Reload at.
    expect(load.definition.name).toBe("gone");
    expect(load.definition.entities).toEqual([]);
  });
});

describe("nesting — an ATTACHED reference travels with its host (§7.5)", () => {
  const building = drawingWith("Building", "A-DOOR", 100);
  const site = drawingWith("Site", "A-WALL", 10);
  reference(site, "/j/building.amdr", "building", "attach");
  const files = fs({ "/j/site.amdr": site, "/j/building.amdr": building });

  it("brings the grandchild in under BOTH prefixes", async () => {
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    const nested = load.blocks.find((b) => b.id === "site|building")!;
    expect(nested).toBeDefined();
    expect(nested.entities.map((e) => e.layerId)).toEqual(["site|building|A-DOOR"]);
    expect(load.layers.map((l) => l.id)).toContain("site|building|A-DOOR");
  });

  it("replaces the CACHED copy rather than adding a second one", async () => {
    // `site.amdr` was saved with a copy of building's geometry inside it (that
    // is what `reference` writes, and what `amdr.ts` writes for real). A load
    // that pushed the fresh geometry alongside the stale copy would leave the
    // drawing showing both — the line at -99 is what the stale copy holds.
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    const nested = load.blocks.filter((b) => b.id === "site|building");
    expect(nested).toHaveLength(1);
    expect(nested[0].entities.map((e) => e.layerId)).not.toContain("site|building|building|CACHED");
  });

  it("records the parent, so the nested one cannot be reloaded on its own", async () => {
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    const nested = load.blocks.find((b) => b.id === "site|building")!;
    expect(isNested(nested.source!)).toBe(true);
    expect(nested.source!.via).toEqual(["/j/site.amdr"]);
    expect(isNested(load.definition.source!)).toBe(false);
  });
});

describe("a file saved with a reference already resolved inside it", () => {
  it("re-resolves only its OWN references, never the ones it inherited", async () => {
    // `middle.amdr` was saved after resolving site, so its block table holds
    // `site` (its own, `via: []`) AND `site|building` (inherited, `via: [site]`).
    // Re-resolving the inherited one from here would mangle it by ITS file's
    // prefix rather than by site's, putting the same geometry in the drawing
    // twice under two different names.
    const building = drawingWith("Building", "A-DOOR", 100);
    const site = drawingWith("Site", "A-WALL", 10);
    reference(site, "/j/building.amdr", "building", "attach");
    const files = fs({ "/j/site.amdr": site, "/j/building.amdr": building });

    const inner = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/middle.amdr",
      read: files,
    });
    const middle = new Drawing("m", "Middle");
    middle.setLayers([...defaultLayers(), ...inner.layers]);
    for (const b of inner.blocks) middle.setBlock(b);
    middle.setBlock(inner.definition);

    const load = await loadXref({
      path: "/j/middle.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ ...{ "/j/site.amdr": site, "/j/building.amdr": building }, "/j/middle.amdr": middle }),
    });

    // ⚠ The block ID alone CANNOT SEE THIS, and a mutation said so. Re-resolving
    // the inherited row writes its result back under the same key, so the id
    // `middle|site|building` is there either way — what changes is the geometry
    // underneath it, which is mangled by the file it was re-read from rather
    // than by the one that brought it in. The LAYER is where the two differ.
    const grandchild = load.blocks.find((b) => b.id === "middle|site|building")!;
    expect(grandchild.entities.map((e) => e.layerId)).toEqual(["middle|site|building|A-DOOR"]);
    expect(load.layers.map((l) => l.id)).toContain("middle|site|building|A-DOOR");
    expect(load.layers.filter((l) => l.id.startsWith("middle|building"))).toEqual([]);
  });
});

describe("an OVERLAY is visible only in its direct host (§7.5)", () => {
  const building = drawingWith("Building", "A-DOOR", 100);
  const site = drawingWith("Site", "A-WALL", 10);
  reference(site, "/j/building.amdr", "building", "overlay");
  const files = fs({ "/j/site.amdr": site, "/j/building.amdr": building });

  it("does NOT travel when its host is itself referenced", async () => {
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    expect(load.blocks.map((b) => b.id)).not.toContain("site|building");
    // Site's OWN geometry is unaffected — the test can tell "dropped the
    // overlay" from "dropped everything".
    expect(load.definition.entities.map((e) => e.layerId)).toEqual(["site|A-WALL"]);
    expect(load.notes.join(" ")).toMatch(/building is an overlay in site/);
  });

  it("takes the reference to it with it, rather than leaving a dangling one", async () => {
    // A blockref pointing at a definition that is not there draws nothing and is
    // still selectable — the kind of object a drafter finds by moving it.
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    expect(load.definition.entities.some((e) => e.type === "blockref")).toBe(false);
  });

  it("loads normally when it IS the direct reference", async () => {
    const load = await loadXref({
      path: "/j/building.amdr",
      mode: "overlay",
      hostPath: "/j/host.amdr",
      read: files,
    });
    expect(load.definition.source!.mode).toBe("overlay");
    expect(load.definition.entities.map((e) => e.layerId)).toEqual(["building|A-DOOR"]);
  });
});

describe("circular references are detected and BROKEN (§7.5)", () => {
  it("stops at the file already on the branch, and says which loop", async () => {
    // b → a → b. Two files that reference EACH OTHER, which is the case a
    // consultant and an architect produce without either of them meaning to.
    // Without the guard this recurses until the stack gives out.
    const a = drawingWith("A", "A-WALL", 10);
    const b = drawingWith("B", "B-WALL", 20);
    reference(b, "/j/a.amdr", "a", "attach");
    reference(a, "/j/b.amdr", "b", "attach");
    const files = fs({ "/j/a.amdr": a, "/j/b.amdr": b });

    const load = await loadXref({
      path: "/j/b.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: files,
    });
    expect(load.notes.join(" ")).toMatch(/host → b → a → b — circular reference, broken here/);
    // Everything OUTSIDE the loop still loads, which is what "broken" has to
    // mean: b's own geometry, and a read fresh from disk one level down.
    // b's own line, and b's REFERENCE to a — which survives because a is not
    // what the loop was cut at.
    expect(load.definition.entities.map((e) => `${e.type}:${e.layerId}`)).toEqual([
      "line:b|B-WALL",
      "blockref:b|0",
    ]);
    expect(
      load.blocks.find((x) => x.id === "b|a")!.entities.map((e) => `${e.type}:${e.layerId}`),
    ).toEqual(["line:b|a|A-WALL", "blockref:b|a|0"]);
    // Where the loop was cut, the CACHED copy stands in — a hole would be worse,
    // and the line on the CACHED layer is how the test knows it is the cache
    // rather than a re-read.
    const cut = load.blocks.find((x) => x.id === "b|a|b")!;
    expect(cut.entities.map((e) => e.layerId)).toEqual(["b|a|b|CACHED"]);
  });

  it("catches the host itself, which is the shortest loop there is", async () => {
    const host = drawingWith("Host", "H-WALL", 0);
    const load = await loadXref({
      path: "/j/host.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/host.amdr": host }),
    });
    expect(load.definition.source!.status).toBe("unresolved");
    expect(load.definition.source!.problem).toMatch(/circular reference/);
  });

  it("lets the same file in TWICE on different branches", async () => {
    // Not a cycle: a → c and a → b → c is a diamond, and refusing it would make
    // a shared detail block unreferenceable from two drawings.
    const c = drawingWith("C", "C-WALL", 30);
    const b = drawingWith("B", "B-WALL", 20);
    reference(b, "/j/c.amdr", "c", "attach");
    const a = drawingWith("A", "A-WALL", 10);
    reference(a, "/j/b.amdr", "b", "attach");
    reference(a, "/j/c.amdr", "c", "attach");

    const load = await loadXref({
      path: "/j/a.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/a.amdr": a, "/j/b.amdr": b, "/j/c.amdr": c }),
    });
    expect(load.notes.join(" ")).not.toMatch(/circular/);
    expect(load.blocks.map((x) => x.id)).toEqual(
      expect.arrayContaining(["a|b", "a|c", "a|b|c"]),
    );
  });
});

describe("a nested file that cannot be read", () => {
  it("keeps the copy the parent was saved with, and says so", async () => {
    const site = drawingWith("Site", "A-WALL", 10);
    reference(site, "/j/building.amdr", "building", "attach");
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      // building.amdr is NOT in the filesystem.
      read: fs({ "/j/site.amdr": site }),
    });
    // The whole reference still loads — one missing grandchild must not cost the
    // building it is part of.
    expect(load.definition.source!.status).toBe("loaded");
    const nested = load.blocks.find((b) => b.id === "site|building")!;
    expect(nested.entities.map((e) => e.layerId)).toEqual(["site|building|CACHED"]);
    expect(nested.source!.problem).toMatch(/no file at/);
    expect(load.notes.join(" ")).toMatch(/The copy saved in site is being used instead/);
  });
});

describe("multi-format external XREF resolution", () => {
  it("delegates DWG, DXF, 3DM, AI, and SVG paths to loadExternal and mangles their entities and layers", async () => {
    for (const ext of ["dwg", "dxf", "3dm", "ai", "svg"]) {
      const path = `/plans/consultant.${ext}`;
      const extDrawing = drawingWith("consultant", "ARCH-WALL", 15);
      const load = await loadXref({
        path,
        mode: "attach",
        hostPath: "/plans/host.amdr",
        read: async () => null,
        loadExternal: async (p) => {
          expect(p).toBe(path);
          return { drawing: extDrawing };
        },
      });
      expect(load.definition.source?.status).toBe("loaded");
      expect(load.definition.name).toBe("consultant");
      expect(load.definition.entities.map((e) => e.layerId)).toEqual(["consultant|ARCH-WALL"]);
      expect(load.layers.map((l) => l.id)).toContain("consultant|ARCH-WALL");
    }
  });

  it("marks an external XREF unresolved when loadExternal returns failed", async () => {
    const load = await loadXref({
      path: "/plans/broken.dwg",
      mode: "overlay",
      hostPath: "/plans/host.amdr",
      read: async () => null,
      loadExternal: async () => ({ failed: "Corrupt DWG header" }),
    });
    expect(load.definition.source?.status).toBe("unresolved");
    expect(load.definition.source?.problem).toBe("Corrupt DWG header");
    expect(load.definition.entities).toEqual([]);
  });
});
