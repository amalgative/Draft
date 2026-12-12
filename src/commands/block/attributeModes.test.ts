import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { attDefCommand, attEditCommand, modeSummaryMessage } from "./attributeCommands";
import { CATALOG } from "../../i18n/catalog";
import { explodeCommand, insertCommand } from "./blockCommands";
import { attributeDefsOf, makeBlockRefFields } from "../../engine/scene/block";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import { editableFields } from "../../engine/scene/properties";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
  type TextEntity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";

/**
 * §7.4's attribute MODES — constant, invisible, preset and verify.
 *
 * §7.4 calls them "each a flag on the definition, none of which changes what an
 * attribute IS", and the shape they landed in is TWO AXES rather than four flags:
 * Constant/Verify/Preset are three answers to "what does INSERT do", and
 * Invisible answers "is it drawn". Every test below is about one of those two
 * questions, and the pairs are what make them not vacuous — a mode is only real
 * if the SAME fixture without it behaves differently.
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

/** Answer prompts one at a time, recording what each one ASKED. */
async function drive(
  session: CommandSession,
  lines: readonly string[],
): Promise<string[]> {
  const asked: string[] = [];
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) asked.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  return asked;
}

type Modes = { attMode?: "constant" | "preset" | "verify"; attInvisible?: boolean };

/**
 * A definition with TWO tagged placeholders and one ordinary label.
 *
 * ⚠ Two tags, because every claim here is "this one is treated differently from
 * that one" — with a single tag, "skipped Constant" and "asked nothing at all"
 * are the same run. PLAIN is always ordinary, so it is the control.
 */
function doorTag(drawing: Drawing, modes: Modes) {
  const def = {
    id: "DOOR",
    name: "DOOR",
    basePoint: pt(0, 0),
    entities: [
      makeLine("l", pt(0, 0), pt(4, 0), "0"),
      // ⚠ WIDTH sits well to the RIGHT of everything else, so it alone decides
      // the reference's maxX. Placed among the others it would be interior, and
      // the bounds test below could not tell a hidden attribute from a drawn one.
      makeText("t", pt(20, 1), "36in", 2.5, "0", { tag: "WIDTH", ...modes }),
      makeText("u", pt(1, 3), "D-01", 2.5, "0", { tag: "PLAIN" }),
      makeText("label", pt(1, -2), "DOOR", 2.5, "0"),
    ],
  };
  drawing.setBlock(def);
  return def;
}

const place = (drawing: Drawing, attributes?: Record<string, string>): BlockRefEntity => {
  const ref: BlockRefEntity = {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("DOOR", pt(0, 0), attributes ? { attributes } : {}),
  };
  drawing.add(ref);
  return ref;
};

/** What a reference actually DRAWS, as text content. */
const drawn = (drawing: Drawing, ref: BlockRefEntity): string[] =>
  flattenBlockRef(ref, (id) => drawing.block(id))
    .filter((e): e is TextEntity => e.type === "text")
    .map((e) => e.content);

describe("what a definition declares", () => {
  it("carries the modes out with the tag, and only for tagged texts", () => {
    const drawing = new Drawing("d", "D");
    const def = doorTag(drawing, { attMode: "constant", attInvisible: true });
    const asked = attributeDefsOf(def);

    expect(asked.find((a) => a.tag === "WIDTH")).toEqual({
      tag: "WIDTH",
      value: "36in",
      mode: "constant",
      invisible: true,
    });
    // The control: an ordinary tag comes out with NO mode fields at all, not
    // with them set to a falsy value — absent is the shape the entity stores.
    const plain = asked.find((a) => a.tag === "PLAIN")!;
    expect(Object.keys(plain).sort()).toEqual(["tag", "value"]);
  });

  it("refuses to write a mode onto a text with no tag", () => {
    // A mode on ordinary text is a flag nothing reads — every consumer asks
    // about the tag first — and one stored anyway would be inherited the day
    // that text was given a tag.
    const t = makeText("x", pt(0, 0), "hello", 2.5, "0", {
      attMode: "constant",
      attInvisible: true,
    });
    expect(Object.keys(t)).not.toContain("attMode");
    expect(Object.keys(t)).not.toContain("attInvisible");
  });
});

describe("INVISIBLE is about what is DRAWN", () => {
  it("draws nothing for the tag, while the other attribute still draws", () => {
    const drawing = new Drawing("d", "D");
    doorTag(drawing, { attInvisible: true });
    const ref = place(drawing, { WIDTH: "42in", PLAIN: "D-09" });

    const shown = drawn(drawing, ref);
    expect(shown).not.toContain("42in");
    // The pair that makes it a MODE and not a broken walk: everything else in
    // the same reference is still there.
    expect(shown).toContain("D-09");
    expect(shown).toContain("DOOR");
  });

  it("is still STORED and still editable — invisible is not deleted", () => {
    const drawing = new Drawing("d", "D");
    doorTag(drawing, { attInvisible: true });
    const ref = place(drawing, { WIDTH: "42in" });
    expect(ref.attributes?.WIDTH).toBe("42in");
    // And the definition still declares it, so ATTEDIT can reach it.
    expect(attributeDefsOf(drawing.block("DOOR")!).map((a) => a.tag)).toContain("WIDTH");
  });

  it("shrinks the reference's BOUNDS, because the walk is what bounds reads", () => {
    // The claim that makes "applied in the one walk" worth stating: hiding it in
    // the renderer alone would leave a pickbox over text nobody can see. The
    // invisible placeholder is the RIGHTMOST thing in the block, so its absence
    // moves the right edge and nothing else.
    const visible = new Drawing("d", "D");
    doorTag(visible, {});
    place(visible);

    const hidden = new Drawing("e", "E");
    doorTag(hidden, { attInvisible: true });
    place(hidden);

    // Through `extents`, which is the public route the drawing's own consumers
    // take, rather than through the reference's bounds cache.
    const a = visible.extents()!;
    const b = hidden.extents()!;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(b.maxX).toBeLessThan(a.maxX);
  });

  it("does not travel through EXPLODE — what draws nothing is not geometry", async () => {
    const { drawing, session } = harness();
    doorTag(drawing, { attInvisible: true });
    const ref = place(drawing, { WIDTH: "42in", PLAIN: "D-09" });
    drawing.setSelection([ref.id]);

    await session.run(explodeCommand);
    await settle();

    const contents = [...drawing.modelSpace().all()]
      .filter((e): e is TextEntity => e.type === "text")
      .map((e) => e.content);
    expect(contents).not.toContain("42in");
    expect(contents).toContain("D-09");
  });
});

describe("CONSTANT is the same in every reference", () => {
  it("draws the DEFINITION's value even when a reference says otherwise", () => {
    // ⚠ Asserted against a reference that DOES carry a value, because a value
    // can arrive from a hand-edited file or from a tag that became constant
    // after the fact. "Constant" has to mean constant in the drawing, not merely
    // in the prompt — a test that only placed references through INSERT could
    // not tell those two apart.
    const drawing = new Drawing("d", "D");
    doorTag(drawing, { attMode: "constant" });
    const ref = place(drawing, { WIDTH: "42in", PLAIN: "D-09" });

    const shown = drawn(drawing, ref);
    expect(shown).toContain("36in");
    expect(shown).not.toContain("42in");
    // The control tag in the SAME reference honours its value, so the refusal is
    // about the mode rather than about the value map being ignored.
    expect(shown).toContain("D-09");
  });

  it("is not asked for by INSERT, while the ordinary tag is", async () => {
    const { drawing, session } = harness();
    doorTag(drawing, { attMode: "constant" });

    const running = session.run(insertCommand);
    const asked = await drive(session, ["DOOR", "0,0", "D-09"]);
    await running;

    expect(asked.some((p) => p.includes("WIDTH"))).toBe(false);
    expect(asked.some((p) => p.includes("PLAIN"))).toBe(true);
    expect(drawing.modelSpace().all().next().value).toBeDefined();
  });

  it("is not COUNTED by INSERT either — an insertion does not set it", async () => {
    // ⚠ A second defect the same drive found: the closing line counted every
    // declared tag, which was right until a tag could be fixed. A definition
    // with one constant and one ordinary tag reported "2 attribute(s) set" over
    // a single question.
    const { drawing, session, echoes } = harness();
    doorTag(drawing, { attMode: "constant" });

    const running = session.run(insertCommand);
    await drive(session, ["DOOR", "0,0", "D-09"]);
    await running;

    // ⚠ Read from the CATALOGUE. The point of this assertion is the COUNT — one
    // question asked, one attribute reported — and it used to be pinned to the
    // English literal, which a migration would have quietly detached it from.
    expect(echoes.join("\n")).toContain(
      CATALOG["block.echo.insertedSet.one"].replace("{count}", "1").split(", ")[1],
    );
  });

  it("is refused by ATTEDIT, by name, and the rest is still editable", async () => {
    const { drawing, session, echoes } = harness();
    doorTag(drawing, { attMode: "constant" });
    const ref = place(drawing);
    drawing.setSelection([ref.id]);

    const running = session.run(attEditCommand);
    const asked = await drive(session, ["D-77"]);
    await running;

    expect(asked.some((p) => p.includes("WIDTH"))).toBe(false);
    expect(echoes.join("\n")).toContain("WIDTH");
    expect(echoes.join("\n")).toContain("constant");
    const after = drawing.get(ref.id) as BlockRefEntity;
    expect(after.attributes).toEqual({ PLAIN: "D-77" });
  });
});

describe("PRESET and VERIFY differ only in what INSERT asks", () => {
  it("PRESET is skipped by INSERT and asked by ATTEDIT", async () => {
    // The whole of what separates it from Constant: a preset that could never be
    // edited afterwards would be Constant spelled differently.
    const { drawing, session } = harness();
    doorTag(drawing, { attMode: "preset" });

    const inserting = session.run(insertCommand);
    const atInsert = await drive(session, ["DOOR", "0,0", "D-09"]);
    await inserting;
    expect(atInsert.some((p) => p.includes("WIDTH"))).toBe(false);

    const ref = [...drawing.modelSpace().all()].find(
      (e): e is BlockRefEntity => e.type === "blockref",
    )!;
    drawing.setSelection([ref.id]);
    const editing = session.run(attEditCommand);
    const atEdit = await drive(session, ["42in", "D-09"]);
    await editing;
    expect(atEdit.some((p) => p.includes("WIDTH"))).toBe(true);
    expect((drawing.get(ref.id) as BlockRefEntity).attributes?.WIDTH).toBe("42in");
  });

  it("VERIFY asks TWICE at INSERT, and the second answer wins", async () => {
    const { drawing, session } = harness();
    doorTag(drawing, { attMode: "verify" });

    const running = session.run(insertCommand);
    // ⚠ The two answers DIFFER. Answering the verify prompt with the same string
    // would pass against a build that ignored it entirely.
    const asked = await drive(session, ["DOOR", "0,0", "40in", "42in", "D-09"]);
    await running;

    expect(asked.filter((p) => p.includes("WIDTH"))).toHaveLength(2);
    const ref = [...drawing.modelSpace().all()].find(
      (e): e is BlockRefEntity => e.type === "blockref",
    )!;
    expect(ref.attributes?.WIDTH).toBe("42in");
  });

  it("VERIFY asks ONCE at ATTEDIT — the drafter is already looking at the value", async () => {
    const { drawing, session } = harness();
    doorTag(drawing, { attMode: "verify" });
    const ref = place(drawing);
    drawing.setSelection([ref.id]);

    const running = session.run(attEditCommand);
    const asked = await drive(session, ["42in", "D-09"]);
    await running;

    expect(asked.filter((p) => p.includes("WIDTH"))).toHaveLength(1);
    expect((drawing.get(ref.id) as BlockRefEntity).attributes?.WIDTH).toBe("42in");
  });
});

describe("ATTDEF authors them", () => {
  it("toggles Invisible and Constant together, and writes both", async () => {
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["WIDTH", "36in", "Invisible", "Constant", "", "3,4"]);
    await running;

    const t = [...drawing.modelSpace().all()].find(
      (e): e is TextEntity => e.type === "text",
    )!;
    expect(t.attInvisible).toBe(true);
    expect(t.attMode).toBe("constant");
  });

  it("makes Constant/Verify/Preset EXCLUSIVE — the last one chosen wins", async () => {
    // Three answers to one question. Two toggles would let a drafter ask for an
    // attribute that is both never asked for and asked for twice.
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["WIDTH", "36in", "Constant", "Verify", "", "0,0"]);
    await running;

    const t = [...drawing.modelSpace().all()].find(
      (e): e is TextEntity => e.type === "text",
    )!;
    expect(t.attMode).toBe("verify");
  });

  it("toggles a chosen mode back OFF, and writes no field", async () => {
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["WIDTH", "36in", "Preset", "Preset", "", "0,0"]);
    await running;

    const t = [...drawing.modelSpace().all()].find(
      (e): e is TextEntity => e.type === "text",
    )!;
    expect(Object.keys(t)).not.toContain("attMode");
  });

  it("toggles INVISIBLE back off too — both axes, not just the exclusive one", async () => {
    // ⚠ Asserted separately because the two are different code paths, and only
    // the exclusive one had a test: a mutation making Invisible a one-way switch
    // survived until this existed. Both toggles are toggles.
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["WIDTH", "36in", "Invisible", "Invisible", "", "0,0"]);
    await running;

    const t = [...drawing.modelSpace().all()].find(
      (e): e is TextEntity => e.type === "text",
    )!;
    expect(Object.keys(t)).not.toContain("attInvisible");
  });

  it("takes NO modes on a plain Enter, which is the ordinary case", async () => {
    const { drawing, session } = harness();
    const running = session.run(attDefCommand);
    await drive(session, ["WIDTH", "36in", "", "0,0"]);
    await running;

    const t = [...drawing.modelSpace().all()].find(
      (e): e is TextEntity => e.type === "text",
    )!;
    expect(Object.keys(t)).not.toContain("attMode");
    expect(Object.keys(t)).not.toContain("attInvisible");
  });

  it("PROMISES WHAT WILL ACTUALLY HAPPEN, per mode", async () => {
    // ⚠ This is a gate over a defect that only LOOKING found: the closing line
    // said "INSERT then asks for its value" whatever the modes were, one line
    // above an echo reading `Constant=Y`. A message that contradicts the setting
    // a drafter just chose is worse than no message.
    const cases: [string[], RegExp][] = [
      [["Constant"], /INSERT will NOT ask/],
      [["Preset"], /ATTEDIT can change it/],
      [["Verify"], /twice/],
      [[], /INSERT then asks for its value/],
    ];
    for (const [modes, expected] of cases) {
      const { session, echoes } = harness();
      const running = session.run(attDefCommand);
      await drive(session, ["WIDTH", "36in", ...modes, "", "0,0"]);
      await running;
      expect(echoes.join("\n"), modes.join("+") || "no modes").toMatch(expected);
    }
  });

  it("says an INVISIBLE tag will not be drawn, whatever else it is", async () => {
    // Its own line of evidence, because Invisible is the one mode with no prompt
    // to reveal it: a drafter who hides a tag and cannot find it in the block has
    // nothing on screen connecting the two.
    for (const modes of [["Invisible"], ["Invisible", "Constant"]]) {
      const { session, echoes } = harness();
      const running = session.run(attDefCommand);
      await drive(session, ["WIDTH", "36in", ...modes, "", "0,0"]);
      await running;
      expect(echoes.join("\n"), modes.join("+")).toMatch(/will not be drawn/);
    }
  });

  /**
   * ⚠ The FLAGS are read from the catalogue, not retyped. This asserted the
   * whole English literal, so migrating the four mode labels would have left it
   * failing on text the command still renders correctly — or, had the wording
   * merely shifted, passing on text it no longer says. What is actually being
   * pinned is the SHAPE the conventional `-ATTDEF` opens with: `Label=Y` pairs, in
   * order, Invisible first. ⚠ `Y`/`N` stay canonical and are written here.
   */
  it("reports the state in the conventional words", () => {
    const flags = (inv: string, c: string, v: string, pre: string) =>
      [
        `${CATALOG["att.mode.invisible"]}=${inv}`,
        `${CATALOG["att.mode.constant"]}=${c}`,
        `${CATALOG["att.mode.verify"]}=${v}`,
        `${CATALOG["att.mode.preset"]}=${pre}`,
      ].join(" ");
    const said = (modes: string) => CATALOG["att.mode.summary"].replace("{modes}", modes);
    expect(modeSummaryMessage({})).toBe(said(flags("N", "N", "N", "N")));
    expect(modeSummaryMessage({ attMode: "verify", attInvisible: true })).toBe(
      said(flags("Y", "N", "Y", "N")),
    );
  });
});

describe("the Properties palette, which is the only way to CHANGE a mode", () => {
  it("offers both rows on a placeholder and neither on ordinary text", () => {
    const tagged = makeText("t", pt(0, 0), "36in", 2.5, "0", { tag: "WIDTH" });
    const plain = makeText("p", pt(0, 0), "hello", 2.5, "0");

    const labels = (e: TextEntity) => editableFields(e).map((f) => f.label);
    expect(labels(tagged)).toContain("Attribute mode");
    expect(labels(tagged)).toContain("Attribute invisible");
    expect(labels(plain)).not.toContain("Attribute mode");
    expect(labels(plain)).not.toContain("Attribute invisible");
  });

  it("stores a chosen mode and CLEARS the field when set back to Ask once", () => {
    const t = makeText("t", pt(0, 0), "36in", 2.5, "0", { tag: "WIDTH" });
    const field = editableFields(t).find((f) => f.label === "Attribute mode")!;
    expect(field.kind).toBe("choice");
    if (field.kind !== "choice") throw new Error("wrong kind");

    const constant = field.set(t, "constant") as TextEntity;
    expect(constant.attMode).toBe("constant");
    // Back to the ordinary case, and the field is ABSENT rather than empty — the
    // rule every sparse field here follows.
    const back = field.set(constant, "") as TextEntity;
    expect(back.attMode).toBeUndefined();
    // A value outside the list is refused, so the panel's box reverts.
    expect(field.set(t, "sideways")).toBeNull();
  });
});
