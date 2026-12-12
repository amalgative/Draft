import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * ⛔⛔ THE PROPERTIES BAR'S LAYOUT.
 *
 * **2026-10-07 — §11.6c's quick bar, ALWAYS TWO ROWS** (chosen over
 * growing from one row to two, so that the UI never jumps). Until then a
 * horizontal bar WRAPPED (2026-09-29: at 1440px the one-row bar had shrunk every
 * dropdown to `Sti`, `By`, `Le`), which kept the controls readable and made the
 * bar's height depend on the window width AND on what was selected. Now the
 * height is a constant and what does not fit row 2 goes into its `»` flyout.
 *
 * ⚠ Read from the stylesheet because jsdom has no layout (`rendered-dom-gate.md`,
 * gate B). The height these declarations produce was MEASURED in WebKitGTK —
 * the engine Draft ships — at 52px across idle, TEXT running, a mixed selection
 * and Show all, at 700, 1000 and 1600px wide (spec.md §11.6c). This pins the
 * declarations that produced it. In `tools/` for `node:fs`, as
 * `selectShrinks.test.ts` explains.
 */
const css = readFileSync("src/theme/tokens.css", "utf8");
const ruleAt = (selector: string): number => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThan(-1);
  return at;
};
const rule = (selector: string): string => {
  const at = ruleAt(selector);
  return css.slice(at, css.indexOf("}", at));
};
/** `calc(Npx * var(--ui-scale))` → N. */
const px = (decl: string): number => {
  const m = /calc\((\d+(?:\.\d+)?)px \* var\(--ui-scale\)\)/.exec(decl);
  expect(m, `not a scaled px value: ${decl}`).not.toBeNull();
  return Number(m![1]);
};
const decl = (r: string, prop: string): string => {
  const m = new RegExp(`(?:^|[\\s;{])${prop}:\\s*([^;]+);`).exec(r);
  expect(m, `no ${prop} in ${r.slice(0, 60)}`).not.toBeNull();
  return m![1].trim();
};

describe("⛔⛔ a horizontal bar is ONE ROW of one fixed height (two until fix/109)", () => {
  const bar = rule(".propbar:not(.propbar-vertical)");
  const rowRule = rule(".propbar:not(.propbar-vertical) .propbar-row");

  it("⛔ the bar stacks its two rows and NEVER wraps", () => {
    expect(bar).toMatch(/flex-direction:\s*column/);
    expect(bar).toMatch(/flex-wrap:\s*nowrap/);
    expect(bar, "`height: auto` is the growing bar that was ruled out").not.toMatch(/height:\s*auto/);
    expect(bar).not.toMatch(/flex-wrap:\s*wrap/);
  });

  it("⛔ each row is a fixed height that neither wraps nor grows — it CLIPS", () => {
    expect(decl(rowRule, "height")).toBe("var(--propbar-row-h)");
    expect(rowRule).toMatch(/flex:\s*0 0 var\(--propbar-row-h\)/);
    expect(rowRule).toMatch(/flex-wrap:\s*nowrap/);
    expect(rowRule).toMatch(/overflow:\s*hidden/);
  });

  /**
   * ⛔⛔ **The arithmetic, so the stated height and the row cannot drift apart**:
   * padding + row + padding, plus the 1px dock border. ⚠ ONE row since fix/109
   * (2026-10-31, the owner: *"there shouldnt be two"*); it was two rows and
   * 52px. 27px MEASURED in WebKitGTK on the real component and stylesheet, idle,
   * TEXT running, a dimension selected and Show all, at 760, 1000 and 1400px.
   */
  it("⛔⛔ the bar's height is exactly ONE row and its padding — 27px at scale 1", () => {
    const rowH = px(decl(rule(".propbar"), "--propbar-row-h"));
    // ⚠ The FIRST scaled value is the vertical padding; the horizontal is 8px.
    const padY = px(decl(bar, "padding"));
    const h = /calc\(var\(--propbar-row-h\) \+ (\d+)px \* var\(--ui-scale\) \+ (\d+)px\)/.exec(decl(bar, "height"));
    expect(h, "the bar's height is no longer written as one row plus a constant").not.toBeNull();
    expect(Number(h![1]), "the constant must be both paddings").toBe(2 * padY);
    const border = Number(h![2]);
    expect(rowH + 2 * padY + border, "the measured WebKitGTK height").toBe(27);
  });

  it("⚠ a row is tall enough for the tallest control in it — the 18px Toggle track", () => {
    expect(px(decl(rule(".propbar"), "--propbar-row-h"))).toBeGreaterThanOrEqual(18);
  });

  it("⛔ row 2's units do NOT shrink — a control that will not fit moves to », whole", () => {
    expect(rule(".propbar-unit")).toMatch(/flex:\s*0 0 auto/);
    expect(rule(".propbar-fit")).toMatch(/overflow:\s*hidden/);
  });

  /**
   * ⛔ MEASURED in WebKitGTK: inside a row wrapper a dropdown's flex-BASIS no
   * longer decides its width, and "Layer: 0" drew a 27px dropdown. Each
   * horizontal control carries a WIDTH equal to its basis.
   */
  it("⛔ every horizontal dropdown's width equals its flex-basis", () => {
    const basis = (sel: string) => /flex:\s*0 1 (calc\(\d+px \* var\(--ui-scale\)\))/.exec(rule(sel))?.[1];
    for (const [shape, width] of [
      [".propbar-sel", ".propbar:not(.propbar-vertical) .propbar-sel"],
      [".propbar-sel.propbar-font", ".propbar:not(.propbar-vertical) .propbar-sel.propbar-font"],
      [".propbar-sel.propbar-dimunits", ".propbar:not(.propbar-vertical) .propbar-sel.propbar-dimunits"],
      [".propbar-input", ".propbar:not(.propbar-vertical) .propbar-input"],
    ]) {
      expect(basis(shape), `${shape} has no basis`).toBeDefined();
      expect(decl(rule(width), "width"), `${width} must be as wide as its basis`).toBe(basis(shape));
    }
  });

  /** ⚠ The flyout carries `.propbar` and ties the bar's selector on specificity. */
  it("⚠ the flyout's rule comes AFTER the bar's, so it wins the tie", () => {
    expect(ruleAt(".propbar.propbar-flyout")).toBeGreaterThan(ruleAt(".propbar:not(.propbar-vertical)"));
    expect(rule(".propbar.propbar-flyout")).toMatch(/position:\s*fixed/);
    expect(rule(".propbar.propbar-flyout")).toMatch(/height:\s*auto/);
  });
});

describe("⛔ the bar keeps its controls readable", () => {
  it("⚠ the side docks are NOT two rows — they are a scrolling column", () => {
    expect(rule(".propbar-vertical")).toMatch(/flex-direction:\s*column/);
    expect(rule(".propbar-vertical")).toMatch(/overflow-y:\s*auto/);
  });

  it("⛔ fix/098's lengths dropdown is wider than the bar's 84px — \"Feet and inches\" read \"Feet and\"", () => {
    const m = /flex:\s*0 1 calc\((\d+)px/.exec(rule(".propbar-sel.propbar-dimunits"));
    expect(m, "the lengths control lost its own basis").not.toBeNull();
    expect(Number(m![1])).toBeGreaterThan(84);
  });

  it("⛔ the font control's basis is wider than the bar's 84px", () => {
    const m = /flex:\s*0 1 calc\((\d+)px/.exec(rule(".propbar-sel.propbar-font"));
    expect(m, "the font control lost its own basis").not.toBeNull();
    expect(Number(m![1])).toBeGreaterThan(84);
  });
});

/**
 * ⛔⛔ fix/109 (2026-10-31) — the owner: *make the layer, text, dimension and
 * hatch toggle buttons more readable, maybe have a button around them and the
 * accent colour.* They were row-2 labels with a TRANSPARENT border, dimmed, in
 * the same style as row 1's plain labels — which is how the bar read as a
 * duplicate. `propertiesBarCurrent.test.tsx` holds the markup to `aria-pressed`;
 * this holds the stylesheet to painting it.
 */
describe("⛔⛔ the group toggles look like buttons, and ON is the accent", () => {
  const off = rule(".propbar-gtoggle");
  const on = rule('.propbar-gtoggle[aria-pressed="true"]');

  it("⛔ OFF is still a button: a 3:1 border, a fill, padding — never transparent", () => {
    expect(decl(off, "border")).toBe("1px solid var(--border-strong)");
    expect(decl(off, "background")).toBe("var(--bg-elev)");
    expect(px(decl(off, "padding").split(" ").slice(1).join(" "))).toBeGreaterThan(0);
    expect(off).not.toMatch(/transparent/);
    expect(decl(off, "color"), "full-strength text, not the dimmed label's").toBe("var(--text)");
  });

  it("⛔ ON is the accent fill with its contrasting text — the status bar's and B / I / U's", () => {
    expect(decl(on, "background")).toMatch(/^var\(--accent\b/);
    expect(decl(on, "color")).toMatch(/^var\(--accent-fg\b/);
    expect(decl(on, "border-color")).toMatch(/^var\(--accent\b/);
    expect(rule('.propbar-mark[aria-pressed="true"]'), "one look for 'lit' on this bar").toMatch(
      /background:\s*var\(--accent\b/,
    );
  });

  it("⛔ a toggle's name never ellipsises — the dropdown beside it gives way instead", () => {
    expect(decl(off, "flex")).toBe("0 0 auto");
    expect(decl(off, "white-space")).toBe("nowrap");
  });

  it("⛔ keyboard focus stays visible, and a LIT toggle's ring is not the accent it sits on", () => {
    expect(decl(rule(".propbar-gtoggle:focus-visible"), "outline")).toMatch(/^2px solid var\(--accent\b/);
    expect(decl(rule('.propbar-gtoggle[aria-pressed="true"]:focus-visible'), "outline-color")).toBe("var(--text)");
  });

  it("⚠ the old row-2 label buttons are gone from the stylesheet with their markup", () => {
    expect(css).not.toMatch(/\n\.propbar-group[ :[{]/);
  });
});

/**
 * ⛔⛔ fix/113 (2026-10-31): toolbars on one edge share a BAND side by side and
 * wrap INWARD only when they do not fit; each toolbar's buttons lie in
 * `--toolbar-lines` rows (top/bottom) or columns (sides). jsdom cannot lay this
 * out, so the declarations are pinned here; the bands and the line grids were
 * MEASURED in WebKitGTK (the fix/113 report).
 */
describe("⛔⛔ toolbar bands and lines", () => {
  it("⛔ one edge's toolbars wrap; the bottom and right wrap in REVERSE, since their inward is up and left", () => {
    expect(rule(".toolbars")).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule(".toolbars")).toMatch(/align-items:\s*flex-start/);
    // ⚠ Matched whole: `rule()` takes the FIRST `.toolbars-bottom {`, which is the shared top/bottom one.
    expect(css).toMatch(/\n\.toolbars-bottom \{\n\s*flex-wrap:\s*wrap-reverse/);
    expect(css).toMatch(/\n\.toolbars-right \{\n\s*flex-wrap:\s*wrap-reverse/);
  });

  it("⛔ along the top and bottom a ROW; down the sides a run that wraps into new COLUMNS, widening the band", () => {
    expect(css).toMatch(/\n\.toolbars-top,\n\.toolbars-bottom \{\n\s*flex-direction:\s*row/);
    // ⛔ fix/123: down the sides, a ROW in a VERTICAL writing mode — so wrapped
    //   columns widen the band instead of drawing over the drawing (measured).
    const side = css.slice(css.indexOf("\n.toolbars-left,\n.toolbars-right {"));
    const sideRule = side.slice(0, side.indexOf("}"));
    expect(sideRule).toMatch(/writing-mode:\s*vertical-lr/);
    expect(sideRule).toMatch(/flex-direction:\s*row/);
    expect(sideRule).toMatch(/max-height:\s*100%/);
    expect(css).toMatch(/\n\.toolbars-left > \.toolbar,\n\.toolbars-right > \.toolbar \{\n\s*writing-mode:\s*horizontal-tb/);
  });

  it("⛔ a toolbar's group is a grid of --toolbar-lines rows, or columns down a side", () => {
    expect(rule(".toolbar-group")).toMatch(/grid-template-rows:\s*repeat\(var\(--toolbar-lines, 1\), auto\)/);
    expect(rule(".toolbar-group")).toMatch(/grid-auto-flow:\s*column/);
    expect(rule(".toolbar-vertical .toolbar-group")).toMatch(/grid-template-columns:\s*repeat\(var\(--toolbar-lines, 1\), auto\)/);
  });
});

/**
 * ⛔⛔ fix/121 (2026-10-31): every DOCK GRIP sits the same distance from its bar's
 * leading edge — the owner: *"can you align the grab bar location of the toolbar
 * and the ribbon, and properties bar"*. Each grip's offset is its container's
 * leading padding plus its own leading margin, so that sum is pinned equal for
 * the three bars, in both orientations. MEASURED in WebKitGTK: left edges all at
 * x = 2 docked top, top edges all at y = 2 docked left (the fix/121 report).
 */
describe("⛔⛔ the three bars' dock grips line up", () => {
  const n = (v: string) => Number(/(-?\d+(?:\.\d+)?)(?:px)?/.exec(v)![1]);
  /** `padding: a b c d` / `a b c` / `a b` / `a` → [top, right, bottom, left]. */
  const sides = (v: string): number[] => {
    const p = v.split(/\s+/).map(n);
    return [p[0]!, p[1] ?? p[0]!, p[2] ?? p[0]!, p[3] ?? p[1] ?? p[0]!];
  };
  /** The first rule whose selector list STARTS with `head`. */
  const ruleFrom = (head: string): string => {
    const at = css.indexOf(`\n${head}`);
    expect(at, `no rule starting ${head}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };
  const grip = sides(decl(rule(".bar-dockgrip"), "margin"));
  const gripV = sides(decl(rule(".bar-dockgrip-vertical"), "margin"));

  it("⛔ docked TOP or BOTTOM: ribbon, properties bar and toolbar grips share one left edge", () => {
    const toolbar = sides(decl(rule(".toolbar"), "padding"))[3]! + grip[3]!;
    const ribbon =
      sides(decl(rule(".ribbon-tabs"), "padding"))[3]! +
      n(decl(rule(".ribbon-tabs > .bar-dockgrip:not(.bar-dockgrip-vertical)"), "margin-left"));
    // ⚠ The HORIZONTAL bar's own rule wins over `.propbar`'s, and its padding is
    //   `calc(1px * var(--ui-scale)) 8px` — the last token is the left and right.
    const barPad = decl(rule(".propbar:not(.propbar-vertical)"), "padding").split(/\s+/).pop()!;
    const propbar = n(barPad) + n(decl(rule(".propbar-row-main > .bar-dockgrip:not(.bar-dockgrip-vertical)"), "margin-left"));
    expect([ribbon, propbar, toolbar]).toEqual([2, 2, 2]);
  });

  it("⛔ docked to a SIDE: the three grips share one top edge", () => {
    const toolbar = sides(decl(rule(".toolbar-vertical"), "padding"))[0]! + gripV[0]!;
    const ribbonGrip = ruleFrom(".ribbon.dock-left .ribbon-tabs > .bar-dockgrip,");
    expect(ribbonGrip, "at the top of its row, not centred").toMatch(/align-self:\s*start/);
    const ribbon = sides(decl(ruleFrom(".ribbon.dock-left .ribbon-tabs,"), "padding"))[0]! + sides(decl(ribbonGrip, "margin"))[0]!;
    const propbar =
      sides(decl(rule(".propbar-vertical"), "padding"))[0]! +
      n(decl(rule(".propbar-vertical .propbar-row-main > .bar-dockgrip-vertical"), "margin-top"));
    expect([ribbon, propbar, toolbar]).toEqual([2, 2, 2]);
  });

  it("⚠ one grip: the same size and dot pattern for all three — the alignment rules move it, nothing else", () => {
    expect(decl(rule(".bar-dockgrip"), "width")).toBe("calc(10px * var(--ui-scale))");
    expect(decl(rule(".bar-dockgrip-vertical"), "height")).toBe("calc(10px * var(--ui-scale))");
    for (const sel of [
      ".ribbon-tabs > .bar-dockgrip:not(.bar-dockgrip-vertical)",
      ".propbar-row-main > .bar-dockgrip:not(.bar-dockgrip-vertical)",
      ".propbar-vertical .propbar-row-main > .bar-dockgrip-vertical",
    ])
      expect(rule(sel)).not.toMatch(/background|width|height/);
  });
});
