import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusBar } from "./StatusBar";
import { Drawing } from "../engine/scene/drawing";

/**
 * ⛔⛔ fix/110 (2026-10-31) — the owner, a SECOND time: *"make the gear in the
 * lower right corner slightly larger its hard to read"*. The first answer
 * (2026-09-10) raised the `⚙` text glyph to 17px, and in WebKitGTK that glyph
 * MEASURED 9x8 px of ink: the monospace face draws U+2699 at about half its em,
 * so the font size was never the glyph's size. It is a drawn gear now, 16px,
 * measured 16x16 px of ink beside 9px-tall labels, in a 24px-tall button inside
 * the 26px bar (the ⚙'s button was 23).
 *
 * ⚠ Markup, not layout: jsdom has none. The ink was measured in WebKitGTK; this
 * pins what produced it — an SVG of that size and the button's box around it.
 */
const markup = () => renderToStaticMarkup(<StatusBar drawing={new Drawing("d", "Test")} />);
const gearButton = (m: string) => {
  const at = m.indexOf('aria-label="Settings"');
  expect(at, "no Settings button on the status bar").toBeGreaterThan(-1);
  const open = m.lastIndexOf("<button", at);
  return m.slice(open, m.indexOf("</button>", at));
};

describe("⛔ the status bar's settings gear is big enough to read", () => {
  it("⛔ it is a DRAWN gear of 16px, not the ⚙ text glyph whose size the font decides", () => {
    const b = gearButton(markup());
    expect(b, "the text glyph drew 9x8 px of ink at 17px").not.toContain("⚙");
    expect(b).toMatch(/<svg[^>]*width="16"[^>]*height="16"/);
  });

  it("⚠ its button keeps a hit area at least the old 24x23 and fits the 26px bar", () => {
    const b = gearButton(markup());
    const pad = /padding:3px 6px/.test(b);
    expect(pad, "16 + 2x3 padding + 2x1 border = 24 tall, 16 + 2x6 + 2 = 30 wide").toBe(true);
    expect(b).toMatch(/border:1px solid transparent/);
  });
});
