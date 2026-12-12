import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import {
  approveDrawing,
  mayRead,
  readEntities,
  readStubs,
  readSummary,
  resetAccessRecord,
  revokeAllReads,
} from "../bridge/geometry";
import {
  approvePlugin,
  connectionIdFor,
  forgetLoaded,
  noteLoaded,
  pluginIdOf,
  revokeAllPlugins,
  revokePlugin,
} from "./pluginConsent";

/**
 * ⚠⚠ **A PLUGIN READS THROUGH THE SOCKET CLIENT'S OWN GATE**, so this drives
 * the READERS rather than the router. A test that only called `mayRead` would
 * pass over a reader that had been left on `drawingApproved` — which is the
 * shape of the bug the routing exists to make impossible.
 */
const HASH = "a".repeat(64);
const OTHER = "b".repeat(64);

function drawn(id = "d1"): Drawing {
  const d = new Drawing(id, `Drawing ${id}`);
  d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
  return d;
}

beforeEach(() => {
  revokeAllReads();
  revokeAllPlugins();
  forgetLoaded("demo");
  resetAccessRecord();
});

describe("a plugin's reads go through the readers that already existed", () => {
  it("an unapproved plugin is refused the SUMMARY", () => {
    noteLoaded("demo", HASH);
    const r = readSummary(connectionIdFor("demo"), drawn());
    expect(r).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("an approved, running plugin gets it", () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    const r = readSummary(connectionIdFor("demo"), drawn());
    expect(r.allowed).toBe(true);
  });

  it("and the same routing is on ENTITIES, not only on the summary", () => {
    const d = drawn();
    const ids = [...d.all()].map((e) => e.id);
    noteLoaded("demo", HASH);
    expect(readEntities(connectionIdFor("demo"), d, ids).allowed).toBe(false);
    approvePlugin("demo", HASH);
    expect(readEntities(connectionIdFor("demo"), d, ids).allowed).toBe(true);
  });

  it("and on STUBS — all three readers, not two of them", () => {
    const area = { minX: -100, minY: -100, maxX: 100, maxY: 100 };
    noteLoaded("demo", HASH);
    expect(readStubs(connectionIdFor("demo"), drawn(), area).allowed).toBe(false);
    approvePlugin("demo", HASH);
    expect(readStubs(connectionIdFor("demo"), drawn(), area).allowed).toBe(true);
  });

  /** ⚠ The hash doing its work through the whole path, not just in the store. */
  it("a plugin running DIFFERENT source than was approved is refused", () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", OTHER);
    expect(readSummary(connectionIdFor("demo"), drawn()).allowed).toBe(false);
  });

  it("revoking takes the read away from a plugin already running", () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    revokePlugin("demo");
    expect(readSummary(connectionIdFor("demo"), drawn()).allowed).toBe(false);
  });
});

describe("⚠⚠ the two stores do not answer for one another", () => {
  it("approving a plugin grants a SOCKET client nothing", () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    expect(mayRead("ws://localhost:4517", "d1")).toBe(false);
  });

  /**
   * ⚠ The inert direction, pinned so it stays inert: writing a plugin id into
   * the socket store is a grant that grants nothing, rather than a back door.
   */
  it("approving a plugin id as a DRAWING PAIR grants the plugin nothing", () => {
    approveDrawing(connectionIdFor("demo"), "d1");
    noteLoaded("demo", HASH);
    expect(mayRead(connectionIdFor("demo"), "d1")).toBe(false);
  });

  it("a plugin's approval is not per drawing — it reads a second one too", () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    expect(mayRead(connectionIdFor("demo"), "d1")).toBe(true);
    expect(mayRead(connectionIdFor("demo"), "d2")).toBe(true);
  });

  it("a socket client's approval IS per drawing, unchanged", () => {
    approveDrawing("ws://localhost:4517", "d1");
    expect(mayRead("ws://localhost:4517", "d1")).toBe(true);
    expect(mayRead("ws://localhost:4517", "d2")).toBe(false);
  });
});

describe("⚠⚠ nothing that merely looks like a plugin id gets in", () => {
  it("a malformed plugin connection is refused rather than asked of the socket store", () => {
    approveDrawing("plugin.a.b", "d1");
    expect(pluginIdOf("plugin.a.b")).toBeNull();
    expect(mayRead("plugin.a.b", "d1")).toBe(false);
  });

  it("the bare prefix is not a plugin", () => {
    approveDrawing("plugin.", "d1");
    expect(mayRead("plugin.", "d1")).toBe(false);
  });

  it("an id with a capital or a space is not one either", () => {
    for (const bad of ["plugin.Demo", "plugin.my demo", "plugin.demo/../x"]) {
      approveDrawing(bad, "d1");
      expect(mayRead(bad, "d1")).toBe(false);
    }
  });

  /** ⚠ `connectionId` is the endpoint the drafter typed, so this cannot arise — pinned anyway. */
  it("a URL is never read as a plugin", () => {
    approveDrawing("ws://plugin.demo/", "d1");
    expect(pluginIdOf("ws://plugin.demo/")).toBeNull();
    expect(mayRead("ws://plugin.demo/", "d1")).toBe(true);
  });
});
