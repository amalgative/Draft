import { describe, expect, it } from "vitest";
import { parseXml } from "./svgXml";

/**
 * ⛔⛔ **THE PARSER THREW AWAY EVERY STRING IN THE FILE, AND NOTHING SAID SO.**
 *
 * `<text x="1" y="2">Hello</text>` parsed to a node with its attributes intact,
 * its `tspan` children intact, and **the word "Hello" gone** — `XmlNode` carried
 * `name`, `attrs` and `children`, and character data matched nothing in the tag
 * scanner.
 *
 * ⚠⚠ **So §13.2 — "import `<text>` as real text" — was never one case in the
 * importer.** It was blocked on the parser, and the roadmap costed it as importer
 * work. Nobody had asked the parser for text because nothing had ever needed it,
 * and an absence nothing consumes leaves no trace: the SVG suite was 136 green
 * tests over a parser that silently discarded content.
 *
 * ⚠ This is the ADDITIVE half. Nothing reads `text` yet, so these are the only
 * assertions that can see it at all.
 */
describe("⛔ parseXml keeps an element's character data", () => {
  it("⛔⛔ the string survives at all — this is the whole defect", () => {
    const n = parseXml("<svg><text x='1' y='2'>Hello</text></svg>");
    expect(n?.children[0]?.text, "the text was dropped, as it was before 2026-09-16").toBe(
      "Hello",
    );
  });

  it("⚠ entities are unescaped, like attributes already were", () => {
    const n = parseXml("<svg><text>Hello &amp; goodbye &lt;3</text></svg>");
    expect(n?.children[0]?.text).toBe("Hello & goodbye <3");
  });

  /**
   * ⛔ `a<tspan>b</tspan>c` gives the OUTER element two separate runs. Assigning
   * rather than appending would keep only `c`, and the failure would look like a
   * parser that works — one of the two words is still there.
   */
  it("⛔ two runs either side of a child are APPENDED, not overwritten", () => {
    const n = parseXml("<svg><text>a<tspan>b</tspan>c</text></svg>");
    expect(n?.children[0]?.text, "the first run was erased by the second").toBe("ac");
    expect(n?.children[0]?.children[0]?.text, "the child lost its own text").toBe("b");
  });

  /**
   * ⚠⚠ NOT trimmed. `xml:space="preserve"` is a real SVG attribute and the space
   * between two words is content. Trimming in the parser decides for every
   * consumer; the importer trims what it knows is layout whitespace.
   */
  it("⚠ whitespace is preserved — trimming is the consumer's decision", () => {
    const n = parseXml("<svg><text> two  words </text></svg>");
    expect(n?.children[0]?.text).toBe(" two  words ");
  });

  it("⚠ an element with no character data carries none", () => {
    const n = parseXml("<svg><rect width='2' height='3'/></svg>");
    expect(n?.children[0]?.text, "a geometry-only file should gain nothing").toBeUndefined();
  });

  /**
   * ⛔⛔ **THE REGRESSION THIS CHANGE COULD ACTUALLY CAUSE.** The addition tracks a
   * cursor through the same scan that finds tags, so a mistake there breaks
   * ELEMENT parsing, not text parsing — and that would take every SVG import with
   * it. These assert the structure the change had no business touching.
   */
  it("⛔⛔ elements, attributes and nesting are untouched", () => {
    const n = parseXml(
      "<svg width='100'><g transform='translate(1 2)'><rect x='3' y='4'/><circle r='5'/></g></svg>",
    );
    expect(n?.name).toBe("svg");
    expect(n?.attrs.width).toBe("100");
    const g = n?.children[0];
    expect(g?.name).toBe("g");
    expect(g?.attrs.transform).toBe("translate(1 2)");
    expect(g?.children.map((c) => c.name)).toEqual(["rect", "circle"]);
    expect(g?.children[0]?.attrs).toEqual({ x: "3", y: "4" });
  });

  it("⚠ comments and CDATA are still stripped before the scan", () => {
    const n = parseXml("<svg><!-- gone --><rect x='1'/><![CDATA[also gone]]></svg>");
    expect(n?.children.map((c) => c.name)).toEqual(["rect"]);
  });

  /** ⚠ A self-closing root still parses, and text before the first child is the root's. */
  it("⚠ text belongs to the element that is OPEN, not to the next one", () => {
    const n = parseXml("<svg>before<rect x='1'/>after</svg>");
    expect(n?.text).toBe("beforeafter");
    expect(n?.children[0]?.text).toBeUndefined();
  });
});
