/**
 * A DXF's TEXT ENCODING, and nothing else — split out of `dxfBinary.ts` (0.6.7)
 * so `ipc/commands.ts`'s `readTextFile` can decode a DXF the way IMPORT does
 * without importing the whole reader.
 */

/**
 * ⛔⛔ **DXF's CARET NOTATION, decoded** (0.6.7) — the one decoder for every
 * text a DXF stores: TEXT, MTEXT, ATTDEF and ATTRIB values, a DIMENSION's
 * user text, a MULTILEADER's note.
 *
 * A DXF line cannot hold a control character, so the format writes one as `^`
 * and the character 64 above it: `^I` a tab, `^J` a line feed, `^M` a carriage
 * return, `^@` … `^_` the rest — `^^` among them, ASCII 30. A literal caret is
 * `^ ` (caret, space). A DWG stores the characters themselves, which is what
 * `dwgImport` has always returned, so a tab in a note came in as a tab from the
 * DWG and as `^I` from its DXF twin (measured: the contact block's
 * `email^I…` and the general notes' `1.^IALL STEEL…`).
 *
 * ⚠ ezdxf 1.4.4's `caret_decode` is the oracle, with one deliberate
 * difference: it maps EVERY `^x`, by `(code − 64) mod 126`, and so turns a
 * caret no writer encoded — `^a` in a hand-typed file — into `!`. Only the
 * pairs the format defines are decoded here; anything else is left as written.
 * ⚠ Decoded AFTER a long MTEXT's chunks are joined (`dxfRecordText`): a
 * writer never splits a pair, but a decoder run per chunk would be wrong if
 * one did.
 */
export function dxfCaretDecode(text: string): string {
  if (!text.includes("^")) return text;
  return text.replace(/\^([\x40-\x5f ])/g, (_, c: string) => (c === " " ? "^" : String.fromCharCode(c.charCodeAt(0) - 64)));
}

/**
 * ⛔ The writer's half of {@link dxfCaretDecode} (0.6.7): a control character
 * as its caret pair, a caret as `^ `. ⚠ Without it a Draft text holding a
 * caret — `2^ 3`, `x^Iy` — would read back, through Draft's own decoder, as
 * something else, and a tab went into the file raw.
 */
export function dxfCaretEncode(text: string): string {
  return text.replace(/[\x00-\x1f^]/g, (c) => (c === "^" ? "^ " : `^${String.fromCharCode(c.charCodeAt(0) + 64)}`));
}

/**
 * ⛔ **The longest string one DXF line may hold** — ezdxf 1.4.4's `MAX_STR_LEN`
 * (255, R12) and `EXT_MAX_STR_LEN` (2049, R2000+), both "without line
 * endings", from the format reference. A TEXT has no continuation group, so
 * this is the most one TEXT can say.
 */
export const DXF_MAX_STRING = { r12: 255, r2000: 2049 } as const;

/**
 * One line of a TEXT as the lines a DXF TEXT can hold — each at most `limit`
 * characters ONCE caret-encoded (`dxfCaretEncode`), broken at spaces where it
 * can be and inside a word only where a word alone is longer than that.
 * ⚠ The spaces a break falls on are dropped: they are the gap between two
 * lines, as a wrap's are. `[line]` when it already fits.
 */
export function dxfTextLines(line: string, limit: number): string[] {
  const fits = (s: string) => dxfCaretEncode(s).length <= limit;
  if (fits(line)) return [line];
  const out: string[] = [];
  let current = "";
  const push = () => {
    if (current) out.push(current);
    current = "";
  };
  for (const word of line.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (fits(next)) {
      current = next;
      continue;
    }
    push();
    let rest = word;
    while (!fits(rest)) {
      let k = rest.length;
      while (k > 1 && !fits(rest.slice(0, k))) k--;
      out.push(rest.slice(0, k));
      rest = rest.slice(k);
    }
    current = rest;
  }
  push();
  return out;
}

/**
 * An MTEXT's (already caret-ENCODED) text as DXF's group-3 chunks and the
 * group-1 remainder, at most 250 characters each — ⚠ never parting a caret
 * pair, as ezdxf's `split_mtext_string` does not: a reader that decodes chunk
 * by chunk would otherwise see a lone `^`.
 */
export function dxfMTextChunks(encoded: string): { chunks: string[]; last: string } {
  const chunks: string[] = [];
  let at = 0;
  while (encoded.length - at > 250) {
    let end = at + 250;
    // Where does the pair that holds `end - 1` start? Walk the pairs from `at`.
    let k = at;
    while (k < end - 1) k += encoded[k] === "^" ? 2 : 1;
    if (k === end - 1 && encoded[k] === "^") end -= 1;
    chunks.push(encoded.slice(at, end));
    at = end;
  }
  return { chunks, last: encoded.slice(at) };
}

/**
 * ⚠⚠ **What `$DWGCODEPAGE` names, for the files that predate UTF-8.**
 *
 * A pre-R2007 DXF states its code page, and assuming `ANSI_1252` for all of
 * them is wrong for every drawing that is not Western European: a Cyrillic
 * title block stored as `ANSI_1251` decoded as cp1252 produces confident
 * nonsense in every layer name and every note, with nothing reporting a fault.
 * The values are the WHATWG labels `TextDecoder` already knows, so the table is
 * a translation of the DXF spelling and not an implementation of anything.
 */
export const CODE_PAGES: Readonly<Record<string, string>> = {
  "874": "windows-874",
  "932": "shift_jis",
  "936": "gbk",
  "949": "euc-kr",
  "950": "big5",
  "1250": "windows-1250",
  "1251": "windows-1251",
  "1252": "windows-1252",
  "1253": "windows-1253",
  "1254": "windows-1254",
  "1255": "windows-1255",
  "1256": "windows-1256",
  "1257": "windows-1257",
  "1258": "windows-1258",
};

/**
 * ⛔⛔ **A TEXT DXF's encoding — `decoderFor`'s rule, for the line-pair form.**
 *
 * R2007 (`AC1021`) and later are UTF-8; before it, the code page
 * `$DWGCODEPAGE` names, `windows-1252` when it names none Draft knows.
 * `fatal` says whether a byte that is not of that encoding is a refusal:
 * only UTF-8 can be malformed, and a single-byte code page decodes every byte.
 *
 * ⚠⚠ **Until 0.6.7 the text path decoded EVERY file as strict UTF-8**, so an
 * R2000 DXF holding one `±`, `°` or `é` — byte `0xB1`, `0xB0`, `0xE9` in
 * cp1252 — was refused whole, with the engine's own words: *"Could not read
 * … : Type error"* in WebKitGTK. ezdxf writes exactly such files, and its
 * DIMSTYLE fixture's tolerance text found it. The binary reader had read the
 * code page all along; the text one never asked.
 *
 * ⚠ A file with NO `$ACADVER` says nothing about its era: it is read as UTF-8
 * and REFUSED when it is not — `dxfBinary.test.ts`'s rule that bytes Draft
 * cannot place are not decoded leniently into a drawing (`decodeTextDxf`).
 */
export function textDxfEncoding(bytes: Uint8Array): { encoding: string; fatal: boolean; stated: boolean } {
  // ⚠ The header's first variables, as ASCII: every name and version is.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 16384));
  const version = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(head)?.[1] ?? null;
  if (version === null) return { encoding: "utf-8", fatal: true, stated: false };
  if (version >= "AC1021") return { encoding: "utf-8", fatal: true, stated: true };
  const page = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/.exec(head)?.[1] ?? "";
  const digits = /(\d{3,4})$/.exec(page);
  return { encoding: (digits && CODE_PAGES[digits[1]]) || "windows-1252", fatal: false, stated: true };
}

/**
 * A text DXF's bytes as its text, by `textDxfEncoding`'s rule — or why not:
 * `notUtf8` for an R2007+ file whose bytes are not the UTF-8 it must be,
 * `unknown` for one that states no version and is not UTF-8. ⚠ Throws nothing:
 * an engine's `TypeError` is not a sentence a drafter can read.
 */
export function decodeTextDxf(bytes: Uint8Array): { text: string } | { refused: "notUtf8" | "unknown" } {
  const { encoding, fatal, stated } = textDxfEncoding(bytes);
  try {
    return { text: new TextDecoder(encoding, { fatal }).decode(bytes) };
  } catch {
    if (encoding === "utf-8") return { refused: stated ? "notUtf8" : "unknown" };
    // ⚠ A legacy code page this runtime lacks: Latin-1 agrees with cp1252 everywhere
    // but 0x80–0x9F — `decoderFor`'s fallback, and better than failing the import.
    return { text: new TextDecoder("latin1").decode(bytes) };
  }
}
