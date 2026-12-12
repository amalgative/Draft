import { describe, expect, it } from "vitest";
import {
  createFile,
  deletePath,
  ensureDefaultTemplatesDir,
  hasTauri,
  isDir,
  listDir,
  makeDir,
  parentDir,
  pathExists,
  renamePath,
  userPlaces,
} from "./commands";

/**
 * ⛔⛔ **THE BROWSER FALLBACKS, TESTED — AND THE BLIND SPOT DOES NOT APPLY TO
 * THEM.**
 *
 * Two sessions independently recorded that *"`hasTauri()` code runs in neither
 * vitest nor the preview"*, and it became the reason the desktop-only census had
 * to be static. **That is true of the DESKTOP branch and false of the browser
 * one.** `hasTauri()` is `typeof window !== "undefined" && "__TAURI_INTERNALS__"
 * in window`, and vitest's default environment is node — **so `window` is
 * undefined, `hasTauri()` is false, and the browser branch is exactly what runs
 * here.**
 *
 * ⚠⚠ Half of a blind spot is not a blind spot. The census still has to be
 * static because it must see calls it cannot execute; **these fallbacks do not,
 * and nobody had noticed they were reachable.**
 *
 * ⛔⛔ **THIS FILE MUST NOT DECLARE A DOM ENVIRONMENT, AND THE SENTENCE SAYING
 * SO IS WHAT GAVE IT ONE.** The line here used to spell the environment
 * directive out, inside a sentence REFUSING it — and **vitest scans the whole
 * file for that directive**, so the refusal switched a DOM on. The premise
 * assertion below caught it on the first run: `typeof window` came back
 * `"object"` in a file whose entire subject is that it is not a browser.
 *
 * ⚠⚠ I diagnosed this trap two days ago, wrote it up, and put tripwires in the
 * two files it had already bitten. **Then I walked into it by writing a sentence
 * that declines the thing.** The mitigation has to cover refusals as well as
 * instructions, because **a scanner cannot read "no"** — and the tripwires I
 * added elsewhere assert `typeof document`, which is why they would have caught
 * it and a careful comment would not.
 *
 * ⚠ So the directive is never spelled here, only described. A DOM would define
 * `window` and satisfy the first clause of `hasTauri()`, testing the opposite of
 * what this file is for — which is exactly what it did.
 */
describe("⛔ with no Tauri, the reads answer honestly and the writes refuse", () => {
  it("⚠ the premise: this file runs where hasTauri() is false", () => {
    expect(typeof window, "a DOM environment here would invert every test below").toBe("undefined");
    expect(hasTauri()).toBe(false);
  });

  /**
   * ⛔ **Empty is an ANSWER, not a guess** — a browser has no path namespace at
   * all, so "nothing is at that path" is true rather than unknown. That is the
   * line Redline's rule turns on and the reason these do not throw.
   */
  it("⛔ the browsing reads return honest emptiness", async () => {
    await expect(listDir("/anywhere")).resolves.toEqual([]);
    await expect(userPlaces()).resolves.toEqual([]);
    await expect(pathExists("/anywhere")).resolves.toBe(false);
    await expect(isDir("/anywhere")).resolves.toBe(false);
    await expect(parentDir("/a/b")).resolves.toBeNull();
  });

  /**
   * ⛔⛔ **The writes throw, and the difference is not stylistic.** There is no
   * true answer to *"make this directory"* in a browser: returning quietly would
   * report a directory that does not exist, and **the caller has no way to tell
   * that apart from success.**
   */
  it("⛔ the writes refuse rather than pretending", async () => {
    await expect(makeDir("/a")).rejects.toThrow();
    await expect(renamePath("/a", "/b")).rejects.toThrow();
    await expect(deletePath("/a")).rejects.toThrow();
    await expect(createFile("/a")).rejects.toThrow();
    await expect(ensureDefaultTemplatesDir()).rejects.toThrow();
  });

  /**
   * ⚠ The refusal is ONE sentence from the catalogue, so wording cannot drift —
   * and it is the same sentence for all four, which is the point of
   * `desktopOnly()` taking a keyed noun rather than prose.
   */
  it("⚠ and they refuse with the SAME sentence", async () => {
    const said = await Promise.all(
      [makeDir("/a"), deletePath("/a"), createFile("/a")].map((p) =>
        p.then(() => "", (e: Error) => e.message),
      ),
    );
    expect(new Set(said).size, "four wordings of one refusal is the drift this prevents").toBe(1);
    expect(said[0], "the sentence should name what is unavailable").toMatch(/desktop app/);
  });
});
