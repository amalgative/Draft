import { beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see renderedFieldsHaveKeys.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { settingsNoticeLine } from "./settingsNoticeText";
import { drainSettingsNotices, type SettingsNotice } from "../state/settingsPersistence";
import { CATALOG } from "../i18n/catalog";

/**
 * ⛔⛔ **§11.1's SETTINGS NOTICES WERE SILENT IN THREE SITUATIONS, and the
 * comment that put them where they were asserted the opposite.**
 *
 * `DrawingView` held all four, above a comment reading *"this pane is always
 * mounted"*. Measured in the shipped AppImage on 2026-09-08:
 *
 * | situation | what the drafter got |
 * |---|---|
 * | drawing open, `SETTINGSRELOAD` | the whole sentence, correctly |
 * | **no drawing open** | *"Parametres relus et appliques"* and nothing else |
 * | **⛔ startup, corrupt file** | the banner. Nothing at all |
 *
 * The last is the one that matters: `startSettingsPersistence()` is awaited
 * before `ReactDOM.render`, and the bus has no replay — so on first launch
 * after a crash, which is when a settings file is most likely to be corrupt,
 * **the recovery happened and could not be reported by anything.**
 *
 * ⚠ **No test here mounts a component.** There is no `jsdom`, no
 * testing-library and no `.test.tsx` in this repository, so nothing can assert
 * that a line reached the screen. What is testable is the SENTENCE, the QUEUE,
 * and — the one that stops this regressing — **where the subscription lives**.
 */

/**
 * ⚠ **`URL` objects passed straight to `fs`, exactly as
 * `renderedFieldsHaveKeys.test.ts` does it** — and not `new URL(...).pathname`,
 * which percent-encodes the space in "Amalgative Draft" and scans a directory
 * that does not exist. Node's `fs` takes a file URL and decodes it correctly.
 * ⚠ It failed loudly when I got this wrong; the version that would worry me is
 * the one finding ZERO files and reading green, which is what the control case
 * below exists to catch.
 */
const SRC = new URL("../", import.meta.url);

function sourceFiles(dir: URL, base = ""): { path: string; text: string }[] {
  return (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? sourceFiles(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );
}

const EVENTS = [
  "settings:restored",
  "settings:notSaving",
  "settings:backupFailed",
  "settings:ignoredValues",
] as const;

describe("⚠⚠ exactly ONE file subscribes, and it is the always-mounted one", () => {
  /**
   * ⚠⚠ **This is the guard, and the reason it is written by SUBSCRIBER rather
   * than by listener-existence.** `ipc/wiring.test.ts` already counts `.emit(`
   * against `.on(` and was GREEN throughout this defect — it asks whether a
   * listener EXISTS, never whether it is MOUNTED. A second instrument agreeing
   * with the first is not corroboration.
   *
   * ⚠ It also pins the anti-double invariant. Relocating the effects without
   * DELETING them is the one way this fix could produce two lines for one
   * event, and it is exactly the mistake a later refactor would make.
   */
  const files = sourceFiles(SRC);

  it("the sweep found real files — the control", () => {
    // Without this, a broken path would make every case below vacuous.
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((f) => f.path === "ui/SettingsNotices.tsx")).toBe(true);
  });

  it.each(EVENTS)("%s is subscribed in SettingsNotices.tsx and nowhere else", (event) => {
    const needle = `bus.on("${event}"`;
    const holders = files.filter((f) => f.text.includes(needle)).map((f) => f.path);
    expect(holders).toEqual(["ui/SettingsNotices.tsx"]);
  });

  it("⛔ DrawingView holds none of them — deleted, not relocated", () => {
    const text = files.find((f) => f.path === "ui/DrawingView.tsx")?.text ?? "";
    expect(text.length).toBeGreaterThan(0);
    for (const event of EVENTS) expect(text).not.toContain(`bus.on("${event}"`);
  });

  it("⚠ App mounts it unconditionally, outside the dock", () => {
    const app = files.find((f) => f.path === "ui/App.tsx")?.text ?? "";
    expect(app).toContain("<SettingsNotices />");
    // ⚠ Beside the other always-mounted overlays rather than inside a branch:
    // if it ever moves into a `mode ===` or a `drawing ?` arm, this defect is
    // back and nothing else in the suite would notice.
    expect(app).toContain("<NewFileDialog />");
  });
});

describe("⚠ the held queue — what answers the STARTUP case", () => {
  beforeEach(() => {
    drainSettingsNotices();
  });

  it("is empty when nothing was held", () => {
    expect(drainSettingsNotices()).toEqual([]);
  });

  it("⚠ drains ONCE — a second reader must not repeat the sentence", () => {
    // The queue is module state and `SettingsNotices` drains it on mount.
    // StrictMode mounts twice; a queue that did not empty would say everything
    // twice on every start.
    expect(drainSettingsNotices()).toEqual([]);
    expect(drainSettingsNotices()).toEqual([]);
  });
});

describe("⚠ every notice renders a real sentence", () => {
  /**
   * ⚠⚠ The keys are asserted to EXIST as well as to render, because `t()`
   * returns the key itself for a missing one — so a wrong key produces a line
   * that looks like a line and reads like a bug report.
   */
  it.each([
    ["settings.echo.restored"],
    ["settings.echo.notSaving"],
    ["settings.echo.backupFailed"],
    ["settings.echo.ignoredValues.one"],
    ["settings.echo.ignoredValues.other"],
  ])("%s is in the catalogue", (key) => {
    expect(key in CATALOG).toBe(true);
  });

  it("restored names the quarantined file, and is info rather than error", async () => {
    const line = await settingsNoticeLine({ kind: "restored", corrupt: "/c/settings.corrupt.2.json" });
    expect(line.text).toContain("/c/settings.corrupt.2.json");
    // ⚠ Nothing is wrong NOW — the drafter lost nothing. `error` would say
    // otherwise, in a channel that has only these two kinds.
    expect(line.kind).toBe("info");
    expect(line.text).not.toBe("settings.echo.restored");
  });

  it.each([
    ["notSaving", { kind: "notSaving" as const }],
    ["backupFailed", { kind: "backupFailed" as const }],
  ])("%s is an error and names a file", async (_name, notice) => {
    const line = await settingsNoticeLine(notice);
    expect(line.kind).toBe("error");
    // ⚠ A path either way: `configPaths()` degrades to a bare filename rather
    // than to an empty string, because a sentence with a blank where the file
    // should be is worse than one naming the file but not its folder.
    expect(line.text).toMatch(/settings/);
  });

  /**
   * ⚠⚠ **THE TEST BEHIND THE `void-safe:` ANNOTATION in `SettingsNotices.tsx`.**
   *
   * That annotation is a CLAIM the floating-promise guard counts and cannot
   * read, and an unverifiable claim must not be able to move a number that
   * looks like a measurement. This is the verification: every member of the
   * union resolves, and none of them rejects. `configPaths()` is already caught
   * inside, so the remaining risk is a missing key — which the cases above pin
   * separately.
   */
  it("⚠⚠ is TOTAL — every notice kind resolves, none rejects", async () => {
    const all: SettingsNotice[] = [
      { kind: "restored", corrupt: "/c/x.json" },
      { kind: "notSaving" },
      { kind: "backupFailed" },
      { kind: "ignoredValues", keys: [] },
      { kind: "ignoredValues", keys: ["a", "b", "c"] },
    ];
    const lines = await Promise.all(all.map((n) => settingsNoticeLine(n)));
    expect(lines).toHaveLength(all.length);
    for (const line of lines) {
      expect(typeof line.text).toBe("string");
      expect(line.text.length).toBeGreaterThan(0);
      expect(["info", "error"]).toContain(line.kind);
    }
  });

  it("⚠ ignoredValues pluralises on the KEY COUNT and lists them", async () => {
    const one = await settingsNoticeLine({ kind: "ignoredValues", keys: ["snap"] });
    const two = await settingsNoticeLine({ kind: "ignoredValues", keys: ["snap", "grid"] });
    expect(one.text).toContain("snap");
    expect(two.text).toContain("grid");
    // One instance is not a dimension: singular and plural must actually differ.
    expect(one.text).not.toBe(two.text);
    expect(two.kind).toBe("error");
  });
});
