import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { fileURLToPath } from "node:url";
import { THEME_PRESETS, THEME_TOKENS, resolveTheme, type ThemeColors } from "./themes";
import { useSettingsStore } from "../state/settingsStore";
import { mergeSettings } from "../state/settingsPersistence";
import { registry } from "../commands/registry";
import { gripColorCommand } from "../commands/settings/gripColorCommand";

/**
 * ⚠⚠ Grip colours are their own tokens — owner-approved 2026-09-28.
 *
 * Before this the theme carried a `grip` token labelled "Grab point outline"
 * that NOTHING READ: `DrawingView` built its grip colours from `--accent` and
 * `--danger`, in two copies, so the setting was dead and every grip followed
 * the accent. These pin the three halves of the fix: the token map, the
 * defaults (which must equal the look that shipped), and the SWEEP — a grip
 * colour picked from the accent or danger anywhere in a draw path.
 */

describe("the grip tokens exist and map to their own CSS variables", () => {
  const byKey = new Map(THEME_TOKENS.map((t) => [t.key, t]));

  it("grip → --grip, gripHot → --grip-hot, gripHover → --grip-hover", () => {
    expect(byKey.get("grip")?.cssVar).toBe("--grip");
    expect(byKey.get("gripHot")?.cssVar).toBe("--grip-hot");
    expect(byKey.get("gripHover")?.cssVar).toBe("--grip-hover");
  });

  it("⚠ no label says OUTLINE for a grip the renderer FILLS", () => {
    expect(byKey.get("grip")?.label).toBe("Grab point");
    expect(byKey.get("gripHot")?.label).toBe("Grab point (active)");
    // The hover state IS an outline, and says so.
    expect(byKey.get("gripHover")?.label).toBe("Grab point (hover outline)");
  });

  it("no two tokens share a CSS variable", () => {
    const vars = THEME_TOKENS.map((t) => t.cssVar);
    expect(new Set(vars).size).toBe(vars.length);
  });
});

describe("⚠⚠ the defaults are TODAY'S LOOK, in every preset", () => {
  /**
   * The grip was painted in the accent and the hot grip (and the hover ring) in
   * danger. Splitting them must change nothing until someone edits one, so each
   * preset's grip tokens equal the colours that painted it before.
   */
  for (const [name, p] of Object.entries(THEME_PRESETS) as [string, ThemeColors][]) {
    it(`${name}: grip = accent, gripHot = gripHover = danger`, () => {
      expect(p.grip).toBe(p.accent);
      expect(p.gripHot).toBe(p.danger);
      expect(p.gripHover).toBe(p.danger);
    });
  }

  it("covers every shipped preset — dark, light and oled", () => {
    expect(Object.keys(THEME_PRESETS).sort()).toEqual(["dark", "light", "oled"]);
  });

  it("grip settings ship EMPTY, deferring to the theme", () => {
    const d = useSettingsStore.getState().drafting;
    expect(d.gripColor).toBe("");
    expect(d.gripHotColor).toBe("");
    expect(d.gripHoverColor).toBe("");
  });
});

describe("a custom theme saved BEFORE the grip keys still loads", () => {
  it("an override set with no gripHot/gripHover fills them from the preset", () => {
    // What a settings file written before 2026-09-28 holds: overrides that name
    // `grip` (the dead token) and the accent, and never heard of gripHot.
    const old = { preset: "dark" as const, colors: { accent: "#123456", grip: "#abcdef" } };
    const r = resolveTheme(old);
    expect(r.gripHot).toBe(THEME_PRESETS.dark.gripHot);
    expect(r.gripHover).toBe(THEME_PRESETS.dark.gripHover);
    expect(r.grip).toBe("#abcdef");
    // ⚠ And a recoloured ACCENT does not drag the grip with it any more.
    expect(r.accent).toBe("#123456");
    for (const { key } of THEME_TOKENS) expect(typeof r[key], key).toBe("string");
  });

  it("a stored theme with no colours at all is the preset", () => {
    expect(resolveTheme({ preset: "light" })).toEqual(THEME_PRESETS.light);
  });

  it("a settings.json written before the grip settings loads them as FOLLOW THE THEME", () => {
    const defaults = useSettingsStore.getState().drafting;
    const merged = mergeSettings(defaults, { snapMarkerColor: "#ffd24a", gridSpacing: 5 });
    expect(merged.gridSpacing).toBe(5);
    expect([merged.gripColor, merged.gripHotColor, merged.gripHoverColor]).toEqual(["", "", ""]);
  });
});

describe("GRIPCOLOR is registered", () => {
  it("resolves by the names a drafter would type", () => {
    for (const alias of ["gripcolor", "gripcolour"])
      expect(registry.resolve(alias)?.id, alias).toBe(gripColorCommand.id);
  });
});

/**
 * ⚠⚠ **THE SWEEP.** The bug was never the token list — it was a draw path that
 * picked a grip colour from somewhere else. Every `grip:` / `gripHot:` /
 * `gripHover:` assignment in non-test source must go through `gripColors()` or
 * be a literal palette (the thumbnail, which draws no grips).
 */
describe("no draw path colours a grip from the accent or danger", () => {
  const SRC = new URL("../", import.meta.url);
  const files: string[] = [];
  const walk = (dir: URL) => {
    for (const n of readdirSync(dir) as string[]) {
      const u = new URL(n, dir);
      if (statSync(u).isDirectory()) walk(new URL(`${n}/`, dir));
      else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(fileURLToPath(u));
    }
  };
  walk(SRC);

  it("found the source tree", () => {
    expect(files.some((f) => f.endsWith("ui/DrawingView.tsx"))).toBe(true);
  });

  it("every grip-colour assignment reads a grip token", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8") as string;
      text.split("\n").forEach((line, i) => {
        if (!/\bgrip(Hot|Hover)?\s*:\s*cssVar\(/.test(line)) return;
        if (/cssVar\("--grip(-hot|-hover)?"/.test(line)) return;
        offenders.push(`${f.replace(fileURLToPath(SRC), "")}:${i + 1}: ${line.trim()}`);
      });
      // A colour resolver naming the accent or danger for a grip, in any form.
      text.split("\n").forEach((line, i) => {
        if (/grip/i.test(line) && /cssVar\("--(accent|danger)"/.test(line))
          offenders.push(`${f.replace(fileURLToPath(SRC), "")}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders, "a grip painted from the accent/danger, not its own token").toEqual([]);
  });

  it("DrawingView takes its grip colours from the one resolver, in both paint layers", () => {
    const dv = readFileSync(new URL("../ui/DrawingView.tsx", import.meta.url), "utf8") as string;
    expect(dv.match(/\.\.\.gripColors\(\)/g)?.length).toBe(2);
    const resolver = readFileSync(new URL("../ui/gripColors.ts", import.meta.url), "utf8") as string;
    expect(resolver).toContain('cssVar("--grip",');
    expect(resolver).toContain('cssVar("--grip-hot",');
    expect(resolver).toContain('cssVar("--grip-hover",');
  });
});
