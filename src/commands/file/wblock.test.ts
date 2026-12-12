import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeCircle, makeLine } from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import { deserialize } from "../../io/amdr";
import { readDocument } from "../../io/amdrSqlite";
import { pt } from "../../engine/geometry/vec";
import { registry } from "../registry";
import type { CommandDef } from "../types";
import { resetWritten, writtenBytes } from "../../ipc/browserFiles";
import { delivered } from "../../testing/vitestSetup";
import { nodeSqlEngine } from "../../testing/nodeSqlEngine";

/**
 * ⚠ The picker is REAL unless a case sets `pickAnswer` — only the same-file
 * refusal needs it, because a browser SAVE AS mints a fresh path every time and
 * so can never answer the source drawing's own (W2).
 */
let pickAnswer: string | null = null;
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSaveDrawing: vi.fn(async (name: string) => pickAnswer ?? actual.pickSaveDrawing(name)),
  };
});

import { wblockCommand } from "./wblockCommand";

/**
 * WBLOCK (spec.md §7.8), driven end to end.
 *
 * **The filesystem is the browser one**, which is a real code path rather than
 * a mock: with no Tauri, `pickSaveDrawing` answers a new path, `amdrWrite` writes
 * a real `.amdr` (W2 — it was JSON in a localStorage slot), and `amdrDeliver`
 * hands it over, which vitest RECORDS (`src/testing/vitestSetup.ts`). What is
 * read below is the delivered file's own payload — the file a drafter would get.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const P = pt;

beforeEach(() => {
  delivered.length = 0;
  resetWritten();
  pickAnswer = null;
});

function harness() {
  const drawing = new Drawing("d", "Plan");
  drawing.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL", color: "#ff0000" },
  ]);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const seen: string[] = [];
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) seen.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
  return seen;
}

/** Whatever the command wrote, read back as a drawing. */
async function written(): Promise<Drawing> {
  expect(delivered, "WBLOCK handed over no file").toHaveLength(1);
  const db = await nodeSqlEngine.open(delivered[0]!.bytes);
  try {
    return deserialize(JSON.parse(readDocument(db)), "loaded").drawing;
  } finally {
    db.close();
  }
}

describe("WBLOCK is no longer a refusal", () => {
  it("has left §15's unbuilt list and answers to `W` exactly", () => {
    // `W` used to draw a WEDGE by fuzzy match, which is the defect
    // `unbuilt.ts` exists for.
    expect(registry.resolve("w")?.id).toBe("block.wblock");
    expect(registry.resolve("wblock")?.id).toBe("block.wblock");
  });
});

describe("WBLOCK ▸ Selection", () => {
  it("writes the selection, translated so the base point is the origin", async () => {
    const { drawing, session, echoes } = harness();
    drawing.addMany([
      makeLine("a", P(10, 10), P(20, 10), "A-WALL"),
      makeLine("stays", P(90, 90), P(99, 99), "0"),
    ]);
    drawing.setSelection(["a"]);

    const seen = await run(session, wblockCommand, ["Selection", "10,10"]);
    expect(seen[0]).toBe("Write a <Selection>, or");
    expect(seen[1]).toBe("Specify the base point — it becomes the origin of the new drawing");

    const out = await written();
    expect([...out.all()].map((e) => e.id)).toEqual(["a"]);
    expect((out.get("a") as ReturnType<typeof makeLine>).a).toEqual({ x: 0, y: 0 });
    expect(echoes.some((e) => e.includes("1 object"))).toBe(true);
    // Nothing here changed: WBLOCK is a WRITE (§7.8).
    expect(drawing.count).toBe(2);
  });

  it("takes Selection on a bare Enter, which is the default the prompt shows", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", P(0, 0), P(1, 0), "0"));
    drawing.setSelection(["a"]);
    // ⚠ Enter, not "Selection". A `getString` with no `defaultValue` CANCELS on
    // it, so the `<Selection>` in the prompt would be advertising a gesture that
    // silently does nothing.
    await run(session, wblockCommand, ["", "0,0"]);
    const out = await written();
    expect([...out.all()].map((e) => e.id)).toEqual(["a"]);
  });

  it("says when the closure brought objects the drafter did not select", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setBlock({
      id: "door",
      name: "door",
      basePoint: P(0, 0),
      entities: [makeLine("in-door", P(0, 0), P(1, 0), "A-WALL")],
    });
    drawing.addMany([
      makeCircle("c", P(0, 0), 1, "0"),
      {
        id: "r",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("door", P(2, 2)),
      },
    ]);
    drawing.setSelection(["c", "r"]);
    await run(session, wblockCommand, ["Selection", "0,0"]);

    // A definition is not an ENTITY, so nothing "came too" — the message must
    // not fire for the blocks that travel, only for geometry.
    expect(echoes.some((e) => e.includes("came too"))).toBe(false);
    const out = await written();
    expect(out.blocks().map((b) => b.id)).toEqual(["door"]);
    expect(out.layers().map((l) => l.id).sort()).toEqual(["0", "A-WALL"]);
  });

  it("REFUSES to write over the drawing it is extracting from", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine("a", P(0, 0), P(1, 0), "0"));
    drawing.setSelection(["a"]);
    // The picker answers the source drawing's own path — exactly the collision
    // §7.8 refuses. (It was the browser's one fixed slot path until W2.)
    drawing.filePath = "plan.amdr";
    pickAnswer = "plan.amdr";

    await run(session, wblockCommand, ["Selection", "0,0"]);
    expect(echoes.join("\n")).toContain("will not write over the drawing it is extracting from");
    // ⚠ And it wrote NOTHING. A refusal that had already written the file would
    // be a message about a drawing that was already gone.
    expect(delivered).toHaveLength(0);
    expect(writtenBytes("plan.amdr")).toBeUndefined();
  });

  /**
   * ⚠⚠ **A WRITTEN PART IS A NEW DOCUMENT, AND IT GETS ITS OWN SCOPE.**
   *
   * The file carries the parent's ids — `plan.md` §3.11, ids are stable — and it
   * used to carry no `author`, because `drawingFrom` set none and `serialize` omits
   * the field when there is none. `deserialize` then INFERS the tag from the ids,
   * which are the parent's, and `restoreHandles` brings the parent's watermark
   * across: measured, the reopened part minted `<parent>-3` while the parent was
   * about to mint `<parent>-3`. **Two documents, one scope, the same next id** —
   * §18.2's collision, reached through the export door rather than the wire.
   */
  it("⚠⚠ the written part does not go on minting the PARENT's ids", async () => {
    const { drawing, session } = harness();
    drawing.setAuthorTag("k7");
    drawing.add(makeLine("k7-1", P(0, 0), P(1, 0), "0"));
    drawing.restoreHandles(1);
    drawing.setSelection(["k7-1"]);

    await run(session, wblockCommand, ["Selection", "0,0"]);
    const out = await written();

    expect(out.author, "the part inherited its parent's scope").not.toBe("k7");
    expect(out.author, "and has one of its own").not.toBe("");
    // The entity keeps the id it arrived with; only what comes NEXT is rescoped.
    expect([...out.all()].map((e) => e.id)).toEqual(["k7-1"]);
    expect(out.nextId()).not.toBe(drawing.nextId());
  });
});

describe("WBLOCK ▸ Block", () => {
  it("writes a definition about its OWN base point, without asking for one", async () => {
    const { drawing, session } = harness();
    drawing.setBlock({
      id: "door",
      name: "door",
      basePoint: P(5, 0),
      entities: [makeLine("leaf", P(5, 0), P(5, 8), "A-WALL")],
    });

    // Two answers only — the source and the name. A third prompt here would be
    // the base point being asked for twice (§7.8).
    const seen = await run(session, wblockCommand, ["Block", "door"]);
    expect(seen[1]).toBe("Enter block name <door>");

    const out = await written();
    const leaf = out.get("leaf") as ReturnType<typeof makeLine>;
    expect(leaf.a).toEqual({ x: 0, y: 0 });
    expect(leaf.b).toEqual({ x: 0, y: 8 });
    // Written as GEOMETRY, not as a reference to itself.
    expect(out.blocks()).toHaveLength(0);
    expect(out.layers().map((l) => l.id)).toEqual(["A-WALL"]);
  });

  it("refuses an unknown name and names what is wrong", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setBlock({ id: "door", name: "door", basePoint: P(0, 0), entities: [] });
    await run(session, wblockCommand, ["Block", "window"]);
    expect(echoes.join("\n")).toContain('No block named "window".');
    expect(delivered).toHaveLength(0);
  });

  it("says so when the drawing has no definitions at all", async () => {
    const { session, echoes } = harness();
    await run(session, wblockCommand, ["Block"]);
    expect(echoes).toContain("This drawing has no block definitions. BLOCK makes one.");
  });
});
