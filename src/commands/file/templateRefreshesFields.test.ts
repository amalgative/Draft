import { describe, expect, it } from "vitest";
import { startFromTemplate } from "./templateCommands";
import { Drawing } from "../../engine/scene/drawing";
import { serialize } from "../../io/amdr";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";
import { UNRESOLVED } from "../../engine/scene/textFields";
import type { TextEntity } from "../../engine/scene/entity";
import type { TextField, TextFieldKind } from "../../engine/scene/textRuns";

/**
 * **A TEMPLATE must not hand its own name to every drawing started from it.**
 *
 * ⚠⚠ The same defect as OPEN's and arguably worse: *a template is used
 * repeatedly and by people who did not author it*, so a stale filename field
 * would propagate into every drawing made from it — **and look deliberate**,
 * because a plausible filename on a title block is not something anyone checks.
 */

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

const TEMPLATE_NAME = "Amalgative A1 titleblock.amdr";
const STALE = TEMPLATE_NAME;

const fielded = (id: string, kind: TextFieldKind): TextEntity =>
  ({
    id,
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: STALE,
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    fields: [{ kind, from: 0, to: STALE.length }] satisfies TextField[],
  }) as unknown as TextEntity;

/** A template on "disk" whose title block names the template itself. */
async function seedTemplate(): Promise<void> {
  const tpl = new Drawing("tpl", "TPL");
  tpl.add(fielded("name", "filename"));
  tpl.add(fielded("when", "date"));
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  // ⚠ A real `.amdt` since W2 (it was JSON in the localStorage slot).
  await amdrWrite(TEMPLATE_NAME, JSON.stringify(serialize(tpl)));
}

const textOf = (d: Drawing, id: string): string => (d.get(id) as unknown as TextEntity).content;

describe("starting from a template re-evaluates its fields", () => {
  /**
   * ⚠⚠ **UNRESOLVED is the CORRECT answer here, not a failure to resolve.** A
   * drawing that has never been saved genuinely has no filename, and `####` is a
   * visible marker the drafter can act on. **The template's own name would be a
   * confident wrong answer**, which is the outcome this whole seam exists to
   * prevent.
   */
  it("does NOT leave the template's own name in a filename field", async () => {
    await seedTemplate();
    const d = new Drawing("d", "D");
    const outcome = await startFromTemplate(d, TEMPLATE_NAME);
    expect(outcome.ok).toBe(true);
    expect(textOf(d, "name")).not.toBe(TEMPLATE_NAME);
    expect(textOf(d, "name")).toBe(UNRESOLVED);
  });

  /**
   * ⚠ The DATE is the template AUTHOR's, and silently re-dating it to today
   * would be this command inventing a fact about when the work was done.
   */
  it("leaves the DATE field exactly as the template author left it", async () => {
    await seedTemplate();
    const d = new Drawing("d", "D");
    await startFromTemplate(d, TEMPLATE_NAME);
    expect(textOf(d, "when")).toBe(STALE);
  });

  /**
   * §8's NAME — the ruling of 2026-09-09: **a drawing started from a template
   * is called `DrawingN`, from either door.**
   *
   * ⚠⚠ Before this, a `.amdt` handed its stored name over with its layers,
   * because `adoptFrom` carries it — so three drawings started from one office
   * template all read `Architectural (imperial)`, **each claiming to BE the
   * thing it was started from**. The `.dwt` door already read `DrawingN`,
   * because the DWG importer carries no name, so the two doors disagreed by
   * accident of FORMAT rather than by anyone's decision.
   *
   * ⚠ It is the same argument as the filename field above, one level up: a
   * drawing that has never been saved has no name of its own to inherit, and a
   * plausible wrong one is worse than a plainly provisional one.
   */
  it("⛔ does NOT take the template's own name for the drawing", async () => {
    await seedTemplate();
    const d = new Drawing("d", "Drawing7");
    await startFromTemplate(d, TEMPLATE_NAME);
    expect(d.name, "the tab claimed to BE the template").toBe("Drawing7");
  });

  /**
   * ⚠ **NOT a vacuity control, and calling it one would be an overclaim** — the
   * mutation run says so: restoring the shipped behaviour fails this line too,
   * so it cannot be the thing that proves the line above is watching anything.
   *
   * What it adds is the SPECIFIC wrong answer. The assertion above pins the
   * name to `Drawing7`, which a mutant that cleared the name to `""` would also
   * fail; this one names `TPL` — the template's own stored name, the value the
   * defect actually produced — so the failure message says *which* wrong answer
   * came back rather than only that one did.
   */
  it("⚠ and specifically does not take the template's stored name", async () => {
    await seedTemplate();
    const d = new Drawing("d", "Drawing7");
    await startFromTemplate(d, TEMPLATE_NAME);
    expect(d.name).not.toBe("TPL");
  });

  /** ⚠ Non-vacuity: the template really did carry fields into the new drawing. */
  it("actually carried the fields across", async () => {
    await seedTemplate();
    const d = new Drawing("d", "D");
    await startFromTemplate(d, TEMPLATE_NAME);
    const e = d.get("name") as unknown as TextEntity;
    expect(e.fields?.length).toBe(1);
  });
});
