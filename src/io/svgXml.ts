/**
 * A minimal XML reader, for §13.2's SVG import.
 *
 * ⚠ **Hand-rolled rather than `DOMParser`, and that is `plan.md` A5 rather than a
 * preference**: the engine is pure TS with zero DOM so that every geometric claim
 * is unit-testable without a browser. `DOMParser` does not exist in Node at all,
 * so an importer built on it could only be tested by standing up a DOM — which
 * is exactly the dependency A5 exists to refuse. `dxfImport.ts` parses its format
 * by hand for the same reason.
 *
 * ⚠ **It reads ONE shape of document: element tags with attributes.** No
 * entities beyond the five XML predefines, no DTDs, no namespaced attribute
 * semantics, no CDATA. That is enough for the geometry SVG carries and is
 * deliberately not a general XML parser — a general one is a much larger thing to
 * get right, and every part of it this file does not have is a part that cannot
 * be wrong.
 */

export interface XmlNode {
  /** Tag name with any namespace prefix stripped: `svg:path` reads as `path`. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /**
   * The element's own CHARACTER DATA, concatenated, entities unescaped.
   *
   * ⚠⚠ **Absent until 2026-09-16, and its absence was silent.**
   * `<text>Hello</text>` parsed to a node with its `tspan` children intact and
   * **the word "Hello" gone** — so §13.2's "import `<text>` as real text" was
   * never one case in the importer, it was blocked on the parser throwing the
   * string away. Nobody had asked the parser for it because nothing needed it.
   *
   * ⚠ **NOT trimmed, deliberately.** `xml:space="preserve"` is a real SVG
   * attribute and whitespace between words is content; trimming here would
   * decide for every consumer. The importer trims what it knows is layout.
   *
   * ⚠ Set only when the element HAS character data, so a geometry-only file
   * carries none of it.
   */
  text?: string;
}

/** The five XML predefines, which are the only ones SVG geometry needs. */
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function unescape(raw: string): string {
  return raw.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (body.startsWith("#")) {
      const code = parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

/**
 * Read a document into a tree, or null when it is not one.
 *
 * ⚠ **Returns null rather than throwing or half-parsing.** An unreadable file is
 * the commonest thing an importer meets, and a partial tree is the worst of the
 * three outcomes: it produces SOME geometry, so it looks like it worked.
 */
export function parseXml(text: string): XmlNode | null {
  // Comments, processing instructions, DOCTYPEs and CDATA go first, so the tag
  // scanner below never has to know they exist.
  const src = text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/gi, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const tag = /<\s*(\/?)\s*([A-Za-z_][\w.\-:]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)\s*>/g;

  /**
   * ⚠ Where the previous tag ENDED. Everything between that and the next tag is
   * the open element's character data — the tag scanner never looked at it,
   * which is why text was silently dropped.
   */
  let after = 0;
  
  for (let m = tag.exec(src); m; m = tag.exec(src)) {
    const open = stack[stack.length - 1];
    if (open && m.index > after) {
      const chars = unescape(src.slice(after, m.index));
      // ⚠ Appended, not assigned: `a<b/>c` gives one element two runs of text,
      // and the second must not erase the first.
      if (chars) open.text = (open.text ?? "") + chars;
    }
    after = m.index + m[0].length;
  
    const [, closing, rawName, rawAttrs, selfClose] = m;
    // The NAMESPACE PREFIX is dropped: an Inkscape file writes `<svg:path>` and
    // a browser writes `<path>`, and they mean the same element. Reading the
    // local name is what makes both files one case rather than two.
    const name = rawName.includes(":") ? rawName.slice(rawName.indexOf(":") + 1) : rawName;

    if (closing) {
      // An unbalanced close is IGNORED rather than fatal: real files from real
      // editors are occasionally sloppy, and the geometry is still readable.
      const at = stack.map((n) => n.name).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      continue;
    }

    const node: XmlNode = { name, attrs: readAttrs(rawAttrs), children: [] };
    if (stack.length) stack[stack.length - 1].children.push(node);
    else if (!root) root = node;
    else return null; // two roots is not a document

    if (!selfClose) stack.push(node);
  }
  return root;
}

/** `a="1" b='2'` → `{a: "1", b: "2"}`. Bare attributes are ignored. */
function readAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const attr = /([A-Za-z_][\w.\-:]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  for (let m = attr.exec(raw); m; m = attr.exec(raw)) {
    // ⚠ The prefix is kept HERE, unlike on a tag name, because `inkscape:label`
    // and `label` are different attributes — the prefix is what says which
    // program wrote it. The SVG attributes this importer reads are unprefixed,
    // and the prefixed ones it looks for it looks for by their full name.
    out[m[1]] = unescape(m[3] ?? m[4] ?? "");
  }
  return out;
}
