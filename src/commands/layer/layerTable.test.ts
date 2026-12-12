import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { layerCommand } from "./layerCommands";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * ⚠⚠ **LAYER's table lost its shape in ENGLISH, before any translation.**
 *
 * The header was one literal with typed spaces and the rows used `padEnd(15)`,
 * `padEnd(15)`, `padEnd(9)` — two places holding one set of widths. A layer that
 * is off, frozen, locked and no-plot renders `off,frozen,locked,no-plot`: 25
 * characters into a 15-wide column. `padEnd` does nothing past its width, so
 * every column to the right shifted.
 *
 * ⚠ Translation only made it certain rather than likely — *verrouillé* is ten
 * characters where *locked* is six. **The i18n slice is how it was found, not
 * what caused it.**
 */
afterEach(resetLanguageSource);

const settle = () => new Promise((r) => setTimeout(r, 0));

/** ⚠ `submitText` + `cancel`, matching `unsettable.test.ts` — the session has no
 *  `submit`, which a hand-written harness got wrong first. */
async function drive(drawing: Drawing, lines: readonly string[]): Promise<string[]> {
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const running = session.run(layerCommand);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
  return echoes;
}

/** The columns a row starts at, which is what "aligned" means here. */
const starts = (line: string): number[] => {
  const out: number[] = [];
  let inGap = true;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") inGap = true;
    else {
      if (inGap) out.push(i);
      inGap = false;
    }
  }
  return out;
};

describe("⚠⚠ the layer table stays aligned", () => {
  it("header and rows share column starts, with a long flag set", async () => {
    const drawing = new Drawing("d", "D");
    /**
     * The worst realistic case: `current` cannot also be `frozen` — LAYER
     * refuses it — so this is off + frozen + locked + no-plot on a non-current
     * layer. `off,frozen,locked,no-plot` is 25 characters, against the 15-wide
     * column the old hand-spaced table gave it.
     *
     * ⚠ `addLayer` takes a Layer and returns void. Passing it a string, as this
     * test did first, corrupts the layer list and surfaces as a TypeError
     * inside the command — which reads exactly like a bug in the code under
     * test.
     */
    drawing.addLayer({
      id: "hatch" as never,
      name: "Hatching",
      color: "#ff8800",
      lineweight: 0.25,
      linetype: "Continuous",
      on: false,
      frozen: true,
      locked: true,
      plot: false,
    } as never);
    const echoes = await drive(drawing, ["?"]);

    const table = echoes.filter((e) => /^\S/.test(e) && e.includes(" "));
    const header = table.find((e) => e.startsWith("Name"));
    expect(header, `no header echoed. echoes=${JSON.stringify(echoes.slice(0, 6))}`).toBeDefined();
    /**
     * ⚠ Bounded by the LAYER COUNT, not by "everything after the header" — the
     * prompt (*"Enter an option"*) is echoed too, and swallowing it made this
     * fail with a column-count mismatch that had nothing to do with alignment.
     */
    const body = table
      .slice(table.indexOf(header!) + 1)
      .slice(0, drawing.layers().length);
    expect(body.length, "expected one row per layer").toBe(drawing.layers().length);
    for (const row of body) {
      expect(starts(row).length, `row has wrong column count: ${row}`).toBe(
        starts(header!).length,
      );
      expect(starts(row), `misaligned: ${row}`).toEqual(starts(header!));
    }
  });

  it("⚠⚠ stays aligned in FRENCH, where every flag is a different length", async () => {
    // `verrouillé` is ten characters where `locked` is six, and `État` four
    // where `State` is five. No fixed number can be right for both languages —
    // which is why the widths are measured rather than typed.
    setLanguageSource(() => "fr-FR");
    const drawing = new Drawing("d", "D");
    const echoes = await drive(drawing, ["?"]);
    const table = echoes.filter((e) => /^\S/.test(e) && e.includes(" "));
    const header = table.find((e) => e.startsWith("Nom"));
    expect(header, `no French header. echoes=${JSON.stringify(echoes.slice(0, 4))}`).toBeDefined();
    const body = table.slice(table.indexOf(header!) + 1).slice(0, drawing.layers().length);
    for (const row of body) expect(starts(row), `misaligned: ${row}`).toEqual(starts(header!));
  });

  it("⚠ no line ends in whitespace — invisible until something diffs it", async () => {
    const echoes = await drive(new Drawing("d", "D"), ["?"]);
    for (const e of echoes) expect(e, JSON.stringify(e)).toBe(e.replace(/\s+$/, ""));
  });
});
