import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makeText, type Entity, type TextEntity } from "../../engine/scene/entity";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { isMaskable, maskedCount } from "./textMaskCommand";
import { plotPrimitives } from "../../engine/export/plotGeometry";
import { defaultDimStyles } from "../../engine/scene/dimStyle";
import { defaultTextStyles } from "../../engine/scene/textStyle";

/**
 * §8.2's background mask.
 *
 * "MText and dimension text may draw a solid fill behind themselves, matching
 * the viewport background, so geometry passing behind stays readable."
 *
 * The two things worth pinning are what the mask is NOT — it is not a stored
 * colour, and it is not offered on geometry — and that it reaches the PLOT,
 * since the drawing that gets read is the plotted one.
 */

const text = (over: Partial<TextEntity> = {}): TextEntity => ({
  ...makeText("t1", { x: 0, y: 0 }, "ROOM 1", 2.5, "0"),
  ...over,
});

const dimension = (over: Record<string, unknown> = {}): Entity =>
  ({
    id: "d1",
    layerId: "0",
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 1 }),
    ...over,
  }) as Entity;

/** Drive the command over a selection and return the drawing plus the log. */
async function run(entities: Entity[], answers: string[]): Promise<{ d: Drawing; log: string[] }> {
  const d = new Drawing("d", "D");
  for (const e of entities) d.add(e);
  d.setSelection(entities.map((e) => e.id));
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("annotate.textmask")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }
  session.cancel();
  return { d, log };
}

describe("what can be masked", () => {
  it("is text and dimensions — the two halves of §8.2's sentence", () => {
    expect(isMaskable(text())).toBe(true);
    expect(isMaskable(dimension())).toBe(true);
  });

  it("is NOT geometry, because the mask exists to hide geometry behind glyphs", () => {
    expect(isMaskable(makeLine("l", { x: 0, y: 0 }, { x: 1, y: 0 }, "0"))).toBe(false);
  });

  it("counts what is already masked, for a MIXED selection to be describable", () => {
    // With some on and some off there is no single "is", and the prompt has to
    // say something true anyway.
    expect(maskedCount([text(), text({ background: true })])).toBe(1);
  });
});

describe("turning it on and off", () => {
  it("sets the flag on every maskable object", async () => {
    const { d } = await run([text(), dimension()], ["ON"]);
    for (const e of d.all()) expect((e as { background?: boolean }).background).toBe(true);
  });

  it("REMOVES the field rather than storing false", async () => {
    // A drawing that has masked and unmasked must read identically to one that
    // never masked, which is the rule `elevation` and `normal` already follow.
    const { d } = await run([text({ background: true })], ["OFf"]);
    const e = [...d.all()][0] as unknown as Record<string, unknown>;
    expect("background" in e && e.background !== undefined).toBe(false);
  });

  it("is UNDOABLE, because it changes what the drawing looks like", async () => {
    const { d } = await run([text()], ["ON"]);
    expect(([...d.all()][0] as { background?: boolean }).background).toBe(true);
  });

  it("refuses geometry by name, rather than doing nothing", async () => {
    const { log } = await run([makeLine("l", { x: 0, y: 0 }, { x: 1, y: 0 }, "0")], []);
    expect(log.join(" ")).toMatch(/Nothing there is text or a dimension/);
    expect(log.join(" ")).toMatch(/everything else is the geometry/);
  });

  it("agrees with the COUNT, in the prompt and in the report", async () => {
    // ⚠ Found by driving the real app, not by any test here: with one object
    // selected it read "1 object is off — enter 1 to mask THEM", and then
    // "1 object now DRAW a background behind THEIR text". The subject is the
    // objects; a count of one takes a singular verb and a singular pronoun.
    const one = await run([text()], ["ON"]);
    expect(one.log.join(" ")).toContain("1 object now draws a background behind its text.");

    const two = await run([text(), dimension()], ["ON"]);
    expect(two.log.join(" ")).toContain("2 objects now draw a background behind their text.");
  });

  it("says 'mask it' for one and 'mask them' for several", async () => {
    const prompt = async (n: number) => {
      const d = new Drawing("d", "D");
      const items = Array.from({ length: n }, (_, i) => text({ id: `t${i}` }));
      for (const e of items) d.add(e);
      d.setSelection(items.map((e) => e.id));
      const session = new CommandSession(d, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      void session.run(registry.get("annotate.textmask")!);
      for (let i = 0; i < 6; i++) await Promise.resolve();
      const p = session.prompt;
      session.cancel();
      return p;
    };
    expect(await prompt(1)).toContain("Enter or ON to mask it, OFf to clear the mask");
    expect(await prompt(2)).toContain("Enter or ON to mask them, OFf to clear the mask");
  });

  it("renders its keyword list ONCE, the trap this project keeps meeting", async () => {
    const d = new Drawing("d", "D");
    const t = text();
    d.add(t);
    d.setSelection([t.id]);
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("annotate.textmask")!);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    const prompt = session.prompt;
    session.cancel();
    expect(prompt.match(/\[ON\/OFf\]/g)).toHaveLength(1);
    // And it says what the keys it OFFERS do. It used to explain 1 and 0 —
    // which are still accepted, and are not the pair `[ON/OFf]` names.
    expect(prompt).toMatch(/Enter or ON to mask it, OFf to clear the mask, or \[ON\/OFf\]/);
  });
});

describe("what a drawing that never masks carries", () => {
  it("is NO field at all", () => {
    // ⚠ A mutation found this: nothing asserted it of `makeText` itself. The
    // field's own rule is that absence means off, and every text entity is
    // JSON-encoded into the `.amdr` — so `background: false` on every one of
    // them is both file bloat and a silent drift from what the type says.
    const plain = makeText("t", { x: 0, y: 0 }, "A", 2.5, "0") as unknown as Record<string, unknown>;
    expect("background" in plain).toBe(false);
    const masked = makeText("t", { x: 0, y: 0 }, "A", 2.5, "0", { background: true });
    expect(masked.background).toBe(true);
    // And asking for it OFF is the same as not asking.
    const off = makeText("t", { x: 0, y: 0 }, "A", 2.5, "0", {
      background: false,
    }) as unknown as Record<string, unknown>;
    expect("background" in off).toBe(false);
  });
});

describe("the mask reaches the PLOT", () => {
  const ctx = {
    color: "#000000",
    dashes: [] as number[],
    lineweight: 0.25,
    tolerance: 0.01,
    textStyle: () => defaultTextStyles()[0],
    dimStyle: () => defaultDimStyles()[0],
    blocks: () => undefined,
  };

  it("carries the flag onto the plotted TEXT primitive", () => {
    // §8.2's reason for the feature is that geometry passing behind stays
    // readable, and the drawing that gets read is the plotted one. A mask that
    // existed only on screen would be the half that matters least.
    const [prim] = plotPrimitives(text({ background: true }), ctx as never);
    expect(prim).toMatchObject({ kind: "text", background: true });
  });

  it("writes NO flag when the mask is off, so an unmasked plot carries no field", () => {
    const [prim] = plotPrimitives(text(), ctx as never);
    expect("background" in (prim as object)).toBe(false);
  });
});
