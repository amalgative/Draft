import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { lineCommand } from "../draw/line";
import { moveCommand } from "../modify/transformCommands";
import { eraseCommand } from "../modify/erase";
import { TRUNK } from "../../engine/version/versionLog";
import {
  vbranchCommand,
  vbranchesCommand,
  vcheckoutCommand,
  vmergeCommand,
} from "./branchCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";

/**
 * §18.2's branches and §18.3's merge, driven end to end.
 *
 * ⚠⚠ **These are the merge engine's FIRST real callers.** `mergeChains` existed for
 * two slices with nothing but tests pointing at it. Everything below goes through the
 * command line and the drawing rather than calling the engine directly, because the
 * questions that were never asked are the ones only a caller asks: does the merged
 * geometry actually land in the drawing, is it one Ctrl+Z, and does a conflicted
 * merge leave the drawing untouched.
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

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

/** Every id in the drawing's model space, sorted. */
const ids = (drawing: Drawing) => [...drawing.all()].map((e) => e.id).sort();

describe("VBRANCH", () => {
  it("cuts a branch from where the drafter is, and puts them on it", async () => {
    const { session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);

    expect(session.versions.branch()).toBe("wip");
    expect(session.versions.branches().map((b) => b.name).sort()).toEqual([TRUNK, "wip"]);
    // ⚠ It inherits the work done so far — a branch is a view of a history, not an
    // empty drawing.
    expect(session.versions.length).toBe(1);
    expect(echoes.join(" ")).toContain("forked from");
  });

  it("refuses a name that exists, and points at the command that switches", async () => {
    // ⚠ The alternative — silently switching to the existing branch — turns a typo
    // into a new chain nobody else is looking at, which is the failure a drafter
    // notices a week later.
    const { session, echoes } = harness();
    await run(session, vbranchCommand, ["wip"]);
    await run(session, vcheckoutCommand, [TRUNK]);
    await run(session, vbranchCommand, ["WIP"]);

    expect(session.versions.branches()).toHaveLength(2);
    expect(session.versions.branch(), "and it did NOT switch").toBe(TRUNK);
    expect(echoes.join(" ")).toContain("VCHECKOUT");
  });

  it("refuses a blank name rather than making an unnameable branch", async () => {
    const { session, echoes } = harness();
    await run(session, vbranchCommand, ["   "]);
    expect(session.versions.branches()).toHaveLength(1);
    expect(echoes.join(" ")).toContain("needs a name");
  });
});

describe("VBRANCHES and VCHECKOUT", () => {
  it("lists every branch and marks the one being recorded into", async () => {
    const { session, echoes } = harness();
    await run(session, vbranchCommand, ["wip"]);
    echoes.length = 0;
    await run(session, vbranchesCommand, []);

    expect(echoes.some((l) => l.startsWith("* wip"))).toBe(true);
    expect(echoes.some((l) => l.startsWith(`  ${TRUNK}`))).toBe(true);
  });

  /**
   * ⚠⚠ **FOUND BY DRIVING THE APP, and no test could have seen it.** `VBRANCHES` read
   *
   * ```
   * * wip — from "main" at step 2 by zzrz443w
   * ```
   *
   * where `zzrz443w` is the drawing's OWN minted tag — `createDrawing` mints one and
   * `VBRANCH` records `ctx.drawing.author` — so in the single-author case, which is
   * every drawing until it is shared, the same eight characters sit on every row
   * wearing a person's clothes and answering nothing. The strings were built exactly
   * as written and every assertion about them passed.
   *
   * ⚠ **This is `displayHandle`'s rule one field over.** §14 swept *"which surfaces
   * print an ID to a drafter"* and found all four; the AUTHOR is a different field
   * reached by a different question, and nobody had asked it. The sweep for this one
   * found exactly two callers: here and `VERSIONS`.
   */
  it("⚠⚠ does NOT print this drawing's own tag as an author", async () => {
    const { session, drawing, echoes } = harness();
    drawing.setAuthorTag("zzrz443w");
    await run(session, vbranchCommand, ["wip"]);
    echoes.length = 0;
    await run(session, vbranchesCommand, []);

    const wip = echoes.find((l) => l.includes("wip"))!;
    expect(wip, "the drawing's own tag was printed as a person").not.toContain("zzrz443w");
    // ⚠ Vacuity guard: the rest of the line is still there to have been spoiled.
    expect(wip).toContain('from "main"');
  });

  it("⚠ but a PEER's tag IS kept, which is the case the rule exists for", async () => {
    // A branch adopted from a room carries the tag of the drafter who cut it, and
    // which one is exactly §18.2's question. Dropping it unconditionally would answer
    // that question with silence.
    const { session, drawing, echoes } = harness();
    drawing.setAuthorTag("zzrz443w");
    session.versions.adoptBranch({
      name: "theirs",
      from: TRUNK,
      forkAt: 0,
      createdAt: 0,
      author: "sam4k2p9",
    });
    echoes.length = 0;
    await run(session, vbranchesCommand, []);

    const theirs = echoes.find((l) => l.includes("theirs"))!;
    expect(theirs, "a peer's tag was dropped too").toContain("sam4k2p9");
  });

  it("⚠⚠ brings the DRAWING to the branch, not just the log's head", async () => {
    // **THE PROPERTY THAT MAKES A BRANCH A BRANCH.** A checkout that moved only the
    // head left the drafter looking at the union of every branch they had visited —
    // `wip`'s line still on screen while work was recorded onto `main` — and made
    // every merge a no-op against a drawing that already held everything.
    //
    // ⚠ Nothing about the LOG rewinds (§18.1): both chains keep every step. What
    // moves is which state is on screen.
    const { session, drawing, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const trunkLine = ids(drawing)[0];
    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    expect(ids(drawing)).toHaveLength(2);

    echoes.length = 0;
    await run(session, vcheckoutCommand, [TRUNK]);

    expect(session.versions.branch()).toBe(TRUNK);
    expect(ids(drawing), "the branch's line went with it").toEqual([trunkLine]);
    expect(session.versions.length, "and the trunk never saw it").toBe(1);
    expect(echoes.join(" ")).toContain("brought to it");

    // And back again — the branch still has its work, which is the half that proves
    // nothing was destroyed to get here.
    await run(session, vcheckoutCommand, ["wip"]);
    expect(ids(drawing)).toHaveLength(2);
    expect(session.versions.length).toBe(2);
  });

  it("⚠ a checkout is ONE Ctrl+Z, and undo puts the HEAD back too", async () => {
    // Half of a checkout is the worst outcome available: the old branch's geometry
    // on screen with the new branch's name in the log, so the next edit lands on a
    // chain that does not describe what the drafter is looking at.
    const { session, drawing } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    await run(session, vcheckoutCommand, [TRUNK]);
    expect(ids(drawing)).toHaveLength(1);

    historyFor(drawing).undo();
    expect(ids(drawing), "the geometry came back").toHaveLength(2);
    expect(session.versions.branch(), "and so did the head").toBe("wip");
  });

  it("⚠ a checkout is NOT recorded as work", async () => {
    // Navigation, not drawing. Were it recorded, the branch switched TO would gain a
    // step undoing the other branch's edits — a history describing work its drafter
    // never did, which the next merge would then replay onto the trunk as fact.
    const { session } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    const onBranch = session.versions.length;

    await run(session, vcheckoutCommand, [TRUNK]);
    expect(session.versions.length, "the trunk gained nothing").toBe(1);
    await run(session, vcheckoutCommand, ["wip"]);
    expect(session.versions.length, "and neither did the branch").toBe(onBranch);
  });

  it("⚠⚠ switches between SIBLINGS forked at different positions", async () => {
    // **The case a common-prefix-by-LENGTH would get wrong, and it fails silently.**
    // `wip` forks at step 1 and `late` at step 2, so neither chain is a prefix of the
    // other: leaving `late` means reverting its own work AND the trunk step it
    // inherited that `wip` never saw. Comparing lengths makes the shared prefix two
    // steps long, so `wip`'s line is never applied and the trunk's second line never
    // goes away — a drawing that is neither branch, with no error anywhere.
    //
    // ⚠ It falls out of comparing `Delta` OBJECT IDENTITY, because `effective`
    // splices the parent's own objects rather than copying them. `chainsToMerge`
    // refuses this shape; a checkout does not have to.
    const { session, drawing } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const first = ids(drawing)[0];

    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    const onWip = ids(drawing).find((i) => i !== first)!;

    await run(session, vcheckoutCommand, [TRUNK]);
    await run(session, lineCommand, ["0,9", "10,9", ""]);
    const second = ids(drawing).find((i) => i !== first)!;

    await run(session, vbranchCommand, ["late"]);
    await run(session, lineCommand, ["0,12", "10,12", ""]);
    expect(ids(drawing)).toHaveLength(3);

    // late → wip. Neither is an ancestor of the other.
    await run(session, vcheckoutCommand, ["wip"]);
    expect(ids(drawing).sort(), "exactly what wip has, and nothing else").toEqual(
      [first, onWip].sort(),
    );
    expect(ids(drawing)).not.toContain(second);
  });

  it("refuses an unknown branch and stays where it was", async () => {
    const { session, echoes } = harness();
    await run(session, vbranchCommand, ["wip"]);
    await run(session, vcheckoutCommand, ["typo"]);
    expect(session.versions.branch()).toBe("wip");
    expect(echoes.join(" ")).toContain("VBRANCHES lists them");
  });
});

describe("⚠⚠ VMERGE — the merge engine's first caller", () => {
  it("brings a branch's geometry into the trunk's drawing", async () => {
    // THE END-TO-END CLAIM. Draw on the trunk, fork, draw on the branch, go back,
    // merge — and the branch's line is in the drawing.
    const { session, drawing, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const trunkLine = ids(drawing)[0];

    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    const branchLine = ids(drawing).find((i) => i !== trunkLine)!;

    // Back to the trunk. The checkout takes the branch's line off the screen, which
    // is what gives the merge something real to bring back.
    await run(session, vcheckoutCommand, [TRUNK]);
    expect(ids(drawing)).toEqual([trunkLine]);

    echoes.length = 0;
    await run(session, vmergeCommand, ["wip"]);

    expect(ids(drawing), "the branch's line is in the drawing").toEqual(
      [trunkLine, branchLine].sort(),
    );
    expect(echoes.join(" ")).toContain('Merged "wip"');
  });

  it("is ONE undoable step", async () => {
    // ⚠ Two steps would leave a single Ctrl+Z with the drawing half-merged. That is
    // the same reason `RestoreCommand` exists, and this reuses it rather than
    // growing a second class that would drift from it.
    const { session, drawing } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const trunkLine = ids(drawing)[0];
    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    await run(session, vcheckoutCommand, [TRUNK]);

    await run(session, vmergeCommand, ["wip"]);
    expect(ids(drawing)).toHaveLength(2);

    historyFor(drawing).undo();
    expect(ids(drawing), "one Ctrl+Z took the whole merge back off").toEqual([trunkLine]);
  });

  it("is itself RECORDED, so the work after it is still reachable", async () => {
    // §18.1 again: a merge is a step somebody can come back from, not an event.
    const { session } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);
    await run(session, lineCommand, ["0,5", "10,5", ""]);
    await run(session, vcheckoutCommand, [TRUNK]);
    const before = session.versions.length;

    await run(session, vmergeCommand, ["wip"]);
    expect(session.versions.length).toBeGreaterThan(before);
  });

  /** Set up two branches that both moved the same wall. Returns the rig, mid-VMERGE. */
  async function conflicted() {
    const h = harness();
    const { session, drawing } = h;
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const id = ids(drawing)[0];

    await run(session, vbranchCommand, ["wip"]);
    await run(session, moveCommand, ["ALL", "", "0,0", "0,9"]);
    const onBranch = { ...drawing.get(id)! };

    await run(session, vcheckoutCommand, [TRUNK]);
    drawing.clearSelection();
    await run(session, moveCommand, ["ALL", "", "0,0", "0,20"]);
    const onTrunk = { ...drawing.get(id)! };
    expect(onTrunk, "the two sides really do disagree").not.toEqual(onBranch);
    return { ...h, id, onTrunk, onBranch };
  }

  it("⚠⚠ ABANDONING a conflicted merge changes nothing at all", async () => {
    // §18.4: *"the drawing is not left half-merged if it is abandoned"* — an
    // unresolved merge is cancelled the way a command is. The assertion that matters
    // is not the message; it is that the drawing is exactly where it was, since a
    // half-applied merge is a state no command produced and no undo describes.
    const { session, drawing, echoes, id, onTrunk } = await conflicted();
    echoes.length = 0;

    const running = session.run(vmergeCommand);
    await settle();
    session.submitText("wip");
    await settle();
    // The conflict is now drawn and waiting to be pointed at. Escape.
    session.cancel();
    await settle();
    await running;

    expect(echoes.join(" ")).toContain("conflict");
    expect(echoes.join(" ")).toContain("abandoned");
    expect(drawing.get(id), "the drawing did not move").toEqual(onTrunk);
    expect(ids(drawing)).toEqual([id]);
  });

  it("⚠⚠ resolving by answering THEIRS takes the branch's version", async () => {
    // The conflict is drawn — this drafter's version in the drawing, the branch's as
    // a ghost — and answering picks one. Keywords exist because a wall moved two
    // millimetres cannot be usefully pointed at.
    const { session, drawing, id, onBranch } = await conflicted();
    await run(session, vmergeCommand, ["wip", "Theirs"]);
    expect(drawing.get(id), "the branch's version won").toEqual(onBranch);
  });

  it("and answering MINE keeps this drafter's, committing the rest of the merge", async () => {
    const { session, drawing, id, onTrunk } = await conflicted();
    await run(session, vmergeCommand, ["wip", "Mine"]);
    expect(drawing.get(id)).toEqual(onTrunk);
  });

  it("⚠ a resolved merge IS committed — the conflict was the only thing holding it", async () => {
    // The vacuity guard: if the merge were abandoned either way, both tests above
    // would pass while nothing was ever applied. A resolved merge lands as a step.
    const { session, id } = await conflicted();
    const before = session.versions.length;
    await run(session, vmergeCommand, ["wip", "Theirs"]);
    expect(session.versions.length, "a step was recorded").toBeGreaterThan(before);
    expect(id).toBeTruthy();
  });

  it("refuses a branch that is not a child of the current one", async () => {
    // `chainsToMerge` refuses rather than guessing a fork point it cannot compute —
    // a merge run from the wrong fork silently re-applies work already merged.
    const { session, echoes } = harness();
    await run(session, vbranchCommand, ["a"]);
    // "c" is cut from "a", so it is the trunk's GRANDCHILD.
    await run(session, vbranchCommand, ["c"]);
    await run(session, vcheckoutCommand, [TRUNK]);
    // The trunk does have a child ("a"), so the command prompts rather than bailing
    // early — and then refuses "c", whose fork point it cannot compute.
    await run(session, vmergeCommand, ["c"]);
    expect(echoes.join(" ")).toContain("Cannot merge");
  });

  it("says so plainly when there is no branch to merge", async () => {
    const { session, echoes } = harness();
    await run(session, vmergeCommand, []);
    expect(echoes.join(" ")).toContain("no branch was cut from it");
  });

  it("a merge that brings nothing new says that, rather than making an empty step", async () => {
    const { session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);
    await run(session, vcheckoutCommand, [TRUNK]);
    const before = session.versions.length;

    await run(session, vmergeCommand, ["wip"]);
    expect(echoes.join(" ")).toContain("nothing this branch does not already have");
    expect(session.versions.length, "and no step was recorded").toBe(before);
  });
});

describe("VMERGE and the name tables (§18.3)", () => {
  it("a layer created on a branch comes across", async () => {
    // ⚠ Merged BY NAME, not by handle — the rule the whole table half exists for.
    // Driven through the drawing rather than the engine, because the question is
    // whether the merged row actually lands in the layer table.
    const { session, drawing } = harness();
    await run(session, vbranchCommand, ["wip"]);
    // A layer change is recorded through this drawing's own stack, the seam
    // every command class funnels through.
    const { AddLayerCommand } = await import("../../engine/commands/layerCommands");
    const { newLayer } = await import("../../engine/scene/layer");
    historyFor(drawing).execute(new AddLayerCommand(drawing, newLayer("WALLS")));
    expect(drawing.layer("WALLS")).toBeDefined();

    await run(session, vcheckoutCommand, [TRUNK]);
    // Take it away, so the merge has to put it back.
    const { DeleteLayerCommand } = await import("../../engine/commands/layerCommands");
    historyFor(drawing).execute(new DeleteLayerCommand(drawing, "WALLS"));
    expect(drawing.layer("WALLS")).toBeUndefined();

    await run(session, vmergeCommand, ["wip"]);
    expect(drawing.layer("WALLS"), "the branch's layer came across").toBeDefined();
  });
});

/**
 * §9's PAPER SPACE across a branch switch and a merge.
 *
 * ⚠⚠ **`RestoreCommand` has FIVE callers and only ONE of them passed the `spaces`
 * map** when this was written — `VRESTORE`. `applyIncoming`, `VCHECKOUT` and `VMERGE`
 * all wrote sheet geometry into the MODEL. A previous commit here claimed "`VRESTORE`
 * and `VMERGE` were given it"; that was inferred from a comment rather than checked,
 * and it was wrong. **The sweep is what settled it, and a sweep is the cheapest way
 * to find out whether something is one defect or a family.**
 *
 * ⚠ `BLOCK` is the fifth caller and is CORRECT to pass nothing: it replaces a
 * selection with a reference in the space the drafter is standing in, which is the
 * one case where "no information" really does mean "use the active space". That is
 * why the parameter distinguishes `undefined` from an empty Map.
 */
describe("⚠⚠ sheet geometry survives a branch switch and a merge", () => {
  /** Draw a line on a NEW sheet, and return the sheet. */
  async function drawOnASheet(h: ReturnType<typeof harness>, name: string, y: string) {
    const { AddLayoutCommand } = await import("../../engine/commands/layoutCommands");
    const { PAPER_SIZES } = await import("../../engine/scene/layout");
    historyFor(h.drawing).execute(new AddLayoutCommand(h.drawing, name, PAPER_SIZES["ARCH-D"].size));
    const sheet = h.drawing.layoutByName(name)!;
    h.drawing.setActiveSpace(sheet.id);
    await run(h.session, lineCommand, [`0,${y}`, `10,${y}`, ""]);
    return sheet;
  }

  it("⚠ VCHECKOUT: a sheet drawn on a branch comes back onto the SHEET", async () => {
    const h = harness();
    await run(h.session, lineCommand, ["0,0", "10,0", ""]); // trunk, model space
    await run(h.session, vbranchCommand, ["wip"]);
    const sheet = await drawOnASheet(h, "Plan", "5");
    expect([...sheet.space.all()].length, "the rig did not draw on the sheet").toBe(1);

    // Away to the trunk and back. The sheet's line must be on the sheet both times.
    await run(h.session, vcheckoutCommand, [TRUNK]);
    expect([...h.drawing.modelSpace().all()].length, "the sheet's line reached the model").toBe(1);

    await run(h.session, vcheckoutCommand, ["wip"]);
    const back = h.drawing.layoutByName("Plan");
    expect(back, "the sheet did not come back").toBeDefined();
    expect([...back!.space.all()].length, "back as MODEL geometry").toBe(1);
    expect([...h.drawing.modelSpace().all()].length, "the trunk's own line, and no more").toBe(1);
  });

  it("⚠ VMERGE: a branch's sheet geometry merges onto the SHEET", async () => {
    const h = harness();
    await run(h.session, lineCommand, ["0,0", "10,0", ""]);
    await run(h.session, vbranchCommand, ["wip"]);
    await drawOnASheet(h, "Plan", "5");
    await run(h.session, vcheckoutCommand, [TRUNK]);
    await run(h.session, vmergeCommand, ["wip"]);

    const merged = h.drawing.layoutByName("Plan");
    expect(merged, "the sheet did not merge").toBeDefined();
    expect([...merged!.space.all()].length, "merged into the MODEL").toBe(1);
    expect([...h.drawing.modelSpace().all()].length, "the trunk's own line, and no more").toBe(1);
  });

  it("⚠⚠ an entity ERASED on a branch comes back onto its sheet on the way out", async () => {
    /**
     * ⚠⚠ **The case that decides whether `switchDelta` must read the LEAVING chain.**
     * Two mutations survived the three tests above — reading only the arriving chain,
     * and building the map from `after` alone — and I nearly deleted the code they
     * guard as unkillable. It is not: an entity the leaving branch ERASED does not
     * exist in the drawing, so the "leave it where it is" rule cannot answer for it,
     * and it appears in that chain only in a delta's `before`. Both halves are load-
     * bearing and this is the single test that proves it.
     */
    const h = harness();
    const sheet = await drawOnASheet(h, "Plan", "5"); // on the TRUNK
    const drawn = [...sheet.space.all()][0]!.id;
    await run(h.session, vbranchCommand, ["wip"]);

    h.drawing.setActiveSpace(sheet.id);
    await run(h.session, eraseCommand, ["ALL", ""]);
    expect([...h.drawing.layoutByName("Plan")!.space.all()], "the rig did not erase").toEqual([]);

    // Back to the trunk: the line returns, and it belongs on the sheet.
    await run(h.session, vcheckoutCommand, [TRUNK]);
    expect([...h.drawing.layoutByName("Plan")!.space.all()].map((e) => e.id)).toEqual([drawn]);
    expect([...h.drawing.modelSpace().all()], "it came back into the MODEL").toEqual([]);
  });

  it("⚠ and a MODEL-space merge still reaches the model while a sheet is open", async () => {
    // The vacuity guard for both above: absence of a space means the model, and it
    // has to keep meaning that even when the drafter is standing on a sheet.
    const h = harness();
    await run(h.session, vbranchCommand, ["wip"]);
    await run(h.session, lineCommand, ["0,0", "10,0", ""]); // model space, on `wip`
    await run(h.session, vcheckoutCommand, [TRUNK]);
    const sheet = await drawOnASheet(h, "Elevation", "9"); // and stand on a sheet
    await run(h.session, vmergeCommand, ["wip"]);

    expect([...h.drawing.modelSpace().all()].length, "the merged line missed the model").toBe(1);
    expect([...sheet.space.all()].length, "it landed on the open sheet").toBe(1);
  });
});

/**
 * ⚠⚠ **THE REMEDY A COLLIDED BRANCH'S NOTICE TELLS THE DRAFTER TO USE, RUN.**
 *
 * `DraftTransport`'s branch-collision notice used to say *"rename it with VBRANCH to
 * publish it"*, which could not work: `VBRANCH` forks a new EMPTY branch from where the
 * drafter stands, the work stays on the collided branch, and **this app has no branch
 * rename at all.** The notice now names `VCHECKOUT` + `VMERGE` instead, and this is the
 * gate that stops that advice rotting the same way.
 *
 * ⚠ **It runs the instruction rather than asserting the string.** A test that only
 * checked the wording is what let the old advice stand — the string was exactly as
 * intended, and the thing it told somebody to do did not exist.
 */
describe("⚠⚠ the collided-branch remedy actually publishes the work", () => {
  it("VCHECKOUT the parent, VMERGE the branch — and the steps land where they can go out", async () => {
    const { session, drawing, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, vbranchCommand, ["wip"]);            // cuts and checks out
    await run(session, lineCommand, ["0,9", "10,9", ""]);   // the work at risk

    // Held on the branch, which is what a collision does to it.
    expect(session.versions.unshared("wip").length, "no work on the branch to rescue").toBe(1);

    echoes.length = 0;
    await run(session, vcheckoutCommand, [TRUNK]);
    await run(session, vmergeCommand, ["wip"]);

    // ⚠ The PROPERTY: the steps are now on the trunk, which no collision holds.
    expect(session.versions.unshared(TRUNK).length, "the work never reached the trunk")
      .toBeGreaterThan(0);
    // ⚠ And the drawing still holds both lines — a remedy that loses geometry is not one.
    expect([...drawing.modelSpace().all()]).toHaveLength(2);
    expect(echoes.join(" ")).toContain('Merged "wip"');
  });
});
