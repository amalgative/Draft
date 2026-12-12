import { afterEach, describe, expect, it } from "vitest";
import { keywordFor, propertiesCommand } from "./propertiesCommand";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { fieldNamed } from "../../engine/scene/properties";
import {
  makeArc,
  makeCircle,
  makeText,
  type ArcEntity,
  type CircleEntity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * ⚠⚠ **THE PROPERTIES KEYWORD STAYS CANONICAL ENGLISH — the ruling of
 * 2026-08-22. This file is the line the whole ruling rests on.**
 *
 * A French drafter reads *Angle de départ* in the palette and types
 * `Startangle` at the PROPERTIES prompt, exactly as command names and prompt
 * keywords already work. Macros keep working; nothing typed changes with the
 * language.
 *
 * The slice that made that possible put `labelKey` beside `label` on every row.
 * **`label` is now doing two jobs that look identical from the call site**, and
 * three readers must never be switched to the key:
 *
 * | reader | what breaks if it resolves `labelKey` |
 * |---|---|
 * | `keywordFor` | every macro that types a property name stops working the day the language changes |
 * | the undo label | the version log records different words for one commit in two languages (ruling of 2026-08-21) |
 * | `fieldNamed` | a lookup called with a literal starts throwing under a non-English language |
 *
 * ⚠ **It is one careless edit from being crossed, and the edit COMPILES.**
 * `t(f.labelKey)` and `f.label` are both `string`, so tsc has nothing to say —
 * which is exactly the shape `noShadowedT` was written for and the reason this
 * had to be a runtime check rather than a source sweep. A source check for
 * `f.label` could be satisfied by a comment.
 *
 * ## ⚠ What this cannot see
 *
 * - **The fields an ARC and a CIRCLE have.** A row added to another entity type
 *   with a hand-built keyword would pass here. `propertiesKeys.test.ts` walks
 *   every entity type; this one drives the command end to end.
 * - **Whether the drafter can SEE the French label.** That is the other half,
 *   and it is asserted below rather than assumed — a keyword that stayed English
 *   because nothing translated at all would satisfy the identity cases and mean
 *   the slice had not happened.
 */
afterEach(resetLanguageSource);

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (line) => echoes.push(line),
  });
  return { drawing, session, echoes };
}

const arcIn = (d: Drawing): ArcEntity => {
  const a = makeArc(
    d.nextId(),
    { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
    d.activeLayer,
  );
  d.add(a);
  return a;
};

describe("⚠⚠ the typed keyword is canonical in every language — by ruling, do not migrate", () => {
  const bareArc = () =>
    makeArc("a", { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, "0");
  const startAngle = () => fieldNamed(bareArc(), "Start angle", "number");

  it("covers something — the row really does carry a key, and it really translates", () => {
    // ⚠ The anti-vacuity half. If nothing translated, every case below would
    // pass while the slice had not happened.
    const f = startAngle();
    expect(f.labelKey).toBe("prop.startAngle");
    setLanguageSource(() => "fr-FR");
    expect(t(f.labelKey)).toBe("Angle de départ");
    expect(t(f.labelKey)).not.toBe(f.label);
  });

  it("⚠⚠ `keywordFor` answers the SAME in French as in English", () => {
    const f = startAngle();
    setLanguageSource(() => "en-US");
    const en = keywordFor(f);
    setLanguageSource(() => "fr-FR");
    expect(keywordFor(f)).toBe(en);
    expect(keywordFor(f)).toBe("Startangle");
  });

  it("⚠⚠ and a drafter in FRENCH still types the English keyword", async () => {
    // The ruling stated as behaviour rather than as a property of one function:
    // the whole command, driven, in French.
    setLanguageSource(() => "fr-FR");
    const { drawing, session } = harness();
    const a = arcIn(drawing);
    drawing.setSelection([a.id]);
    await run(session, propertiesCommand, ["StartAngle", "45"]);
    expect((drawing.get(a.id) as ArcEntity).startAngle).toBeCloseTo(Math.PI / 4, 9);
  });

  it("⚠ the French label is NOT accepted as the keyword, which is the other half", async () => {
    // If translating the keyword had been done "permissively" — accepting both
    // spellings — this would pass while the identity surface had in fact moved.
    setLanguageSource(() => "fr-FR");
    const { drawing, session } = harness();
    const a = arcIn(drawing);
    drawing.setSelection([a.id]);
    await run(session, propertiesCommand, ["Anglededépart", "45"]);
    expect((drawing.get(a.id) as ArcEntity).startAngle).toBeCloseTo(0, 9);
  });

  it("⚠⚠ the UNDO label is canonical, so the version log reads the same for everyone", async () => {
    const labelIn = async (tag: "en-US" | "fr-FR") => {
      setLanguageSource(() => tag);
      const { drawing, session } = harness();
      const c = makeCircle(drawing.nextId(), pt(0, 0), 10, drawing.activeLayer);
      drawing.add(c);
      drawing.setSelection([c.id]);
      await run(session, propertiesCommand, ["Radius", "25"]);
      expect((drawing.get(c.id) as CircleEntity).radius).toBe(25);
      const entries = historyFor(drawing).entries();
      return entries[entries.length - 1].label;
    };
    // ⚠ NOT a string this test supplied — the label the COMMAND builds, which is
    // the one a migration would touch. `historyLabelsStayCanonical.test.ts` was
    // green for a day asserting a label it had passed in itself.
    expect(await labelIn("en-US")).toBe("Change radius");
    expect(await labelIn("fr-FR")).toBe("Change radius");
  });

  it("⚠ `fieldNamed` looks up by the canonical label in every language", () => {
    setLanguageSource(() => "fr-FR");
    const a = makeArc("a", { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, "0");
    expect(fieldNamed(a, "Start angle", "number").labelKey).toBe("prop.startAngle");
    // And the translation is NOT a second accepted spelling — a lookup that
    // silently accepted both would hide the day somebody swapped the argument.
    expect(() => fieldNamed(a, "Angle de départ", "number")).toThrow();
  });

  /**
   * ⚠⚠ **The OPTION labels are the second identity surface, and the handoff was
   * right to say "check whether option labels are typed too".** They are:
   * `askFor` passes them as `keywords`, validates against them, and opens on one
   * as the `<default>` — which §8.1 requires to be retypeable verbatim.
   */
  it("⚠⚠ a CHOICE option is typed canonically too, in French", async () => {
    // §7.4's attribute mode is the reachable choice row: its options are
    // authored words — Ask once / Constant / Verify / Preset — so all four are
    // keyed AND all four are what a drafter types.
    setLanguageSource(() => "fr-FR");
    const { drawing, session } = harness();
    const tagged = {
      ...makeText(drawing.nextId(), pt(0, 0), "ROOM", 2.5, drawing.activeLayer),
      tag: "ROOM",
    };
    drawing.add(tagged);
    const mode = fieldNamed(tagged, "Attribute mode", "choice");
    // The anti-vacuity half again: the option really is translated.
    expect(mode.options.find((o) => o.value === "constant")!.labelKey).toBe("prop.opt.constant");
    expect(t("prop.opt.constant")).toBe("Constant");
    expect(t("prop.opt.askOnce")).toBe("Demander une fois");

    drawing.setSelection([tagged.id]);
    // ⚠ The ENGLISH option, typed in a French app — and it takes.
    await run(session, propertiesCommand, ["AttributeMode", "Verify"]);
    expect((drawing.get(tagged.id) as { attMode?: string }).attMode).toBe("verify");
  });

  it("⚠ and the FRENCH option is refused, so the default stays retypeable (§8.1)", async () => {
    setLanguageSource(() => "fr-FR");
    const { drawing, session } = harness();
    const tagged = {
      ...makeText(drawing.nextId(), pt(0, 0), "ROOM", 2.5, drawing.activeLayer),
      tag: "ROOM",
    };
    drawing.add(tagged);
    drawing.setSelection([tagged.id]);
    await run(session, propertiesCommand, ["AttributeMode", "Vérifier"]);
    expect((drawing.get(tagged.id) as { attMode?: string }).attMode).toBeUndefined();
  });
});
