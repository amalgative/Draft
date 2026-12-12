import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * ⛔⛔ THE RIBBON DOCKED TO A SIDE — the stylesheet's half (fix/115).
 *
 * Reported 2026-10-31 by the owner: *"when you dock the ribbon to the side its
 * menus stack strangely"*. Rendered in WebKitGTK — the engine Draft ships — on
 * the real `Ribbon` and the real `tokens.css`, at small/medium/large icons,
 * one to three columns, 720/900/1200 px, English and German, dark and light
 * (216 side-dock renders): the tab row wrapped into 2–4 ragged rows in every
 * one of them, the dock grip was 0 px wide, the collapse arrow fell to a row of
 * its own, a panel's odd last button sat between two columns, captions were cut
 * to "BOOLESCHE OPERATIO…" or, one column wide, to "CONSTRUCTI" with no ellipsis,
 * German labels ran out of their buttons and were cut by the strip's edge, and
 * the "»" was a 21px chip. And in German a long label ran into its
 * neighbours in EVERY dock, the top included.
 *
 * ⚠ Read from the stylesheet because jsdom has no layout (`rendered-dom-gate.md`,
 * gate B); the structure and the flyout arithmetic are in
 * `src/ui/ribbonSideDock.test.tsx`. ⚠ Every rule pinned here names BOTH side
 * docks and NEITHER of top or bottom; the one rule every dock shares applies
 * only to a label `Ribbon.tsx` has marked as colliding, which is what kept the
 * top dock pixel-identical in English (measured on before/after renders, 0 px
 * different). In
 * `tools/` for `node:fs`, as `selectShrinks.test.ts` explains.
 */
/**
 * ⚠ COMMENTS STRIPPED: a rule's own comment can say "padding:" — the button's
 * does — and a declaration regex over the raw text reads the comment.
 */
const css = (readFileSync("src/theme/tokens.css", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of the rule whose selector is exactly `.ribbon.dock-left X, .ribbon.dock-right X`. */
const side = (x: string): string => {
  const head = `\n.ribbon.dock-left ${x},\n.ribbon.dock-right ${x} {`;
  const at = css.indexOf(head);
  expect(at, `no side-dock rule for ${x}`).toBeGreaterThan(-1);
  return css.slice(at + head.length, css.indexOf("}", at));
};
/** The body of a rule for ONE selector. */
const one = (selector: string): string => {
  const head = `\n${selector} {`;
  const at = css.indexOf(head);
  expect(at, `no rule for ${selector}`).toBeGreaterThan(-1);
  return css.slice(at + head.length, css.indexOf("}", at));
};
const decl = (body: string, prop: string): string | undefined =>
  new RegExp(`(?:^|[\\s;])${prop}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

describe("⛔⛔ the tabs are a VERTICAL LIST down a side, not a wrapped row", () => {
  const tabs = side(".ribbon-tabs");
  const tab = side(".ribbon-tab");

  it("⛔⛔ a grid of rows — never a wrapping flex row", () => {
    expect(decl(tabs, "display")).toBe("grid");
    expect(decl(tabs, "grid-auto-flow")).toBe("row");
    expect(tabs, "the ragged wrap that was reported").not.toMatch(/flex-wrap:\s*wrap/);
  });

  it("⛔ every tab spans the full width of the strip, one per row", () => {
    expect(decl(tab, "grid-column")).toBe("1 / -1");
    expect(decl(tab, "min-width")).toBe("0");
    // A tab narrower than its name gives way rather than the strip.
    expect(decl(tab, "text-overflow")).toBe("ellipsis");
    expect(decl(tab, "white-space")).toBe("nowrap");
  });

  it("⛔⛔ the grip and the collapse arrow share ROW ONE — the arrow no longer falls to a row of its own", () => {
    // ⚠ `.bar-dockgrip-vertical` is `width: auto`, which in the wrapping row was 0px.
    const grip = side(".ribbon-tabs > .bar-dockgrip");
    expect(decl(grip, "grid-row")).toBe("1");
    expect(decl(grip, "grid-column")).toBe("1");
    const arrow = side(".ribbon-collapse");
    expect(decl(arrow, "grid-row")).toBe("1");
    expect(decl(arrow, "grid-column")).toBe("2");
    expect(decl(tabs, "grid-template-columns"), "a column for the grip, one for the arrow").toBe(
      "minmax(0, 1fr) auto",
    );
  });

  it("⛔ the active tab is marked on the edge FACING THE DRAWING, as the top dock's underline is", () => {
    expect(decl(one(".ribbon.dock-left .ribbon-tab.active"), "border-right-color")).toMatch(/var\(--accent/);
    expect(decl(one(".ribbon.dock-right .ribbon-tab.active"), "border-left-color")).toMatch(/var\(--accent/);
    expect(decl(tab, "border-bottom"), "the top dock's underline is off down a side").toBe("0");
  });
});

describe("⛔⛔ the panels' buttons sit in `ribbonLines` COLUMNS", () => {
  it("⛔⛔ rows start at the strip's edge, so the odd last button sits in column one, not between two", () => {
    const body = side(".ribbon-panel-body");
    expect(decl(body, "flex-wrap")).toBe("wrap");
    expect(decl(body, "justify-content")).toBe("flex-start");
  });

});

describe("⛔ captions and the overflow, down a side", () => {
  it("⛔⛔ a caption WRAPS rather than being cut to an ellipsis — or, one word, to nothing at all", () => {
    const at = css.indexOf(
      "\n.ribbon.dock-left .ribbon-panel-title,\n.ribbon.dock-right .ribbon-panel-title,\n.ribbon.dock-left .ribbon-collapsed-label,\n.ribbon.dock-right .ribbon-collapsed-label {",
    );
    expect(at, "no side-dock caption rule").toBeGreaterThan(-1);
    const body = css.slice(at, css.indexOf("}", at));
    expect(decl(body, "white-space")).toBe("normal");
    expect(decl(body, "overflow-wrap")).toBe("anywhere");
    expect(body).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it("⛔ the `»` is a full-width row, ruled off like another panel", () => {
    expect(decl(side(".ribbon-overflow"), "border-top")).toMatch(/1px solid/);
    expect(decl(side(".ribbon-more"), "flex")).toBe("1 1 auto");
  });

  it("⚠ a collapsed panel is a full-width row too, its caption centred like an expanded one's", () => {
    expect(decl(side(".ribbon-collapsed-btn"), "justify-content")).toBe("center");
    expect(decl(side(".ribbon-collapsed-btn"), "flex")).toBe("1 1 auto");
  });
});

describe("⛔⛔ a label that would RUN INTO something breaks inside its button — in EVERY dock", () => {
  /**
   * ⚠ Asked for on 2026-10-31: German labels ran into their neighbours across
   * the top as well ("Konstruktionslinie" into "Strahl"; at small icons
   * "Region" and "Revisionswolke" read as one word), and down a side the
   * strip's edge cut them. `Ribbon.tsx` marks such a label `data-break`
   * (`labelsThatCollide`, held in `src/ui/ribbonSideDock.test.tsx`); this is
   * the stylesheet's half. English top-dock renders are pixel-identical before
   * and after, because NOTHING changes for an unmarked label.
   */
  it("⛔⛔ a MARKED label breaks a too-long word inside its button", () => {
    expect(decl(one(".ribbon-btn-label[data-break]"), "overflow-wrap")).toBe("anywhere");
  });

  it("⛔ an UNMARKED label is as it was — its button keeps its padding, the label its clamp and no wrap rule", () => {
    expect(decl(one(".ribbon-btn"), "padding")).toBe("5px 2px 4px");
    const label = one(".ribbon-btn-label");
    expect(decl(label, "-webkit-line-clamp")).toBe("2");
    expect(label).not.toMatch(/overflow-wrap|word-break|margin/);
  });

  it("⚠ no dock-scoped label or button rule competes with the mark", () => {
    expect(css).not.toMatch(/\.ribbon\.dock-(?:top|bottom|left|right) \.ribbon-btn-label\s*[,{]/);
    expect(css).not.toMatch(/\.ribbon\.dock-(?:top|bottom|left|right) \.ribbon-btn\s*[,{]/);
  });
});

describe("⚠ top and bottom are otherwise untouched", () => {
  it("⚠ the shared tab row is still a single unwrapped flex row", () => {
    const tabs = one(".ribbon-tabs");
    expect(decl(tabs, "display")).toBe("flex");
    expect(tabs).not.toMatch(/flex-wrap/);
  });

  it("⚠ the shared panel body still aligns its buttons to the top, unwrapped", () => {
    const body = one(".ribbon-panel-body");
    expect(decl(body, "display")).toBe("flex");
    expect(body).not.toMatch(/justify-content|flex-wrap/);
  });
});
