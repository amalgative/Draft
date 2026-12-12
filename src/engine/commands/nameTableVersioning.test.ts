import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { CommandSession } from "../../commands/session";
import { historyFor } from "./historyFor";
import { PAPER_SIZES } from "../scene/layout";
import { makeLine, makeText } from "../scene/entity";
import { pt } from "../geometry/vec";
import { RenameBlockCommand, RenameLayerCommand, RenameStyleCommand } from "./renameCommands";
import { RenameLayoutCommand } from "./layoutCommands";
import { DetachXrefCommand, PurgeBlockCommand } from "./blockCommands";
import { makeBlockRefFields, type BlockDefinitionId } from "../scene/block";
import { DEFAULT_APPEARANCE } from "../scene/entity";

/**
 * ⚠⚠ **NAME-TABLE CHANGES THAT §18 COULD NOT SEE.**
 *
 * `spec.md` §18.3: *"NAME TABLES MERGE BY NAME.* Layers, dimension styles, text
 * styles, block definitions and layouts are addressed by what they are called".
 * A change the version log never saw is a change a merge does not have — so
 * against a branch that kept the old name, **the rename simply did not happen**,
 * and every reference points at a row that branch has never heard of. That is a
 * data-loss shape rather than a tidiness one.
 *
 * ⚠ Found by measuring one command and then asking the question that pays here:
 * **is it the only one?** It was not. `RenameBlockCommand`, `RenameStyleCommand`
 * for both kinds, and `PurgeBlockCommand` all produced ZERO deltas, against one
 * each for `RenameLayerCommand` and `RenameLayoutCommand` through the identical
 * door.
 *
 * ⚠⚠ **This does NOT make blocks or styles versioned in general**, and the note
 * at `RenameLayerCommand.versionDelta` still stands: `drawing.setBlock` is
 * called directly by BLOCK, xref attach, FLATSHOT and merge-import, none of
 * which goes through `history.execute`. What is closed here is the case §18.3
 * names by name.
 *
 * ⚠ `DetachXrefCommand` was named here as outstanding before it was fixed, and
 * is now the fifth — measured rather than assumed to belong, and it turned out
 * to lose MORE than the other four. See its own block below.
 */
function harness() {
  const drawing = new Drawing("nt", "NT");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session, history: historyFor(drawing) };
}

const addBlock = (d: Drawing, name: string) => {
  const id = d.nextId();
  d.setBlock({ id, name, basePoint: pt(0, 0), entities: [] } as never);
  return id;
};

describe("⚠ the controls — siblings that were always versioned", () => {
  it("a LAYER rename reaches the log", () => {
    const { drawing, session, history } = harness();
    history.execute(new RenameLayerCommand(drawing, drawing.layers()[0].id, "WALLS"));
    expect(session.versions.deltas()).toHaveLength(1);
  });

  it("a SHEET rename reaches the log", () => {
    const { drawing, session, history } = harness();
    const l = drawing.addLayout("Sheet One", PAPER_SIZES.ISO_A1.size);
    history.execute(new RenameLayoutCommand(drawing, l.id, "Ground"));
    expect(session.versions.deltas()).toHaveLength(1);
  });
});

describe("⚠⚠ the four that could not be seen", () => {
  it("a BLOCK rename reaches the log, as a removal plus an addition", () => {
    const { drawing, session, history } = harness();
    const id = addBlock(drawing, "DOOR");
    history.execute(new RenameBlockCommand(drawing, id as never, "PORTE"));

    const deltas = session.versions.deltas();
    expect(deltas, "a block rename is still invisible to §18").toHaveLength(1);
    const d = deltas[0] as unknown as { tables?: { before: { name: string }[]; after: { name: string }[] } };
    // ⚠ A rename is a change of KEY, so it reads as the old name going and the
    // new one arriving — which is what a merge-by-name needs to see.
    expect(d.tables?.before.map((r) => r.name)).toEqual(["DOOR"]);
    expect(d.tables?.after.map((r) => r.name)).toEqual(["PORTE"]);
  });

  it("a TEXT STYLE rename reaches the log", () => {
    const { drawing, session, history } = harness();
    const style = drawing.textStyles()[0].name;
    history.execute(new RenameStyleCommand(drawing, "textstyle", style, "Titre"));
    const deltas = session.versions.deltas();
    expect(deltas, "a text style rename is still invisible").toHaveLength(1);
    const d = deltas[0] as unknown as { tables?: { after: { name: string }[] } };
    expect(d.tables?.after.map((r) => r.name)).toContain("Titre");
  });

  it("a DIMENSION STYLE rename reaches the log", () => {
    const { drawing, session, history } = harness();
    const style = drawing.dimStyles()[0].name;
    history.execute(new RenameStyleCommand(drawing, "dimstyle", style, "Cotes"));
    expect(session.versions.deltas(), "a dim style rename is still invisible").toHaveLength(1);
  });

  it("⚠ a style rename carries the ENTITIES it migrated, not the whole drawing", () => {
    const { drawing, session, history } = harness();
    const style = drawing.textStyles()[0].name;
    /**
     * ⚠⚠ **THE LINES THAT ARE NOT TEXT ARE THE WHOLE FIXTURE.** Without them
     * this test had two entities, both text, so "the ones it migrated" and
     * "every entity in the drawing" were the same number — and a mutant that
     * carried the whole drawing SURVIVED while the assertion read as if it
     * covered exactly that. The comment claimed a non-text entity the fixture
     * did not contain.
     */
    drawing.add(makeText(drawing.nextId(), pt(0, 0), "a", 2.5, drawing.activeLayer));
    drawing.add(makeText(drawing.nextId(), pt(0, 5), "b", 2.5, drawing.activeLayer));
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(9, 0), drawing.activeLayer));
    drawing.add(makeLine(drawing.nextId(), pt(0, 1), pt(9, 1), drawing.activeLayer));
    expect([...drawing.all()], "the fixture cannot distinguish").toHaveLength(4);

    history.execute(new RenameStyleCommand(drawing, "textstyle", style, "Titre"));

    const d = session.versions.deltas()[0] as unknown as { before: unknown[]; after: unknown[] };
    // A delta carrying every entity in the drawing would be correct and useless.
    expect(d.before, "the delta carried entities the rename never touched").toHaveLength(2);
    expect(d.after).toHaveLength(2);
  });

  it("a PURGE reaches the log as a removal with no addition", () => {
    const { drawing, session, history } = harness();
    const id = addBlock(drawing, "UNUSED");
    history.execute(new PurgeBlockCommand(drawing, id as never));
    const deltas = session.versions.deltas();
    expect(deltas, "a purge is still invisible to §18").toHaveLength(1);
    const d = deltas[0] as unknown as { tables?: { before: { name: string }[]; after: unknown[] } };
    // ⚠ A removal a merge never saw is a removal the merge undoes — and PURGE is
    // exactly the operation a drafter runs to be rid of something.
    expect(d.tables?.before.map((r) => r.name)).toEqual(["UNUSED"]);
    expect(d.tables?.after).toEqual([]);
  });
});

describe("⚠⚠ DETACH loses more than the other four — the rows AND the entities", () => {
  /**
   * ⚠ **Measured, not assumed to belong because it was on a list.** It goes
   * straight to `history.execute`, so it records through neither
   * `CommandSession`'s entity paths nor a delta — where the other four each lost
   * one table row, this lost the rows AND the references. Zero deltas while
   * removing a definition and two blockrefs.
   */
  const xrefDrawing = () => {
    const { drawing, session, history } = harness();
    const defId = drawing.nextId() as unknown as BlockDefinitionId;
    drawing.setBlock({
      id: defId,
      name: "SITE",
      basePoint: pt(0, 0),
      entities: [],
      source: { path: "/site.dxf", mode: "attach", status: "resolved", via: [] },
    } as never);
    for (const n of ["r1", "r2"]) {
      drawing.add({
        id: n,
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("SITE", pt(0, 0), { scale: 1, rotation: 0 }),
        definitionId: defId,
      } as never);
    }
    return { drawing, session, history, defId };
  };

  it("reaches the log, carrying the definition it removed", () => {
    const { drawing, session, history, defId } = xrefDrawing();
    history.execute(new DetachXrefCommand(drawing, defId));
    const deltas = session.versions.deltas();
    expect(deltas, "a detach is still invisible to §18").toHaveLength(1);
    const d = deltas[0] as unknown as { tables?: { before: { name: string }[]; after: unknown[] } };
    expect(d.tables?.before.map((r) => r.name)).toEqual(["SITE"]);
    // ⚠ A removal, not a rename: nothing takes the old row's place.
    expect(d.tables?.after).toEqual([]);
  });

  it("⚠⚠ carries the REFERENCES it removed too, which no other of the five does", () => {
    const { drawing, session, history, defId } = xrefDrawing();
    history.execute(new DetachXrefCommand(drawing, defId));
    const d = session.versions.deltas()[0] as unknown as { before: unknown[]; after: unknown[] };
    // Both blockrefs. A merge that saw the table row but not the entities would
    // bring the references back pointing at a definition this branch removed.
    expect(d.before, "the removed references are missing from the delta").toHaveLength(2);
    expect(d.after).toEqual([]);
  });

  it("⚠ an empty detach reaches nothing, rather than logging a change it did not make", () => {
    /**
     * ⚠ **This pins the BEHAVIOUR, not a guard.** `DetachXrefCommand` has no
     * emptiness check of its own: one was written and removed because a mutant
     * deleting it killed nothing — `VersionLog.append` already discards a delta
     * with no entities and no table rows, and it is the only thing downstream.
     * The assertion is still worth having; it is the log's promise rather than
     * the command's.
     */
    const { drawing, session, history } = harness();
    const cmd = new DetachXrefCommand(drawing, "no-such-block" as never);
    expect(cmd.empty).toBe(true);
    history.execute(cmd);
    expect(session.versions.deltas()).toHaveLength(0);
  });
});

describe("⚠ what is NOT closed, stated rather than implied", () => {
  it("a block written directly by BLOCK still reaches nothing", () => {
    const { drawing, session } = harness();
    // `drawing.setBlock` outside `history.execute` — what BLOCK, xref attach,
    // FLATSHOT and merge-import all do. This is the general gap and it stands.
    addBlock(drawing, "DIRECT");
    expect(session.versions.deltas()).toHaveLength(0);
  });
});
