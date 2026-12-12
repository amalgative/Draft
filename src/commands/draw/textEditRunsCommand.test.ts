import { describe, expect, test } from "vitest";
import { textEditCommand } from "./textCommands";
import { Drawing } from "../../engine/scene/drawing";
import { makeText, type Entity, type TextEntity } from "../../engine/scene/entity";
import type { TextRun } from "../../engine/scene/textRuns";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";

/**
 * ⚠⚠ **THE COMMAND CARRIES THE RUNS — the check `textEditRuns.test.ts` cannot
 * make.**
 *
 * That file proves the remap is correct. It says nothing about whether TEXTEDIT
 * calls it. **Before this wiring the command did
 * `{ ...e, content: res.value }`** — new words, old ranges — so bold landed on
 * whatever characters happened to sit at those indices, or fell outside the
 * string and was dropped at render time. *Silently, and differently on screen
 * and on paper.*
 *
 * ⚠ This repo has shipped an entity whose renderer nothing called and a Rust
 * command with no caller. **A correct component nobody invokes is
 * indistinguishable from a missing feature**, and both suites stay green.
 */

interface Run {
  readonly before: Entity[];
  readonly after: Entity[];
  readonly echoes: { text: string; level?: string }[];
}

/** Drive TEXTEDIT over one entity, answering its editor with `typed`. */
async function edit(entity: TextEntity, typed: string): Promise<Run> {
  const d = new Drawing("d1", "D");
  d.add(entity);
  const stored = d.get(entity.id) as TextEntity;
  const echoes: { text: string; level?: string }[] = [];
  let before: Entity[] = [];
  let after: Entity[] = [];
  const ctx = {
    drawing: d,
    getSelection: async () => ({ kind: "selection", ids: [stored.id] }),
    editText: async () => ({ kind: "text", value: typed }),
    echo: (text: string, level?: string) => void echoes.push({ text, level }),
    modify: (b: Entity[], a: Entity[]) => {
      before = b;
      after = a;
    },
  } as unknown as CommandContext;
  await textEditCommand.run(ctx);
  return { before, after, echoes };
}

const formatted = (runs: TextRun[], content = "NOT FOR CONSTRUCTION"): TextEntity =>
  ({
    ...makeText("t1", pt(0, 0), content, 2.5, "0"),
    runs,
  }) as TextEntity;

const runsOf = (e: Entity | undefined): TextRun[] | undefined =>
  (e as unknown as { runs?: TextRun[] } | undefined)?.runs;

describe("⚠⚠ TEXTEDIT carries §8.2's runs across the edit", () => {
  test("an insertion shifts them, and says nothing", async () => {
    const r = await edit(formatted([{ from: 0, to: 3, bold: true }]), "XXNOT FOR CONSTRUCTION");
    expect((r.after[0] as TextEntity).content).toBe("XXNOT FOR CONSTRUCTION");
    expect(runsOf(r.after[0]), "the ranges were left over the old words").toEqual([
      { from: 2, to: 5, bold: true },
    ]);
    expect(r.echoes, "an ordinary insertion reported a loss").toHaveLength(0);
  });

  test("⚠⚠ a typo fix INSIDE a run keeps it whole and stays silent", async () => {
    // The 834-of-834 case. This is the commonest edit a drafter makes on a
    // formatted title block, and it must be quiet.
    const r = await edit(formatted([{ from: 0, to: 3, bold: true }]), "NoT FOR CONSTRUCTION");
    expect(runsOf(r.after[0])).toEqual([{ from: 0, to: 3, bold: true }]);
    expect(r.echoes).toHaveLength(0);
  });

  test("⚠⚠ an edit ACROSS a run's edge drops what it must, and SAYS SO", async () => {
    const r = await edit(formatted([{ from: 0, to: 5, bold: true }]), "NOT ZZ CONSTRUCTION");
    // The confident part survives; the crossed part does not.
    expect(runsOf(r.after[0])).toEqual([{ from: 0, to: 4, bold: true }]);
    expect(r.echoes, "formatting was lost in silence").toHaveLength(1);
    expect(r.echoes[0].level, "reported as an error rather than explained").toBe("info");
  });

  test("⚠ clearing the text removes the field rather than leaving it empty", async () => {
    /**
     * ⚠⚠ Absent is what every consumer reads as "no formatting". An empty array
     * is a second spelling of the same state, and two spellings is how a drawing
     * comes to disagree with itself about whether it has been edited.
     */
    const r = await edit(formatted([{ from: 0, to: 5, bold: true }]), "");
    expect((r.after[0] as TextEntity).content).toBe("");
    expect(runsOf(r.after[0])).toBeUndefined();
    expect(r.echoes).toHaveLength(1);
  });

  test("⚠ an UNFORMATTED text is untouched — the control", async () => {
    /**
     * The path 259 of the corpus's 356 take, and the one that must behave
     * exactly as it did before §8.2: no runs in, no runs out, nothing said.
     */
    const plain = makeText("t1", pt(0, 0), "ROOM 204", 2.5, "0") as TextEntity;
    const r = await edit(plain, "ROOM 205");
    expect((r.after[0] as TextEntity).content).toBe("ROOM 205");
    expect(runsOf(r.after[0])).toBeUndefined();
    expect(r.echoes).toHaveLength(0);
  });

  test("⚠⚠ and the drafter's WORDS are what they typed, in every case above", async () => {
    // The invariant that outranks all of it, asserted through the command rather
    // than through the function, because this is the path that writes the entity.
    for (const typed of ["NOT FOR CONSTRUCTION!", "N", "", "totally different"]) {
      const r = await edit(formatted([{ from: 0, to: 5, bold: true }]), typed);
      expect((r.after[0] as TextEntity).content, JSON.stringify(typed)).toBe(typed);
    }
  });
});
