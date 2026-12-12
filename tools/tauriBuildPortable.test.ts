import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildEnv } from "./tauri-build.mjs";

/**
 * `npm run tauri:build` has to run on three operating systems.
 *
 * ⛔⛔ **IT WAS `NO_STRIP=true tauri build`, WHICH IS UNIX SHELL SYNTAX.** npm
 * runs scripts through `cmd.exe` on Windows, which has no `VAR=value command`
 * form, so the build died **before Rust was invoked** on a machine that was
 * otherwise ready. Measured on a Windows guest by the session preparing it,
 * rather than inferred:
 *
 *     cmd /c "NO_STRIP=true echo hello"
 *     'NO_STRIP' is not recognized as an internal or external command
 *
 * ⚠⚠ **It was obviously correct to everyone who only ran it on Linux**, which
 * is every harness in this repository. *A defect that needs a second operating
 * system to see is one a green suite cannot be evidence against.*
 *
 * ▶ A sibling app solved the same problem in Node with a `process.platform`
 * guard and crosses the boundary intact. **Only one of shell syntax and Node is
 * a language both operating systems speak.**
 */
describe("⛔ the bundle script must be runnable on Windows", () => {
  /**
   * ⚠ The regression test proper. `VAR=value cmd` in an npm script is the
   * defect; asserting its ABSENCE is what stops it coming back the next time
   * somebody needs one environment variable and a shell makes it cheap.
   */
  it("⛔⛔ no npm script uses Unix `VAR=value command` syntax", () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const unixAssign = /(^|&&\s*|\|\|\s*|;\s*)[A-Z_][A-Z0-9_]*=/;
    const offenders = Object.entries(pkg.scripts)
      .filter(([, v]) => unixAssign.test(v))
      .map(([k, v]) => `${k}: ${v}`);
    expect(offenders, "cmd.exe cannot parse these").toEqual([]);
  });

  /**
   * ⛔ The branch no harness here executes. Every test in this repository runs
   * on Linux, so `win32` and `darwin` could only ever be reasoned about — and
   * reasoning is what shipped the bug. Passing the platform in makes them real.
   */
  it("⚠⚠ NO_STRIP is set on Linux and NOWHERE else", () => {
    expect(buildEnv("linux")).toEqual({ NO_STRIP: "true" });
    expect(buildEnv("win32")).toEqual({});
    expect(buildEnv("darwin")).toEqual({});
  });

  /**
   * ⚠ `NO_STRIP` is linuxdeploy's escape hatch. Exporting it on a platform that
   * never runs linuxdeploy is not merely useless — it states a dependency that
   * is not there, which is how a reader concludes the Windows build needs it.
   */
  it("⚠ and the Linux value is the one linuxdeploy actually reads", () => {
    expect(buildEnv("linux").NO_STRIP).toBe("true");
  });
});
