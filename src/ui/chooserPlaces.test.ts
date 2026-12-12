import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { namedPlaces } from "./chooserPlaces";
import { CATALOG } from "../i18n/catalog";
import { languageDef } from "../i18n/locales";

/**
 * ⚠⚠ **ONE of the chooser's five places is translatable and four are not**, and
 * getting that backwards is worse than leaving all five English: the sidebar
 * would read *Bureau* while the path bar and the file list both still said
 * `Desktop`.
 *
 * Rust's `user_places` puts `("Home", $HOME)` first — a pure LABEL, no such
 * directory — then appends `Desktop`, `Documents`, `Downloads`, `Pictures`,
 * which are real BASENAMES read off the disk.
 *
 * ⚠ The guard below reads `commands/mod.rs` rather than restating it. **A test
 * that hardcodes the other end of a contract is a copy of it**, and this repo
 * has already been bitten by a spec drifting from the thing it specified.
 */
const RUST = readFileSync(
  new URL("../../src-tauri/src/commands/mod.rs", import.meta.url),
  "utf8",
) as string;

describe("⚠⚠ the file chooser's places: one label, four directory names", () => {
  /**
   * ⚠⚠ **It asserts the STRUCTURE, not the spelling.** A first draft matched
   * `vec![("Home".to_string()` and so would have failed a build for renaming the
   * Rust label to *Personal* — a change `namedPlaces` is completely indifferent
   * to, since it renames by POSITION. **A guard with false positives is worse
   * than a narrow one**, and this repo has already reverted a detector for it.
   *
   * What is actually load-bearing: entry ZERO's path is `$HOME` ITSELF (so it is
   * a label with no directory behind it), and the real basenames are appended
   * AFTER it by `home.join(name)`.
   */
  it("⚠ the RUST contract still has the shape this depends on — read, not restated", () => {
    const fn = RUST.slice(RUST.indexOf("pub fn user_places"));
    const body = fn.slice(0, fn.indexOf("\n}"));
    const first = body.indexOf("vec![");
    const loop = body.indexOf("for name in");
    expect(first, "no `vec![` seed — user_places has been rewritten").toBeGreaterThan(-1);
    expect(loop, "no basename loop — user_places has been rewritten").toBeGreaterThan(-1);
    expect(
      body.slice(first, loop),
      "entry ZERO is no longer $HOME itself — it may now be a real directory, not a label",
    ).toMatch(/home\.to_string_lossy\(\)/);
    expect(loop, "the real basenames no longer come AFTER the label").toBeGreaterThan(first);
    expect(body, "the real-basename list has changed").toMatch(
      /\["Desktop", "Documents", "Downloads", "Pictures"\]/,
    );
  });

  it("⛔ renames the first place and NOTHING else", () => {
    const out = namedPlaces([
      ["Home", "/home/me"],
      ["Desktop", "/home/me/Desktop"],
      ["Documents", "/home/me/Documents"],
    ]);
    expect(out[0]).toEqual([CATALOG["chooser.home"], "/home/me"]);
    expect(out.slice(1)).toEqual([
      ["Desktop", "/home/me/Desktop"],
      ["Documents", "/home/me/Documents"],
    ]);
  });

  it("⚠ PATHS are never touched — a translated path is a broken path", () => {
    const paths = namedPlaces([
      ["Home", "/home/me"],
      ["Pictures", "/home/me/Pictures"],
    ]).map(([, p]) => p);
    expect(paths).toEqual(["/home/me", "/home/me/Pictures"]);
  });

  it("⚠ an EMPTY list survives — Rust returns one when $HOME is unset", () => {
    expect(namedPlaces([])).toEqual([]);
  });

  it("⛔ it renames by POSITION, not by matching the word `Home`", () => {
    // A drafter with a real `~/Home` folder would have it renamed by a
    // string-matching version; and the first entry is renamed whatever it says.
    const out = namedPlaces([
      ["Whatever", "/home/me"],
      ["Home", "/home/me/Home"],
    ]);
    expect(out[0]![0], "the first entry is the label, whatever Rust called it").toBe(
      CATALOG["chooser.home"],
    );
    expect(out[1], "a real ~/Home directory keeps its own name").toEqual([
      "Home",
      "/home/me/Home",
    ]);
  });

  it("⚠⚠ and the four real basenames are NOT in the catalogue — none of them", () => {
    // ⚠ The rule stated as a property. A key for `Desktop` appearing later is
    // the shape this guard exists to refuse, whoever adds it and for whatever
    // surface — the sidebar would then disagree with the path bar.
    const values = Object.values(CATALOG as Record<string, unknown>);
    for (const name of ["Desktop", "Documents", "Downloads", "Pictures"]) {
      expect(values, `${name} is a real directory basename and must stay canonical`).not.toContain(
        name,
      );
    }
  });

  it("⚠ French says `Dossier personnel`, which is what GTK's own chooser says", () => {
    const fr = languageDef("fr-FR").overlay as Record<string, string | undefined>;
    expect(fr["chooser.home"]).toBe("Dossier personnel");
  });
});
