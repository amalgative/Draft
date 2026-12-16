import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { defaultLayers, type Layer } from "../../engine/scene/layer";
import { serialize } from "../../io/amdr";
import { loadXref, type ReadDrawing } from "../../io/xrefLoad";
import { rememberFile } from "../../ipc/browserFiles";
import { loadExternalXrefDrawing } from "./xrefImport";
import { zipStore } from "../../io/zipStore";
import { applyXref, describeLoad, directXrefs, reloadXref, xrefs } from "./xrefCommands";
import { describeXref } from "../../ui/panels/XrefsPanel";
import { describeUse } from "../../ui/panels/BlocksPanel";
import { registry } from "../registry";
import type { XrefSource } from "../../engine/scene/xref";

/**
 * What a host does with a reference once it has read one (spec.md §7.5).
 *
 * The load is tested next door; this is the half about the HOST — the merge, and
 * §7.5's one sentence about what a reload must not destroy: "on reload, new
 * geometry is merged in but the host's overrides survive".
 */

const layer = (id: string, color: string): Layer => ({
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

/** The referenced file: one line on A-WALL, GREEN, unless a second is asked for. */
function siteFile(lines: number): Drawing {
  const d = new Drawing("site", "Site");
  d.setLayers([...defaultLayers(), layer("A-WALL", "#00ff00")]);
  for (let i = 0; i < lines; i++) {
    d.add(makeLine(d.nextId(), { x: i, y: 0 }, { x: i + 1, y: 0 }, "A-WALL"));
  }
  return d;
}

const fs = (files: Record<string, Drawing>): ReadDrawing => {
  return async (path) => (files[path] ? JSON.stringify(serialize(files[path])) : null);
};

/** A host with `/j/site.amdr` attached, and the mutable filesystem behind it. */
async function hostWithSite(): Promise<{ host: Drawing; files: Record<string, Drawing> }> {
  const files: Record<string, Drawing> = { "/j/site.amdr": siteFile(1) };
  const host = new Drawing("h", "Host");
  host.filePath = "/j/host.amdr";
  const load = await loadXref({
    path: "/j/site.amdr",
    mode: "attach",
    hostPath: host.filePath,
    read: fs(files),
  });
  applyXref(host, load, true);
  return { host, files };
}

describe("merging a reference into the host", () => {
  it("puts the geometry in a definition and the layers in the table", async () => {
    const { host } = await hostWithSite();
    expect(host.block("site")!.entities).toHaveLength(1);
    expect(host.layers().map((l) => l.id)).toEqual(["0", "site|0", "site|A-WALL"]);
    // The host's own layer 0 is untouched, which is the whole point of mangling.
    expect(host.layer("0")!.color).not.toBe("#00ff00");
    expect(host.layer("site|A-WALL")!.color).toBe("#00ff00");
  });

  it("makes the reference findable as an xref rather than as a block", async () => {
    const { host } = await hostWithSite();
    host.setBlock({ id: "Door", name: "Door", basePoint: { x: 0, y: 0 }, entities: [] });
    expect(xrefs(host).map((d) => d.id)).toEqual(["site"]);
    expect(directXrefs(host).map((d) => d.id)).toEqual(["site"]);
    // …while still being a definition, which is what gives it EXPLODE and PURGE.
    expect(host.blocks().map((b) => b.id).sort()).toEqual(["Door", "site"]);
  });
});

describe("VISRETAIN — §7.5's sentence about what a reload must not destroy", () => {
  it("merges the NEW geometry in and keeps the host's layer override", async () => {
    const { host, files } = await hostWithSite();
    // The host restyles the referenced layer — red, and frozen — which is
    // exactly what §7.5 says it may do "without modifying the source file".
    host.updateLayer("site|A-WALL", { color: "#ff0000", frozen: true });
    // Somebody else edits the referenced drawing.
    files["/j/site.amdr"] = siteFile(3);

    const said = await reloadXref(host, host.block("site")!, fs(files), true);

    // ⚠ `.ok` rather than sniffing the text: the message is translated now, and
    // three call sites used to decide severity with startsWith("Reloaded").
    expect(said.ok).toBe(true);
    expect(said.message).toMatch(/^Reloaded site — 3 objects/);
    expect(host.block("site")!.entities).toHaveLength(3);
    expect(host.layer("site|A-WALL")).toMatchObject({ color: "#ff0000", frozen: true });
  });

  it("takes the referenced file's own layer settings when it is OFF", async () => {
    const { host, files } = await hostWithSite();
    host.updateLayer("site|A-WALL", { color: "#ff0000", frozen: true });
    files["/j/site.amdr"] = siteFile(3);

    await reloadXref(host, host.block("site")!, fs(files), false);

    expect(host.block("site")!.entities).toHaveLength(3);
    expect(host.layer("site|A-WALL")).toMatchObject({ color: "#00ff00", frozen: false });
  });
});

describe("reloading when the file has moved", () => {
  it("keeps the geometry the drawing was saved with, and says why", async () => {
    const { host } = await hostWithSite();
    const said = await reloadXref(host, host.block("site")!, fs({}), true);

    expect(said.ok).toBe(false);
    expect(said.message).toMatch(/no file at \/j\/site\.amdr/);
    expect(said.message).toMatch(/geometry saved in this drawing is still shown/);
    // Replacing the definition with the loader's empty one would DELETE work
    // because a network drive was briefly unreachable, and a drafter would have
    // no way to get it back.
    expect(host.block("site")!.entities).toHaveLength(1);
    expect(host.block("site")!.source!.status).toBe("unresolved");
  });

  it("comes back to loaded when the file comes back", async () => {
    const { host, files } = await hostWithSite();
    await reloadXref(host, host.block("site")!, fs({}), true);
    expect(host.block("site")!.source!.status).toBe("unresolved");

    await reloadXref(host, host.block("site")!, fs(files), true);
    expect(host.block("site")!.source!.status).toBe("loaded");
    expect(host.block("site")!.source!.problem).toBeUndefined();
  });
});

describe("what a reload REFUSES", () => {
  it("a nested reference, naming the parent to reload instead", async () => {
    const { host } = await hostWithSite();
    const nested = {
      id: "site|building",
      name: "site|building",
      basePoint: { x: 0, y: 0 },
      entities: [],
      source: {
        path: "/j/building.amdr",
        mode: "attach",
        status: "loaded",
        via: ["/j/site.amdr"],
      } as XrefSource,
    };
    host.setBlock(nested);
    expect(await reloadXref(host, nested, fs({}), true)).toEqual({
      ok: false,
      message: '"site|building" came in through site — reload that instead.',
    });
    // And it is excluded from the list Reload offers, so it cannot be picked.
    expect(directXrefs(host).map((d) => d.id)).toEqual(["site"]);
    expect(xrefs(host).map((d) => d.id)).toEqual(["site", "site|building"]);
  });

  it("an ordinary block, rather than treating it as a broken reference", async () => {
    const { host } = await hostWithSite();
    const block = { id: "Door", name: "Door", basePoint: { x: 0, y: 0 }, entities: [] };
    host.setBlock(block);
    const asBlock = await reloadXref(host, block, fs({}), true);
    expect(asBlock.ok).toBe(false);
    expect(asBlock.message).toMatch(/is a block, not an external/);
  });
});

describe("what a drafter is told", () => {
  it("counts the objects, the nested references and the layers", async () => {
    const load = await loadXref({
      path: "/j/site.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/site.amdr": siteFile(2) }),
    });
    expect(describeLoad(load)).toBe("site — 2 objects, 2 layers.");
  });

  it("says 'object' and 'layer' rather than 'objects' and 'layers' for one", async () => {
    const one = new Drawing("s", "S");
    one.add(makeLine(one.nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0"));
    const load = await loadXref({
      path: "/j/one.amdr",
      mode: "attach",
      hostPath: "/j/host.amdr",
      read: fs({ "/j/one.amdr": one }),
    });
    expect(describeLoad(load)).toBe("one — 1 object, 1 layer.");
  });
});

describe("what a panel row says", () => {
  const src = (over: Partial<XrefSource> = {}): XrefSource => ({
    path: "/j/site.amdr",
    mode: "attach",
    status: "loaded",
    via: [],
    ...over,
  });

  it("stays quiet about the state every healthy row is in", () => {
    expect(describeXref(src(), 1, 12)).toBe("Attached · 1 reference · 12 objects");
  });

  it("names the state when there is one to act on", () => {
    expect(describeXref(src({ status: "unresolved" }), 1, 12)).toBe(
      "Attached · unresolved · 1 reference · 12 objects",
    );
  });

  it("distinguishes 'not placed' from 'unresolved' — they have opposite fixes", () => {
    // Not placed: the file was read and nothing points at it, so the fix is
    // XREF again. Unresolved: the file was not there, so the fix is on disk.
    expect(describeXref(src(), 0, 12)).toBe("Attached · not placed · 12 objects");
    expect(describeXref(src({ mode: "overlay" }), 2, 1)).toBe(
      "Overlay · 2 references · 1 object",
    );
  });
});

describe("what the BLOCKS panel says about a reference", () => {
  it("names it as external, because it is otherwise a door symbol on that row", async () => {
    // ⚠ Found by looking, not by testing. An xref IS a block definition, so it
    // appears in the Blocks panel — correctly, since PURGE is how one is
    // removed — and the row read exactly like a door symbol's. Clicking it
    // places another copy of somebody else's whole drawing.
    expect(describeUse(1, 3, true)).toBe("External reference · 1 reference · 3 objects");
    expect(describeUse(1, 3, false)).toBe("1 reference · 3 objects");
  });

  it("⚠⚠ names a §17.6 COMPONENT, and how much it will ask", () => {
    // The same argument one line up, for the same reason: clicking a component's
    // row starts an INSERT that asks questions an ordinary block never asks, and
    // a row reading like a door symbol's would make them arrive from nowhere.
    // The COUNT, because it says how much the drafter is about to be asked.
    expect(describeUse(1, 3, false, 2)).toBe("Component, 2 parameters · 1 reference · 3 objects");
    expect(describeUse(1, 3, false, 1)).toBe("Component, 1 parameter · 1 reference · 3 objects");
    expect(describeUse(1, 3, false, 0)).toBe("1 reference · 3 objects");
  });

  it("⚠ an XREF stays an xref even if it somehow declares parameters", () => {
    // Only one prefix fits, and "somebody else's drawing" is the one a drafter
    // must not miss — it decides whether the geometry is theirs to edit at all.
    expect(describeUse(1, 3, true, 2)).toBe("External reference · 1 reference · 3 objects");
  });

  it("still says Unused, which is what decides whether PURGE can take it", () => {
    expect(describeUse(0, 3, true)).toBe("External reference · Unused · 3 objects");
  });

  it("shows a reference the panel can actually see", async () => {
    // The two panels read the same table, so a definition the Xrefs panel calls
    // an xref must be one the Blocks panel can tell is an xref.
    const { host } = await hostWithSite();
    const def = host.blocks().find((b) => b.id === "site")!;
    expect(def.source).toBeDefined();
    expect(describeUse(1, def.entities.length, def.source !== undefined)).toMatch(
      /^External reference/,
    );
  });
});

describe("the command surface", () => {
  it("answers to §15's XR exactly, which a stub used to", () => {
    expect(registry.resolve("xr")?.id).toBe("xref.manage");
    expect(registry.search("xr")[0]?.id).toBe("xref.manage");
  });

  it("gives VISRETAIN a command, so the field the merge reads can be written", () => {
    expect(registry.resolve("visretain")?.id).toBe("settings.visretain");
  });

  it("loads and reloads a real DXF file through loadExternalXrefDrawing", async () => {
    const dxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "EXT-WALL",
      "10", "0", "20", "0", "30", "0",
      "11", "120", "21", "0", "31", "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const path = rememberFile({
      name: "plan.dxf",
      arrayBuffer: async () => new TextEncoder().encode(dxf).buffer,
    });
    const host = new Drawing("host", "Host");
    const first = await loadXref({
      path,
      mode: "attach",
      hostPath: "/work/host.amdr",
      read: async () => null,
      loadExternal: loadExternalXrefDrawing,
    });
    expect(first.definition.source?.status).toBe("loaded");
    expect(first.definition.entities.length).toBeGreaterThan(0);
    expect(first.layers.map((l) => l.id)).toContain("plan|EXT-WALL");

    applyXref(host, first, true);
    const reloaded = await reloadXref(
      host,
      host.block("plan")!,
      async () => null,
      true,
      loadExternalXrefDrawing,
    );
    expect(reloaded.ok).toBe(true);
  });

  it("attaches a .dwfx package through loadExternalXrefDrawing", async () => {
    const fpage = [
      `<FixedPage Width="960" Height="960" xmlns="http://schemas.microsoft.com/xps/2005/06">`,
      `  <Path Data="M 0 0 L 192 0" Stroke="#FF0000FF" />`,
      `</FixedPage>`,
    ].join("\n");
    const dwfx = zipStore([
      { name: "Documents/1/Pages/1.fpage", bytes: new TextEncoder().encode(fpage) },
    ]);
    const path = rememberFile({
      name: "sheet.dwfx",
      arrayBuffer: async () => dwfx.slice().buffer,
    });
    const first = await loadXref({
      path,
      mode: "attach",
      hostPath: "/work/host.amdr",
      read: async () => null,
      loadExternal: loadExternalXrefDrawing,
    });
    expect(first.definition.source?.status).toBe("loaded");
    expect(first.definition.entities).toHaveLength(1);
    expect(first.definition.entities[0]!.type).toBe("line");
  });
});
