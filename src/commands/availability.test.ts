import { beforeEach, describe, expect, it } from "vitest";
import { WINDOW_NOT_PANEL, isPanelEnabled, panelCommandId } from "./panels";
import { registry } from "./registry";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { history } from "../engine/commands/history";
import { PAPER_SIZES } from "../engine/scene/layout";
import { VISIBLE_PANELS } from "./panels";
import { makeLine } from "../engine/scene/entity";
import {
  availabilityOf,
  needsBlockDefinition,
  needsPaperSpace,
  needsRedo,
  needsSheet,
  needsSolids,
  needsSourceEdit,
  needsUndo,
  unavailableReason,
  type AvailabilityState,
} from "./availability";

/**
 * §11.5's availability predicates.
 *
 * Two things are worth testing here and the second is the one that matters. The
 * predicates themselves are small. The INVARIANT — that a predicate is the same
 * refusal the command line gives, not a second copy of it — is what stops a
 * greyed button and a typed command drifting apart.
 */
const state = (drawing: Drawing, over: Partial<AvailabilityState> = {}): AvailabilityState => ({
  ...availabilityOf(drawing),
  ...over,
});

const drawing = () => new Drawing("d1", "Drawing1");

beforeEach(() => history.clear());

describe("each predicate", () => {
  it("refuses UNDO and REDO by the stack, and says so", () => {
    expect(needsUndo({ drawing: drawing(), canUndo: false, canRedo: false, subobject: null })).toBe(
      "Nothing to undo.",
    );
    expect(needsUndo({ drawing: drawing(), canUndo: true, canRedo: false, subobject: null })).toBeNull();
    expect(needsRedo({ drawing: drawing(), canUndo: false, canRedo: false, subobject: null })).toMatch(/redo/);
    expect(needsRedo({ drawing: drawing(), canUndo: false, canRedo: true, subobject: null })).toBeNull();
  });

  it("refuses PLOT until there is a sheet, and names the command that makes one", () => {
    const d = drawing();
    expect(needsSheet(state(d))).toMatch(/LAYOUT/);
    d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    expect(needsSheet(state(d))).toBeNull();
  });

  it("refuses MVIEW in model space", () => {
    const d = drawing();
    expect(needsPaperSpace(state(d))).toMatch(/Viewports live on a sheet/);
    const l = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(l.id);
    expect(needsPaperSpace(state(d))).toBeNull();
  });

  it("refuses INSERT until a block is defined", () => {
    const d = drawing();
    expect(needsBlockDefinition(state(d))).toMatch(/Use BLOCK/);
  });

  it("refuses FLATSHOT until the model has a solid", () => {
    const d = drawing();
    d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, d.activeLayer));
    // A LINE is not a solid — the refusal is about what can be projected, not
    // about whether the drawing is empty.
    expect(needsSolids(state(d))).toMatch(/no solids/);
  });

  it("refuses SOURCECLOSE unless an edit is open", () => {
    expect(needsSourceEdit(state(drawing()))).toBe("No source edit is open.");
  });
});

/**
 * ⚠⚠ **Commands whose precondition is the BUILD, not the drawing.**
 *
 * Every other predicate answers "can this run on THIS drawing" — no sheets to
 * plot, no blocks to insert. `version.share`'s answers "is this feature in this
 * CHANNEL": live sharing is `preview`, so it runs in dev and beta and refuses in
 * a release build (`shareCommands.ts`, and `draft.collab` is deferred to 1.1).
 *
 * ⚠ They are excluded from the drawing-state invariant below because that test
 * requires a predicate to fire on an EMPTY drawing, which a channel predicate
 * never does on this channel. **The exclusion is not a way to make a test pass:**
 * the assertion under it requires each excluded id to be covered by
 * `shareStage.test.ts`, which drives BOTH doors — the greyed menu row and the
 * typed command — and would go red if either opened.
 */
const STAGE_GATED = ["version.share"];

describe("what the registry says", () => {
  it("gives null for a command with no predicate — most of them", () => {
    const line = registry.get("draw.line")!;
    expect(line.unavailable).toBeUndefined();
    expect(unavailableReason(line, state(drawing()))).toBeNull();
  });

  it("attaches a predicate to exactly the commands with a precondition", () => {
    // Not an exhaustive list for its own sake: most of these had an early return
    // at the top of its `run` BEFORE this existed, which is what makes it a
    // precondition rather than an opinion about when a command is useful.
    // §9's `layout.mspace`/`layout.pspace` are the exception and arrived with
    // their predicate — they had no `run` to have an early return in. The test
    // for them is the same one below: run each blocked and get the same
    // sentence.
    const withPredicate = [...registry.all()]
      .filter((d) => d.unavailable && !d.id.startsWith("panel."))
      .map((d) => d.id)
      .sort();
    expect(withPredicate).toEqual([
      "block.attext",
      "block.insert",
      "block.purge",
      "draw3d.detailview",
      "draw3d.flatshot",
      "draw3d.sectionview",
      // §16.13's SOLIDEDIT is the one whose precondition is not a fact about
      // the drawing: it needs a face, edge or vertex SUB-SELECTED, which is a
      // pointer gesture in the 3D pane, so the reason names the gesture.
      "draw3d.solidedit",
      "draw3d.sourceclose",
      "draw3d.viewbase",
      "edit.redo",
      "edit.undo",
      "layout.mspace",
      "layout.mview",
      // §9's PAGESETUP edits the sheet you are ON, so its precondition is which
      // space is current — `needsPaperSpace`, not `needsSheet`, whose message is
      // PLOT's and whose question is only whether any layout exists.
      "layout.pagesetup",
      // ⚠ **`layout.plot` and `layout.plotPreview` are DELIBERATELY ABSENT**, and
      // they were both here until 2026-08-01. `needsSheet` greyed them out and
      // refused them when a drawing had no layouts — right about §13.1a's rule
      // (a plot is a SHEET, and model space has no size or scale) and a dead end
      // in practice, since the commonest thing anybody wants to do with a drawing
      // is print it. Model space plots the MODEL now (2026-10-06) and a sheet
      // plots itself, so there is no state in which plotting is unavailable and a
      // greyed item would lie.
      "layout.pspace",
      "layout.vpclip",
      "layout.vplayer",
      // `docs/internal/MATERIALS_SCOPE.md` §9: nothing to assign in a drawing with no
      // material table, and the reason names the panel that makes one.
      "material.assign",
      "modify.oops",
      // ⚠ The only STAGE predicate — see `STAGE_GATED` above. It is in this
      // list because it genuinely has one; it is out of the invariant below
      // because its precondition is the channel rather than the drawing.
      "version.share",
    ]);
  });

  it("gives every UNBUILT panel a predicate, and every built one none", () => {
    // §11.4 shows a stub rather than hiding it, so the inventory reads as a
    // roadmap. The predicate is what makes that honest on the surfaces that
    // draw buttons: a row that is there, greyed, and says why.
    //
    // ⚠ VISIBLE_PANELS since 2026-08-18. A panel hidden on this channel has no
    // command registered at all — deliberately, because a panel absent from the
    // rail but still typeable would be hidden from the eye and not the hand. The
    // roadmap rule still holds where the roadmap is shown, which is a dev build.
    //
    // ⚠⚠ **A rail entry is not a `panel.*` command.** `WINDOW_NOT_PANEL` panels
    // are floating windows with no dock command, so they are checked for THEIR
    // door instead of skipped — skipping would let a rail icon that runs nothing
    // pass this gate, which is the exact failure it exists to catch.
    for (const p of VISIBLE_PANELS) {
      const def = registry.get(panelCommandId(p.id));
      expect(def, p.id).toBeDefined();
      if (WINDOW_NOT_PANEL.has(p.id)) continue;
      expect(Boolean(def!.unavailable), `panel.${p.id}`).toBe(!isPanelEnabled(p));
    }
  });
});

describe("the invariant that keeps the two paths together", () => {
  it("RUNS every predicated command in its blocked state and gets the SAME sentence", async () => {
    // The menu is not the only way in. A predicate that only greyed a button
    // would let the typed path drift from it — a drafter would see one sentence
    // in a tooltip and a different one, or none, in the command line.
    for (const def of [...registry.all()].filter(
      (d) => d.unavailable && !STAGE_GATED.includes(d.id),
    )) {
      const d = drawing();
      const log: { text: string; kind?: string }[] = [];
      const session = new CommandSession(d, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: (text, kind) => log.push({ text, kind }),
      });
      const why = unavailableReason(def, availabilityOf(d));
      expect(why, `${def.id} should be unavailable in an empty drawing`).not.toBeNull();

      await session.run(def);

      expect(log.map((l) => l.text), def.id).toContain(why);
      expect(log.find((l) => l.text === why)?.kind, def.id).toBe("error");
      // And it did nothing: a blocked command must not park on a prompt either,
      // which is the failure mode of guarding AFTER the first `await`.
      expect(session.isBusy, `${def.id} left a prompt open`).toBe(false);
      expect(d.count, def.id).toBe(0);
    }
  });
});

describe("the stage-gated exclusion cannot rot", () => {
  it("⚠⚠ every excluded id is really stage-gated, and really covered elsewhere", async () => {
    // Two halves, because an exclusion list is exactly the thing somebody
    // lengthens to make a suite green. The first half proves the id belongs
    // here; the second proves something else is still watching it.
    const covering = (
      await import("./version/shareStage.test.ts?raw")
    ).default as unknown as string;

    for (const id of STAGE_GATED) {
      const def = registry.get(id);
      expect(def, `${id} is excluded but does not exist`).toBeDefined();
      expect(def!.unavailable, `${id} is excluded but has no predicate`).toBeTypeOf("function");
      expect(
        covering,
        `${id} is excluded from the invariant and nothing else covers it`,
      ).toContain(id.split(".")[1]);
    }
  });

  it("⚠ the exclusion list is not a place to hide a drawing-state predicate", () => {
    // A channel predicate ignores the drawing entirely. One that varies with the
    // drawing belongs in the invariant, not here.
    for (const id of STAGE_GATED) {
      const def = registry.get(id)!;
      const empty = drawing();
      const full = drawing();
      full.add(makeLine(full.nextId(), { x: 0, y: 0 }, { x: 1, y: 1 }, full.activeLayer));
      expect(
        def.unavailable!(state(empty)),
        `${id} answers differently for different drawings — it is not stage-gated`,
      ).toBe(def.unavailable!(state(full)));
    }
  });
});
