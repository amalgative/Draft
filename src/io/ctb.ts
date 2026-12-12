import type { ColorPenEntry, ColorPenTable } from "../engine/scene/plotStyle";

/**
 * The format owner's colour-dependent plot style file, `.ctb` — read and
 * written (2026-10-06: import and export of `.ctb` files were requested, if
 * feasible).
 *
 * ⚠⚠ **FEASIBLE, and here is the format, checked against `ezdxf.addons.acadctb`
 * (the independent implementation this repo already uses as an oracle):**
 *
 * - 48 bytes of magic, `PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec`;
 * - three little-endian u32: the Adler-32 of the COMPRESSED body, the
 *   decompressed length, the compressed length (60 bytes in all);
 * - a zlib stream (RFC 1950) of a TEXT file, NUL-terminated, of `name=value`
 *   lines and `name{ … }` blocks. Strings open with `"` and never close.
 *
 * ⚠ **ezdxf WRITES THE HEADER WRONG ON 64-BIT LINUX**, measured 2026-10-06: it
 * packs the three numbers with Python's native `"LLL"`, which is 8 bytes each
 * there, so its own file puts the zlib stream at byte 72 and its own reader —
 * which slices at 60 — cannot open it. The reference application's files are
 * 60 bytes. This reader slices at 60 and, when that is not a zlib header, looks
 * for one in the next 32 bytes, so a file from either opens; the writer writes
 * the reference application's 60.
 *
 * ⚠ **What does not survive, said rather than dropped silently** — Draft's pen
 * has colour, screening, lineweight, linetype and "plot"; a `.ctb` pen has more:
 * - a pen's LINETYPE is an index into the reference application's fixed list of
 *   thirty ISO patterns, not a name, and Draft's linetypes are named — read as
 *   "the object's", and counted;
 * - virtual pens, dithering, per-pen greyscale, end/join/fill styles and
 *   adaptive linetype scaling have no counterpart and are counted;
 * - writing, a pen with `plot: false` or a named linetype has no `.ctb`
 *   spelling and is counted.
 */

/** The 48-byte magic every `.ctb` starts with. */
const MAGIC = "PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec";
const HEADER = 60;

/** The reference application's default lineweight table, in millimetres. Index 0 is "the object's". */
export const CTB_LINEWEIGHTS: readonly number[] = [
  0.0, 0.05, 0.09, 0.1, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.53, 0.6, 0.65,
  0.7, 0.8, 0.9, 1.0, 1.06, 1.2, 1.4, 1.58, 2.0, 2.11,
];

/** The colour a pen gives "the object's colour" — two spellings, both meaning absent. */
const OBJECT_COLOR = -1;
const OBJECT_COLOR2 = -1006632961;
/** The linetype index meaning "the object's". */
const OBJECT_LINETYPE = 31;
/** `color_type` for an explicit RGB, the high byte of a colour word. */
const COLOR_RGB = 0xc2;

/** What a read or a write could not carry, counted per kind. */
export interface CtbLosses {
  /** Pens whose ISO linetype index had no Draft name — read as the object's. */
  linetypes: number;
  /** Pens using virtual pens, dithering, greyscale, end/join/fill styles. */
  penFeatures: number;
  /** Writing: pens with `plot: false`, which a `.ctb` cannot say. */
  notPlotted: number;
}

const noLosses = (): CtbLosses => ({ linetypes: 0, penFeatures: 0, notPlotted: 0 });

/** zlib in and out through the platform's own streams — no dependency. */
async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Adler-32, as zlib computes it. */
export function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Is this byte pair a zlib header (CMF 0x78, and the FCHECK rule)? */
const isZlib = (b0: number | undefined, b1: number | undefined): boolean =>
  b0 === 0x78 && b1 !== undefined && ((b0 << 8) | b1) % 31 === 0;

/** Why these bytes are not a `.ctb` we can read, or null. */
export type CtbRefusal = "notCtb" | "namedTable" | "damaged";

type Tree = { [key: string]: string | Tree };

/** The text format: `name=value` lines and `name{ … }` blocks, as ezdxf parses it. */
export function parseCtbText(text: string): Tree {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  let at = 0;
  const block = (): Tree => {
    const out: Tree = {};
    while (at < lines.length) {
      const line = lines[at]!.trim();
      if (!line) {
        at++;
        continue;
      }
      if (line === "}" || line.endsWith("}")) {
        at++;
        return out;
      }
      if (line.endsWith("{")) {
        at++;
        out[line.slice(0, -1).trim()] = block();
        continue;
      }
      const eq = line.indexOf("=");
      at++;
      if (eq < 0) continue;
      let value = line.slice(eq + 1).trim();
      // Strings open with a quote and never close; numbers may carry a
      // parenthesised appendix (ezdxf issue #1069) that is not part of them.
      if (value.startsWith('"')) value = value.slice(1);
      else if (value.endsWith(")")) value = value.split(" ")[0]!;
      out[line.slice(0, eq).trim()] = value;
    }
    return out;
  };
  return block();
}

const num = (v: string | Tree | undefined, fallback: number): number => {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

const hex = (n: number): string => n.toString(16).padStart(2, "0");

/**
 * Read a `.ctb` into a colour pen table called `name`.
 *
 * ⚠ SPARSE: a pen that overrides nothing — the object's colour, full ink, the
 * object's weight — is not stored, which is most of every `.ctb`.
 */
export async function readCtb(
  bytes: Uint8Array,
  name: string,
): Promise<{ table: ColorPenTable; losses: CtbLosses } | { refused: CtbRefusal }> {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, MAGIC.length));
  if (!head.startsWith("PIAFILEVERSION_2.0,")) return { refused: "notCtb" };
  if (head.includes("STBVER")) return { refused: "namedTable" };
  if (!head.includes("CTBVER")) return { refused: "notCtb" };
  let start = HEADER;
  if (!isZlib(bytes[start], bytes[start + 1])) {
    start = -1;
    for (let i = MAGIC.length; i < MAGIC.length + 40 && i + 1 < bytes.length; i++) {
      if (isZlib(bytes[i], bytes[i + 1])) {
        start = i;
        break;
      }
    }
    if (start < 0) return { refused: "damaged" };
  }
  let text: string;
  try {
    const raw = await through(bytes.subarray(start), new DecompressionStream("deflate"));
    text = new TextDecoder("latin1").decode(raw).replace(/\0+$/, "");
  } catch {
    return { refused: "damaged" };
  }
  const tree = parseCtbText(text);
  const weightsTree = tree["custom_lineweight_table"];
  const weights: number[] = [...CTB_LINEWEIGHTS];
  if (weightsTree && typeof weightsTree === "object") {
    for (const [k, v] of Object.entries(weightsTree)) weights[Number(k)] = num(v, 0);
  }
  const styles = tree["plot_style"];
  if (!styles || typeof styles !== "object") return { refused: "damaged" };

  const losses = noLosses();
  const pens: ColorPenEntry[] = [];
  for (const [index, raw] of Object.entries(styles)) {
    if (typeof raw !== "object") continue;
    const aci = Number(index) + 1;
    if (!(aci >= 1 && aci <= 255)) continue;
    const pen: ColorPenEntry = { aci };
    const color = num(raw["color"], OBJECT_COLOR);
    if (color !== OBJECT_COLOR && color !== OBJECT_COLOR2) {
      const word = num(raw["mode_color"], color) >>> 0;
      pen.color = `#${hex((word >>> 16) & 0xff)}${hex((word >>> 8) & 0xff)}${hex(word & 0xff)}`;
    }
    const screen = num(raw["screen"], 100);
    if (screen < 100) pen.screening = Math.max(0, screen);
    const weight = weights[num(raw["lineweight"], 0)] ?? 0;
    if (weight > 0) pen.lineweight = weight;
    if (num(raw["linetype"], OBJECT_LINETYPE) !== OBJECT_LINETYPE) losses.linetypes++;
    const policy = num(raw["color_policy"], 1);
    const extras =
      num(raw["virtual_pen_number"], 0) !== 0 ||
      num(raw["physical_pen_number"], 0) !== 0 ||
      (policy & 2) !== 0 ||
      num(raw["end_style"], 4) !== 4 ||
      num(raw["join_style"], 5) !== 5 ||
      num(raw["fill_style"], 73) !== 73;
    if (extras) losses.penFeatures++;
    if (Object.keys(pen).length > 1) pens.push(pen);
  }
  pens.sort((a, b) => a.aci - b.aci);
  const description = typeof tree["description"] === "string" ? tree["description"] : "";
  return {
    table: { kind: "color", name, ...(description ? { description } : {}), pens },
    losses,
  };
}

/** The colour word a `.ctb` stores for `#rrggbb`: `color_type` in the high byte, as a signed int. */
function colorWord(color: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  const rgb = m ? parseInt(m[1]!, 16) : 0;
  return (((COLOR_RGB << 24) | rgb) >>> 0) - 0x100000000;
}

/** Write a colour pen table as a `.ctb` — every one of the 255 pens. */
export async function writeCtb(table: ColorPenTable): Promise<{ bytes: Uint8Array; losses: CtbLosses }> {
  const losses = noLosses();
  const weights = [...CTB_LINEWEIGHTS];
  const weightIndex = (mm: number): number => {
    const at = weights.findIndex((w) => Math.abs(w - mm) < 1e-9);
    if (at > 0) return at;
    weights.push(mm);
    return weights.length - 1;
  };
  const byAci = new Map(table.pens.map((p) => [p.aci, p]));
  const lines: string[] = [
    `description="${table.description ?? ""}`,
    "aci_table_available=TRUE",
    "scale_factor=1.0",
    "apply_factor=FALSE",
    "custom_lineweight_display_units=0",
    "aci_table{",
  ];
  for (let i = 0; i < 255; i++) lines.push(` ${i}="Color_${i + 1}`);
  lines.push("}", "plot_style{");
  for (let i = 0; i < 255; i++) {
    const pen = byAci.get(i + 1);
    if (pen?.plot === false) losses.notPlotted++;
    if (pen?.linetype !== undefined) losses.linetypes++;
    const color = pen?.color !== undefined ? colorWord(pen.color) : OBJECT_COLOR;
    lines.push(
      ` ${i}{`,
      `  name="Color_${i + 1}`,
      `  localized_name="Color_${i + 1}`,
      `  description="`,
      `  color=${color}`,
      ...(color !== OBJECT_COLOR ? [`  mode_color=${color}`] : []),
      "  color_policy=1",
      "  physical_pen_number=0",
      "  virtual_pen_number=0",
      `  screen=${Math.round(pen?.screening ?? 100)}`,
      "  linepattern_size=0.5",
      `  linetype=${OBJECT_LINETYPE}`,
      "  adaptive_linetype=TRUE",
      `  lineweight=${pen?.lineweight !== undefined && pen.lineweight > 0 ? weightIndex(pen.lineweight) : 0}`,
      "  fill_style=73",
      "  end_style=4",
      "  join_style=5",
      " }",
    );
  }
  lines.push("}", "custom_lineweight_table{");
  weights.forEach((w, i) => lines.push(` ${i}=${w.toFixed(2)}`));
  lines.push("}");
  const body = new TextEncoder().encode(`${lines.join("\n")}\n\0`);
  const compressed = await through(body, new CompressionStream("deflate"));
  const out = new Uint8Array(HEADER + compressed.length);
  out.set(new TextEncoder().encode(MAGIC), 0);
  const view = new DataView(out.buffer);
  view.setUint32(48, adler32(compressed), true);
  view.setUint32(52, body.length, true);
  view.setUint32(56, compressed.length, true);
  out.set(compressed, HEADER);
  return { bytes: out, losses };
}
