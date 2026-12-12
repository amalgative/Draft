import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { blockRenameRefusal, renameRefusal, RenameBlockCommand } from "./renameCommands";
import { historyFor } from "./historyFor";
import type { BlockDefinition } from "../scene/block";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { CATALOG } from "../../i18n/catalog";

/**
 * Renaming a block definition (spec.md §7.4).
 *
 * ⚠ A block is NOT a `RenameKind`: those three keep their name AS their id, and
 * a `BlockDefinition` carries the two separately. The tests below are written
 * around that difference rather than around the shared shape.
 */
const def = (id: string, name: string, over: Partial<BlockDefinition> = {}): BlockDefinition => ({
  id,
  name,
  basePoint: pt(0, 0),
  entities: [makeLine(`${id}-l`, pt(0, 0), pt(1, 0), "0")],
  ...over,
});

function drawingWith(...defs: BlockDefinition[]): Drawing {
  const d = new Drawing("d", "D");
  for (const b of defs) d.setBlock(b);
  return d;
}

describe("renaming a block", () => {
  it("changes the NAME and keeps the id, so references still resolve", () => {
    const d = drawingWith(def("B1", "Door"));
    historyFor(d).execute(new RenameBlockCommand(d, "B1", "Door Left"));
    expect(d.block("B1")?.name).toBe("Door Left");
    // ⚠ The id is what a reference points at. If a rename moved it, every
    // `blockref` in the drawing would resolve to nothing — the failure this
    // whole design avoids by keeping the two fields apart.
    expect(d.block("B1")?.id).toBe("B1");
    expect(d.blockByName("Door Left")?.id).toBe("B1");
  });

  it("undoes", () => {
    const d = drawingWith(def("B1", "Door"));
    historyFor(d).execute(new RenameBlockCommand(d, "B1", "Window"));
    historyFor(d).undo();
    expect(d.block("B1")?.name).toBe("Door");
  });

  it("refuses an empty name", () => {
    const d = drawingWith(def("B1", "Door"));
    expect(blockRenameRefusal(d, "B1", "   ")).toBe(CATALOG["rename.refuse.empty"]);
  });

  it("refuses a name another definition already has, naming its SPELLING", () => {
    const d = drawingWith(def("B1", "Door"), def("B2", "Window"));
    const why = blockRenameRefusal(d, "B1", "window");
    expect(why).toContain("Window");
  });

  it("⚠ ALLOWS a case change of its own name — it has not collided with itself", () => {
    // The fault `renameRefusal` records finding for layers, checked here because
    // this function matches by ID rather than by name and so cannot have it.
    const d = drawingWith(def("B1", "Door"));
    expect(blockRenameRefusal(d, "B1", "DOOR")).toBeNull();
    historyFor(d).execute(new RenameBlockCommand(d, "B1", "DOOR"));
    expect(d.block("B1")?.name).toBe("DOOR");
  });

  it("⚠⚠ refuses to rename an XREF, because the next reload would undo it", () => {
    const d = drawingWith(
      def("X1", "SITE", {
        source: { path: "/w/site.amdr", mode: "attach", status: "loaded", via: [] },
      }),
    );
    const why = blockRenameRefusal(d, "X1", "Anything");
    expect(why, "an xref accepted a rename its own reload would revert").not.toBeNull();
    expect(why).toContain("SITE");
  });
});

describe("⚠⚠ the KIND in the clash message is a KEY, not an English noun", () => {
  /**
   * This table held `"layer"`, `"text style"` and `"dimension style"` as English
   * literals until 2026-08-31, substituted straight into a translated sentence —
   * so French read *"Un layer nommé X existe déjà."* No i18n guard could see it:
   * the literals lived in a `.ts` file, and two-word nouns are not sentences to
   * the census.
   */
  it("the French refusal contains no English noun", () => {
    const d = drawingWith(def("B1", "Porte"), def("B2", "Fenetre"));
    setLanguageSource(() => "fr-FR");
    try {
      const why = blockRenameRefusal(d, "B1", "fenetre") ?? "";
      expect(why, "the sentence did not translate at all").toContain("existe");
      // The word the defect put there. `bloc` is the French; `block` is not.
      expect(why.toLowerCase(), "an English noun reached a French sentence").not.toMatch(
        /\bblock\b/,
      );
      expect(why).toContain("bloc");
    } finally {
      resetLanguageSource();
    }
  });

  /**
   * ⚠⚠ **ADDED BECAUSE A MUTANT SURVIVED.** The test above covers the BLOCK
   * noun, which goes through `t("rename.kind.block")` directly. The other three
   * go through the `KIND_NAME` table, and reverting THAT to English literals
   * killed nothing — the fix covered four kinds and the guard covered one.
   *
   * ⚠ The "every key is referenced in source" guard cannot stand in for this:
   * `KIND_NAME` still holds the key strings even when nothing resolves them, so
   * the keys look used while the English is what reaches the drafter.
   */
  it.each([
    ["layer", "calque"],
    ["textstyle", "style de texte"],
    ["dimstyle", "style de cote"],
  ] as const)("the French %s refusal uses the French noun", (kind, french) => {
    const d = new Drawing("d", "D");
    // ⚠ TWO rows of the kind, so renaming the first onto the second is a REAL
    // clash. Written per kind rather than conditionally, because a fixture that
    // produces no refusal makes the assertions below vacuous — and a check that
    // passes by having nothing to look at is this repo's most-repeated fault.
    if (kind === "layer") {
      d.addLayer({ ...d.layers()[0], id: "Mur", name: "Mur" });
      d.addLayer({ ...d.layers()[0], id: "Toit", name: "Toit" });
    } else if (kind === "textstyle") {
      const base = d.textStyles()[0];
      d.setTextStyles([base, { ...base, id: "Titre", name: "Titre" }, { ...base, id: "Note", name: "Note" }]);
    } else {
      const base = d.dimStyles()[0];
      d.setDimStyles([base, { ...base, id: "Plan", name: "Plan" }, { ...base, id: "Coupe", name: "Coupe" }]);
    }
    const [from, to] =
      kind === "layer" ? ["Mur", "Toit"] : kind === "textstyle" ? ["Titre", "Note"] : ["Plan", "Coupe"];

    setLanguageSource(() => "fr-FR");
    try {
      const why = renameRefusal(d, kind, from, to);
      expect(why, "the fixture produced no clash, so this test asserts nothing").not.toBeNull();
      expect(why!, "an English noun reached a French sentence").not.toMatch(
        /\b(layer|text style|dimension style)\b/,
      );
      expect(why!).toContain(french);
    } finally {
      resetLanguageSource();
    }
  });
});
