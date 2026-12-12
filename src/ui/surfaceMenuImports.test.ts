import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⛔⛔ fix/122 — a menu that can open INSIDE a docked panel or a floating window
 * must be the surface-aware `ContextMenu` from `ui/SurfaceMenu.tsx`, or it opens
 * WITHOUT the panel's / window's rows after its own — the owner's ruling, *"the
 * existing right click options should show above the new"*, broken silently for
 * that one menu. (The plain widget in `ui/common` stays the plain widget: it has
 * a Redline counterpart and imports nothing outside `ui/common`.)
 *
 * The files are every panel body (`ui/panels/`) and every window's contents. A
 * file that renders `<ContextMenu` there and imports it from `common/ContextMenu`
 * fails. Read with comments stripped (`strip-comments-before-scanning-source`).
 */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Not inside any frame: the rail is beside the panels, not in one. */
const OUTSIDE_EVERY_FRAME = new Set(["src/ui/panels/ActivityBar.tsx"]);

const WINDOW_CONTENTS = [
  "src/ui/View3D.tsx",
  "src/ui/GraphPane.tsx",
  "src/ui/GraphRail.tsx",
  "src/ui/GraphToolbar.tsx",
  "src/ui/GraphCodeTab.tsx",
  "src/ui/PublishWindow.tsx",
];

describe("⛔ menus inside a panel or a window are the surface-aware ContextMenu", () => {
  it("every one imports ContextMenu from SurfaceMenu", () => {
    const files = [
      ...(readdirSync("src/ui/panels") as string[])
        .filter((n: string) => /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n))
        .map((n: string) => `src/ui/panels/${n}`),
      ...WINDOW_CONTENTS,
    ].filter((f) => !OUTSIDE_EVERY_FRAME.has(f));
    const renders: string[] = [];
    const wrong: string[] = [];
    for (const f of files) {
      const src = strip(readFileSync(f, "utf8") as string);
      if (!/<ContextMenu\b/.test(src)) continue;
      renders.push(f);
      const fromSurface = /import\s*\{[^}]*\bContextMenu\b[^}]*\}\s*from\s*"[./]*SurfaceMenu"/.test(src);
      if (!fromSurface) wrong.push(f);
    }
    // The instrument found the menus it judges (Layers, the panel menu, Materials,
    // Parameters, Sheet, the frame itself, the 3D view's override menu).
    expect(renders.length).toBeGreaterThanOrEqual(7);
    expect(wrong).toEqual([]);
  });
});
