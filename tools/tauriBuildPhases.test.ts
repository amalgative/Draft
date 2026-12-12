import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { binaryPath, packageFileName, splitPhases } from "./tauri-build.mjs";

/**
 * ⛔⛔ **On Linux `npm run tauri:build` builds, MEASURES, then bundles** (2026-10-19),
 * so each package can declare the glibc its own binary needs — see
 * `glibcFloor.mjs`. These pin the plumbing a mis-step would make silent.
 */
describe("⛔ the two phases get the right arguments", () => {
  /**
   * ⚠ The CI build passes `--bundles appimage,deb,rpm`. Given to `tauri build
   * --no-bundle` it is ignored; NOT given to `tauri bundle`, every format in
   * `targets` would be written instead of the ones asked for.
   */
  it("⛔ --bundles goes to the bundle phase only, and cargo's arguments to the build only", () => {
    expect(splitPhases(["--bundles", "appimage,deb,rpm"])).toEqual({ build: [], bundle: ["--bundles", "appimage,deb,rpm"] });
    expect(splitPhases(["-b", "deb", "--", "--locked"])).toEqual({ build: ["--", "--locked"], bundle: ["-b", "deb"] });
  });

  it("⚠ a target, a profile and features reach BOTH, in either spelling", () => {
    const { build, bundle } = splitPhases(["--target", "x86_64-unknown-linux-gnu", "--debug", "-f=a,b"]);
    expect(build).toEqual(["--target", "x86_64-unknown-linux-gnu", "--debug", "-f=a,b"]);
    expect(bundle).toEqual(build);
  });

  it("⚠ the runner is the build's, signing and stapling the bundle's", () => {
    expect(splitPhases(["--runner", "cross", "--no-sign", "--skip-stapling"])).toEqual({
      build: ["--runner", "cross"],
      bundle: ["--no-sign", "--skip-stapling"],
    });
  });

  /**
   * ⚠ The measured binary must be the one `tauri build` wrote for THESE
   * arguments — a `--target` build leaves it one directory deeper, and measuring
   * a stale release binary beside it would declare someone else's floor.
   */
  it("⛔ the binary measured is the one these arguments built", () => {
    const at = { targetDir: "/t", binName: "amalgative-draft" };
    expect(binaryPath([], at)).toBe("/t/release/amalgative-draft");
    expect(binaryPath(["--debug"], at)).toBe("/t/debug/amalgative-draft");
    expect(binaryPath(["--target", "aarch64-unknown-linux-gnu"], at)).toBe("/t/aarch64-unknown-linux-gnu/release/amalgative-draft");
    expect(binaryPath(["--target=aarch64-unknown-linux-gnu", "-d"], at)).toBe("/t/aarch64-unknown-linux-gnu/debug/amalgative-draft");
    // ⚠ After a bare `--` the arguments are cargo's, not tauri's.
    expect(binaryPath(["--", "--target", "x"], at)).toBe("/t/release/amalgative-draft");
  });
});

describe("⛔ the .deb and .rpm file names carry no space", () => {
  const product = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).productName as string;

  it("⚠ vacuity: the product name has the space this exists for", () => {
    expect(product).toBe("Amalgative Draft");
  });

  it("⛔ the names Tauri writes become the package names, and their .sig follows", () => {
    expect(packageFileName("Amalgative Draft_0.6.6_amd64.deb", product, "amalgative-draft")).toBe("amalgative-draft_0.6.6_amd64.deb");
    expect(packageFileName("Amalgative Draft-0.6.6-1.x86_64.rpm", product, "amalgative-draft")).toBe("amalgative-draft-0.6.6-1.x86_64.rpm");
    expect(packageFileName("Amalgative Draft_0.6.6_amd64.deb.sig", product, "amalgative-draft")).toBe("amalgative-draft_0.6.6_amd64.deb.sig");
  });

  /** ⚠ The AppImage keeps its name: the update feeds are built from it. */
  it("⚠ nothing else is renamed — not the AppImage, not a stranger", () => {
    expect(packageFileName("Amalgative Draft_0.6.6_amd64.AppImage", product, "amalgative-draft")).toBeNull();
    expect(packageFileName("other_1.0_amd64.deb", product, "amalgative-draft")).toBeNull();
  });
});
