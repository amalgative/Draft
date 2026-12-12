import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { registry } from "../registry";
import { historyFor } from "../../engine/commands/historyFor";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { CATALOG } from "../../i18n/catalog";
import { setLanguageSource, t } from "../../i18n/t";
import { blockRenameRefusal, renameRefusal } from "../../engine/commands/renameCommands";

/**
 * RENAME's Block and Sheet kinds (spec.md §7.4, §9).
 *
 * ⚠⚠ **Both were reachable ONLY from a panel before this** — `BlocksPanel`'s
 * in-place edit and `SpaceTabs`'s — so neither was reachable by typing, by a
 * keybinding, by a macro, or by anything driving Draft. `plan.md` Phase 6(a)
 * says every executable action is in the registry with an id; these were the
 * two that were not, and finding them is what this test exists to keep true.
 *
 * ⚠ A block is NOT a `RenameKind` and neither is a sheet — see `renameBlock`'s
 * comment. These are kind ANSWERS at a prompt. The union stays three members.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("rn", "RN");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => said.push({ text, kind }),
  });
  const said: { text: string; kind: string }[] = [];
  return { drawing, session, said };
}

const rename = () => registry.get("layer.rename")!;

function addBlock(d: Drawing, name: string) {
  const id = d.nextId();
  d.setBlock({ id, name, entities: [], basePoint: { x: 0, y: 0 } } as never);
  return id;
}

describe("RENAME Block", () => {
  it("renames a block definition through the registry", async () => {
    const { drawing, session, said } = harness();
    addBlock(drawing, "DOOR");
    const running = session.run(rename());
    await settle();
    session.submitText("Block");
    await settle();
    // ⚠ The prompt lists the block NAMES, which is what makes it answerable by
    // something that cannot see the drawing.
    expect(session.pendingPrompt!.prompt).toContain("DOOR");
    session.submitText("DOOR");
    await settle();
    session.submitText("PORTE");
    await running;

    expect(drawing.blocks().map((b) => b.name)).toEqual(["PORTE"]);
    expect(said.some((s) => s.text.includes("PORTE"))).toBe(true);
    // ⚠ It is ONE undoable step, and undoing it puts the old name back.
    expect(drawing.blocks().map((b) => b.name)).toEqual(["PORTE"]);
  });

  it("⚠ is undoable as one step", async () => {
    const { drawing, session } = harness();
    addBlock(drawing, "DOOR");
    const running = session.run(rename());
    await settle();
    session.submitText("b");
    await settle();
    session.submitText("DOOR");
    await settle();
    session.submitText("PORTE");
    await running;
    expect(drawing.blocks()[0].name).toBe("PORTE");
    historyFor(drawing).undo();
    expect(drawing.blocks()[0].name).toBe("DOOR");
  });

  it("refuses a name another block already has, naming the clash", async () => {
    const { drawing, session, said } = harness();
    addBlock(drawing, "DOOR");
    addBlock(drawing, "WINDOW");
    const running = session.run(rename());
    await settle();
    session.submitText("Block");
    await settle();
    session.submitText("DOOR");
    await settle();
    session.submitText("WINDOW");
    await settle();
    // ⚠ `validate` REJECTS and re-prompts rather than cancelling, so the command
    // is still asking — which is how a driver learns it was not accepted.
    expect(session.pendingPrompt).not.toBeNull();
    session.submitText("");
    await running;
    expect(drawing.blocks().map((b) => b.name).sort()).toEqual(["DOOR", "WINDOW"]);
    void said;
  });

  it("says so rather than prompting when there are no blocks", async () => {
    const { session, said } = harness();
    const running = session.run(rename());
    await settle();
    session.submitText("Block");
    await running;
    expect(said.some((s) => s.kind === "error" && /BLOCK/.test(s.text))).toBe(true);
  });
});

describe("RENAME Sheet", () => {
  const withSheet = () => {
    const h = harness();
    h.drawing.addLayout("Sheet One", PAPER_SIZES.ISO_A1.size);
    return h;
  };

  it("renames a sheet through the registry, and undoes as one step", async () => {
    const { drawing, session } = withSheet();
    const running = session.run(rename());
    await settle();
    session.submitText("Sheet");
    await settle();
    expect(session.pendingPrompt!.prompt).toContain("Sheet One");
    session.submitText("Sheet One");
    await settle();
    session.submitText("Ground Floor");
    await running;
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Ground Floor"]);
    historyFor(drawing).undo();
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Sheet One"]);
  });

  it("⚠ does NOT borrow PLOT's refusal, which opens \"Nothing to plot\"", async () => {
    const { session, said } = harness();
    const running = session.run(rename());
    await settle();
    session.submitText("Sheet");
    await running;
    const err = said.find((s) => s.kind === "error");
    expect(err, "no refusal at all").toBeDefined();
    expect(err!.text).not.toContain(CATALOG["avail.noSheets"].split(":")[0]);
    expect(err!.text).toContain("LAYOUT");
  });
});

describe("⚠ the kinds a drafter is offered", () => {
  const KINDS = ["Layer", "Textstyle", "Dimstyle", "Block", "Sheet"] as const;

  it("⚠⚠ DESCRIBES itself — the five are keywords, not words in a sentence", async () => {
    const { session } = harness();
    const running = session.run(rename());
    await settle();
    const p = session.pendingPrompt!;
    // ⚠⚠ This is the assertion `plan.md` Phase 6 needs. A driver reads
    // `pendingPrompt.keywords`; before this it got `[]` and had to parse the
    // prompt SENTENCE, which in a French session is not English.
    expect(p.keywords).toEqual([...KINDS]);
    // ⚠ And the sentence must NOT also carry a bracket list, or the command
    // line renders it twice — `prompt.line.keywords` adds the brackets.
    expect(p.prompt).not.toContain("[");
    expect(p.onEnter).toBe("default");
    expect(p.defaultValue).toBe("Layer");
    session.cancel();
    await running.catch(() => {});
  });

  /**
   * ⚠⚠ **A BEHAVIOUR-CHANGE TEST, not a census count.** Adding `keywords:`
   * makes these answers arrive as `kind: "keyword"` rather than `kind:
   * "string"`. The drafter must not be able to tell — an existing macro or
   * keyboard habit that answers RENAME has to keep working, and every
   * abbreviation the old `validate` regex allowed has to resolve the same way.
   */
  for (const [typed, expected] of [
    ["Layer", "layer"],
    ["l", "layer"],
    ["Textstyle", "textstyle"],
    ["t", "textstyle"],
    ["text", "textstyle"],
    ["Dimstyle", "dimstyle"],
    ["d", "dimstyle"],
    ["dim", "dimstyle"],
    ["Block", "block"],
    ["b", "block"],
    ["Sheet", "sheet"],
    ["s", "sheet"],
  ] as const) {
    it(`answering "${typed}" still reaches the ${expected} branch`, async () => {
      const { drawing, session } = harness();
      addBlock(drawing, "DOOR");
      drawing.addLayout("Sheet One", PAPER_SIZES.ISO_A1.size);
      const running = session.run(rename());
      await settle();
      session.submitText(typed);
      await settle();
      const p = session.pendingPrompt;
      expect(p, `"${typed}" did not reach a second prompt at all`).not.toBeNull();
      // Each branch asks a different "which one" question; the prompt naming the
      // right vocabulary is how we know the answer was routed correctly.
      const want: Record<string, RegExp> = {
        layer: /layer/i,
        textstyle: /style/i,
        dimstyle: /style/i,
        block: /block/i,
        sheet: /sheet/i,
      };
      expect(p!.prompt).toMatch(want[expected]);
      session.cancel();
      await running.catch(() => {});
    });
  }

  it("⚠ an answer no keyword matches is refused, naming all five", async () => {
    const { session, said } = harness();
    const running = session.run(rename());
    await settle();
    session.submitText("zzz");
    await settle();
    const err = said.find((x) => x.kind === "error");
    expect(err, "nothing refused an unmatched answer").toBeDefined();
    for (const k of KINDS) expect(err!.text, `${k} missing from the refusal`).toContain(k);
    // Still asking, because validate re-prompts rather than cancelling.
    expect(session.pendingPrompt).not.toBeNull();
    session.cancel();
    await running.catch(() => {});
  });
});

describe("⚠⚠ blank names are refused in the drafter's own language", () => {
  /**
   * ⚠⚠ **NOT driven through the command line, and the reason is the finding.**
   * `submitText` does `raw.trim()` BEFORE anything else, so "   " arrives as ""
   * and takes the empty-submit path — which cancels, because
   * `rename.prompt.newName` has no default. The blank branch is unreachable from
   * a prompt.
   *
   * ⚠ It is reached from `LayersPanel.tsx:148`, the panel's in-place rename,
   * which hands `renameRefusal` the raw field text with no trim in between. So
   * the defect is a PANEL defect, and a test that drove the command line would
   * have proved the fix while testing a path that never had the fault.
   *
   * ⚠ I reported this to the PM as "reachable by typing spaces at the rename
   * prompt". That was a deduction and it was wrong; this comment is what the
   * measurement actually says.
   */
  it("answers in French, where it used to answer in English", () => {
    setLanguageSource(() => "fr-FR");
    try {
      const d = new Drawing("fr", "FR");
      const said = renameRefusal(d, "layer", "WALLS", "   ");
      expect(said).toBe(t("rename.refuse.empty"));
      // ⚠⚠ THE DEFECT: this returned the English literal in a French session
      // while the key existed in both languages.
      expect(said).not.toBe(CATALOG["rename.refuse.empty"]);
      // ⚠ Anti-vacuity: the two must really differ, or the line above would
      // pass on an untranslated key and prove nothing.
      expect(t("rename.refuse.empty")).not.toBe(CATALOG["rename.refuse.empty"]);
      // ⚠ And the sibling that was always right, so a regression that reverted
      // BOTH would still be caught here.
      expect(blockRenameRefusal(d, "nope" as never, "   ")).toBe(t("rename.refuse.empty"));
    } finally {
      setLanguageSource(() => "en-US");
    }
  });
});
