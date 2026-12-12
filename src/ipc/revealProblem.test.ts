import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { readFileSync } from "node:fs";
import { revealProblem } from "./commands";
import { t } from "../i18n/t";

/**
 * ⛔ **Show in Folder on a system without `xdg-open`** said the OS's `No such
 * file or directory (os error 2)`. xdg-utils is only RECOMMENDED by the `.deb`
 * and `.rpm` (clean-install test, 2026-10-19), so a minimal system lacks it.
 */
describe("⛔ a missing xdg-open is said in a sentence", () => {
  it("⛔ the prefix Rust answers with becomes the sentence, carrying the folder", () => {
    const said = revealProblem("reveal-tool-missing:/home/me/plans");
    expect(said).toBe(t("tab.refuse.revealNeedsXdgOpen", { folder: "/home/me/plans" }));
    expect(said).toContain("xdg-utils");
    expect(said).toContain("/home/me/plans");
  });

  it("⚠ any other refusal keeps Rust's own words", () => {
    expect(revealProblem("there is no file at /x.amdr")).toBe("there is no file at /x.amdr");
  });

  /**
   * ⚠ The prefix is a string on both sides of the IPC seam, which no compiler
   * holds together, so this reads Rust's constant out of its source.
   */
  it("⚠ the prefix is the one Rust writes", () => {
    const rust = readFileSync("src-tauri/src/commands/mod.rs", "utf8") as string;
    const m = /pub const REVEAL_TOOL_MISSING: &str = "([^"]+)";/.exec(rust);
    expect(m, "REVEAL_TOOL_MISSING is gone from commands/mod.rs").not.toBeNull();
    expect(revealProblem(`${m![1]}/f`)).toBe(t("tab.refuse.revealNeedsXdgOpen", { folder: "/f" }));
  });
});
