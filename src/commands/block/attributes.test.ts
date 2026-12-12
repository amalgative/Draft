import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { attDefCommand, attEditCommand, tagProblem } from "./attributeCommands";
import { explodeCommand, insertCommand } from "./blockCommands";
import { attributeDefsOf } from "../../engine/scene/block";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
  type Entity,
  type TextEntity,
} from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import { pt } from "../../engine/geometry/vec";

/**
 * §7.4's ATTRIBUTES — "text fields whose value is per-instance".
 *
 * The section named three things it needed, and the tests follow them: a text that
 * knows it is a PLACEHOLDER (`tag`), a per-reference VALUE MAP, and an editing
 * surface. The claim that ties them together is the one worth pinning hardest:
 * **the geometry is shared and the value is not**, so two references to one
 * definition must be able to say different things while drawing the same lines.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** Answer a run of prompts, one at a time, as a drafter would. */
async function drive(session: CommandSession, lines: readonly string[]): Promise<void> {
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
}

const texts = (drawing: Drawing): TextEntity[] =>
  [...drawing.modelSpace().all()].filter((e): e is TextEntity => e.type === "text");

const refs = (drawing: Drawing): BlockRefEntity[] =>
  [...drawing.modelSpace().all()].filter((e): e is BlockRefEntity => e.type === "blockref");

/** A definition holding a line and a ROOM placeholder defaulting to "101". */
function roomTag(drawing: Drawing) {
  const def = {
    id: "ROOMTAG",
    name: "ROOMTAG",
    basePoint: pt(0, 0),
    entities: [
      makeLine("l", pt(0, 0), pt(4, 0), "0"),
      makeText("t", pt(1, 1), "101", 2.5, "0", { tag: "ROOM" }),
      // ⚠ An ORDINARY text as well, and it is load-bearing: without it every
      // fixture here has exactly one text, so "a placeholder is a text with a tag"
      // and "a placeholder is a text" are the same claim. A mutation dropping the
      // tag test survived until this line existed.
      makeText("label", pt(1, -2), "ROOM", 2.5, "0"),
    ],
  };
  drawing.setBlock(def);
  return def;
}

/** A reference to a definition, with whatever values it carries. */
function ref(
  drawing: Drawing,
  definitionId: string,
  at = pt(0, 0),
  attributes?: Record<string, string>,
): BlockRefEntity {
  return {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(definitionId, at, attributes ? { attributes } : {}),
  };
}

/**
 * The text a flattened room tag draws FOR ITS PLACEHOLDER.
 *
 * The definition also holds an ordinary label, so "the text" is two of them —
 * found by position rather than by content, since what the placeholder says is
 * the thing under test.
 */
const textIn = (parts: readonly Entity[]): TextEntity =>
  parts.filter((p): p is TextEntity => p.type === "text").find((t) => t.at.y > 0)!;

describe("a placeholder is a TEXT that knows its name", () => {
  it("carries a tag and nothing else new", () => {
    const t = makeText("t", pt(0, 0), "101", 2.5, "0", { tag: "ROOM" });
    expect(t.type).toBe("text");
    expect(t.tag).toBe("ROOM");
    // Everything an attribute needs, an ordinary text already had.
    expect(t.height).toBe(2.5);
    expect(t.styleId).toBe("Standard");
  });

  it("is SPARSE — an ordinary text carries no field about being one", () => {
    expect(Object.keys(makeText("t", pt(0, 0), "hi", 2.5, "0"))).not.toContain("tag");
  });

  it("DISPLAYS its tag while it is loose in the drawing", () => {
    // The conventional behaviour and the reason for it: a placeholder showing its
    // default value is indistinguishable from ordinary text at the moment a
    // drafter is deciding what to sweep into a block.
    const { drawing } = harness();
    const t = makeText("t", pt(0, 0), "101", 2.5, drawing.activeLayer, { tag: "ROOM" });
    drawing.add(t);
    const shown = drawing.displayed(t);
    expect(shown.type === "text" && shown.content).toBe("ROOM");
    // The entity itself is untouched — this is a display rule, not a mutation.
    expect(t.content).toBe("101");
  });

  it("refuses a tag with a space, and an empty one", () => {
    expect(tagProblem("ROOM NUMBER")).toMatch(/space/i);
    expect(tagProblem("  ")).toMatch(/needs a tag/i);
    expect(tagProblem("ROOM_NUMBER")).toBeNull();
  });
});

describe("the value is per-REFERENCE and the geometry is shared", () => {
  it("draws each reference's own value", () => {
    const { drawing } = harness();
    const def = roomTag(drawing);
    const lookup = (id: string) => drawing.block(id);
    const one = flattenBlockRef(ref(drawing, def.id, pt(0, 0), { ROOM: "204" }), lookup);
    const two = flattenBlockRef(ref(drawing, def.id, pt(20, 0), { ROOM: "205" }), lookup);

    expect(textIn(one).content).toBe("204");
    expect(textIn(two).content).toBe("205");
    // Same lines: the geometry is SHARED, which is the half attributes exist to
    // keep. Compared by length, since the two sit at different insertion points.
    const lineLength = (parts: readonly Entity[]) => {
      const l = parts.find((p) => p.type === "line") as ReturnType<typeof makeLine>;
      return Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
    };
    expect(lineLength(one)).toBeCloseTo(4, 9);
    expect(lineLength(two)).toBeCloseTo(4, 9);
  });

  it("falls back to the definition's DEFAULT when the map says nothing", () => {
    // Which is what makes adding a placeholder to a definition safe: every
    // reference placed before it existed keeps drawing something sensible.
    const { drawing } = harness();
    const def = roomTag(drawing);
    const parts = flattenBlockRef(ref(drawing, def.id), (id) => drawing.block(id));
    expect(textIn(parts).content).toBe("101");
  });

  it("DROPS the tag on the way out, so what is drawn is ordinary text", () => {
    // The rule that makes `asAuthored` unambiguous: a text still carrying a tag is
    // one being authored, never one that came out of a block.
    const { drawing } = harness();
    const def = roomTag(drawing);
    const parts = flattenBlockRef(
      ref(drawing, def.id, pt(0, 0), { ROOM: "204" }),
      (id) => drawing.block(id),
    );
    expect(Object.keys(textIn(parts))).not.toContain("tag");
  });

  it("lists a definition's tags once each, with their defaults", () => {
    const { drawing } = harness();
    const def = roomTag(drawing);
    expect(attributeDefsOf(def)).toEqual([{ tag: "ROOM", value: "101" }]);
  });

  it("asks once for a tag used TWICE in one definition", () => {
    // Two placeholders sharing a tag is how a symbol shows the same number in two
    // places, and asking for it twice would be asking the same question twice.
    const { drawing } = harness();
    const def = {
      id: "TWICE",
      name: "TWICE",
      basePoint: pt(0, 0),
      entities: [
        makeText("a", pt(0, 0), "101", 2.5, "0", { tag: "ROOM" }),
        makeText("b", pt(0, 4), "101", 2.5, "0", { tag: "ROOM" }),
      ],
    };
    drawing.setBlock(def);
    expect(attributeDefsOf(def)).toHaveLength(1);
  });
});

describe("the commands, driven", () => {
  it("ATTDEF authors a placeholder at the picked point", async () => {
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["ROOM", "101", "", "3,4"]);
    await running;

    const [t] = texts(drawing);
    expect(t.tag).toBe("ROOM");
    expect(t.content).toBe("101");
    expect(t.at).toEqual({ x: 3, y: 4 });
  });

  it("uppercases the tag, so ROOM and room are one name", async () => {
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["room", "101", "", "0,0"]);
    await running;
    expect(texts(drawing)[0].tag).toBe("ROOM");
  });

  it("INSERT asks for a value, and the reference keeps it", async () => {
    const { drawing, session } = harness();
    const def = roomTag(drawing);
    void def;
    const running = session.run(insertCommand);
    // name, insertion point, then the ROOM value.
    await drive(session, ["ROOMTAG", "10,10", "204"]);
    await running;

    const [ref] = refs(drawing);
    expect(ref.attributes).toEqual({ ROOM: "204" });
  });

  it("stores NOTHING when the drafter takes the default", async () => {
    // Sparse to the end: a reference that accepts every default carries no map, so
    // a drawing that uses attributes without changing them is the same file as one
    // that has none.
    const { drawing, session } = harness();
    roomTag(drawing);
    const running = session.run(insertCommand);
    await drive(session, ["ROOMTAG", "10,10", ""]);
    await running;
    // ABSENT, not empty: `makeBlockRefFields` writes no map for an empty one, and
    // `toEqual({})` would have passed against `undefined` never being written at
    // all — so the key list is what has to be asserted.
    expect(Object.keys(refs(drawing)[0])).not.toContain("attributes");
  });

  it("ATTEDIT changes ONE reference and leaves its neighbour alone", async () => {
    const { drawing, session, echoes } = harness();
    roomTag(drawing);
    const first = session.run(insertCommand);
    await drive(session, ["ROOMTAG", "0,0", "204"]);
    await first;
    const second = session.run(insertCommand);
    await drive(session, ["ROOMTAG", "20,0", "205"]);
    await second;
    expect(refs(drawing)).toHaveLength(2);

    // BOTH selected, and only the first is edited. Values are per-instance, so
    // editing four at once would ask one question and answer it four times — which
    // is the thing attributes exist not to do. Selecting one reference cannot tell
    // that behaviour from "edit everything selected", and a mutation doing the
    // latter survived until this selected two.
    drawing.setSelection(refs(drawing).map((r) => r.id));
    const editing = session.run(attEditCommand);
    await drive(session, ["301"]);
    await editing;

    const [a, b] = refs(drawing);
    expect(a.attributes).toEqual({ ROOM: "301" });
    expect(b.attributes).toEqual({ ROOM: "205" });
    expect(echoes.some((e) => /per-reference/i.test(e))).toBe(true);
  });

  it("ATTEDIT's Enter keeps what the reference says NOW, not the default", async () => {
    // The current value wins over the definition's default, or re-editing a
    // reference silently reverts it — and an empty Enter is the commonest answer at
    // a prompt showing a value.
    const { drawing, session } = harness();
    roomTag(drawing);
    const inserting = session.run(insertCommand);
    await drive(session, ["ROOMTAG", "0,0", "204"]);
    await inserting;

    drawing.setSelection([refs(drawing)[0].id]);
    const editing = session.run(attEditCommand);
    await drive(session, [""]);
    await editing;
    expect(refs(drawing)[0].attributes).toEqual({ ROOM: "204" });
  });

  it("says so when the block has no attributes at all", async () => {
    const { drawing, session, echoes } = harness();
    const def = {
      id: "PLAIN",
      name: "PLAIN",
      basePoint: pt(0, 0),
      entities: [makeLine("l", pt(0, 0), pt(1, 0), "0")],
    };
    drawing.setBlock(def);
    const placed = ref(drawing, def.id);
    drawing.add(placed);
    drawing.setSelection([placed.id]);
    await session.run(attEditCommand);
    expect(echoes.some((e) => /no attributes/i.test(e))).toBe(true);
  });
});

describe("EXPLODE takes the values with it", () => {
  it("leaves ordinary text saying what the reference said", async () => {
    // The consequence of substituting in `flattenBlockRef`: EXPLODE reads the same
    // walk, so a room tag exploded says 204 rather than reverting to the
    // definition's 101 — and what it leaves behind is text with no tag, because
    // there is no longer a reference for a value to belong to.
    const { drawing, session } = harness();
    roomTag(drawing);
    const inserting = session.run(insertCommand);
    await drive(session, ["ROOMTAG", "0,0", "204"]);
    await inserting;

    drawing.setSelection([refs(drawing)[0].id]);
    await session.run(explodeCommand);

    const [t] = texts(drawing);
    expect(t.content).toBe("204");
    expect(Object.keys(t)).not.toContain("tag");
  });
});
