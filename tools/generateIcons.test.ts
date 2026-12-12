import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { icnsPixels, markFor, SMALL_MARK_MAX_PX, THEME_COPIES } from "./generate-icons.mjs";

/**
 * Draft's icons: ALWAYS the full "AD" mark — decided 2026-10-01: the icon should
 * always be the AD. It replaces 2026-09-23's rule (the small "A" at 32 px and below).
 *
 * ⛔⛔ **What it fixed: Linux showed a purple "A" as the app's icon.** Tauri bakes
 * the FIRST `.png` in `bundle.icon` into the window icon on Linux
 * (tauri-codegen 2.6.3 `context.rs`, `find_icon`), and that was `32x32.png`,
 * which held the small mark. So it is now pinned twice: every shipped raster is
 * the full mark, and the first `.png` listed is the largest.
 */

const ICONS = resolve(__dirname, "../src-tauri/icons");

/**
 * Count white pixels in an 8-bit RGBA, non-interlaced PNG, which is what
 * `tauri icon` writes. The full mark's "A" is white; the small mark has none.
 * That is how the two were told apart by eye on 2026-09-23, made a test.
 */
function whitePixels(png: Buffer): number {
  let i = 8, w = 0, h = 0;
  const idat: Buffer[] = [];
  while (i < png.length) {
    const len = png.readUInt32BE(i);
    const type = png.toString("latin1", i + 4, i + 8);
    const body = png.subarray(i + 8, i + 8 + len);
    if (type === "IHDR") {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4);
      expect(`${body[8]}/${body[9]}/${body[12]}`, "8-bit RGBA, not interlaced").toBe("8/6/0");
    }
    if (type === "IDAT") idat.push(body);
    i += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  let white = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? cur[x - 4] : 0, b = prev[x], c = x >= 4 ? prev[x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      cur[x] = (row[x] + pred) & 0xff;
    }
    for (let x = 0; x < stride; x += 4) if (cur[x + 3] > 200 && cur[x] > 230 && cur[x + 1] > 230 && cur[x + 2] > 230) white++;
    cur.copy(prev);
  }
  return white;
}

describe("⛔ which mark a size gets", () => {
  it("⛔⛔ the full mark at every size", () => {
    expect(SMALL_MARK_MAX_PX).toBe(0);
    for (const px of [16, 24, 30, 32, 33, 48, 64, 128, 256, 1024]) expect(markFor(px), `${px} px`).toBe("full");
  });

  it("⚠ .icns chunks too, at 1x and 2x alike", () => {
    for (const t of ["is32", "il32", "ic11", "ic12", "ic10"]) expect(markFor(icnsPixels(t)!), t).toBe("full");
  });

  it("⚠ a chunk that is not an image has no size, and is copied unchanged", () => {
    expect(icnsPixels("TOC ")).toBeNull();
    expect(icnsPixels("info")).toBeNull();
  });
});

describe("⛔⛔ what actually ships is the full mark", () => {
  it("⛔ every PNG in src-tauri/icons carries the white A", () => {
    const pngs = readdirSync(ICONS).filter((f) => f.endsWith(".png"));
    expect(pngs.length, "the 17 PNGs generate-icons writes").toBe(17);
    for (const f of pngs) expect(whitePixels(readFileSync(resolve(ICONS, f))), f).toBeGreaterThan(0);
  });

  it("⛔ every .ico frame carries it too, the 16 px one included", () => {
    const buf = readFileSync(resolve(ICONS, "icon.ico"));
    for (let n = 0; n < buf.readUInt16LE(4); n++) {
      const e = 6 + 16 * n, size = buf.readUInt32LE(e + 8), off = buf.readUInt32LE(e + 12);
      expect(whitePixels(buf.subarray(off, off + size)), `${buf[e] || 256} px frame`).toBeGreaterThan(0);
    }
  });

  /**
   * ⛔⛔ **THE DEFECT ITSELF.** On Linux the window, dock and taskbar icon is the
   * FIRST `.png` in `bundle.icon`. A 32 px image there is upscaled wherever it is
   * shown large. The largest PNG goes first.
   */
  /**
   * ⚠ **256 px, and NOT the largest any more** (2026-10-19). The 512 joined the
   * list for the Linux icon theme, and it goes SECOND: Tauri decodes the first
   * PNG into raw RGBA inside the binary, so a 512 there would put a megabyte in
   * every build to draw a title-bar icon. The window icon is the same 256 px
   * image it was — `256x256.png` is a byte copy of `128x128@2x.png`.
   */
  it("⛔⛔ the first .png in bundle.icon is the 256 px one, because Linux bakes it in", () => {
    const conf = JSON.parse(readFileSync(resolve(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
    const pngs: string[] = conf.bundle.icon.filter((f: string) => f.endsWith(".png"));
    const width = (f: string) => readFileSync(resolve(__dirname, "../src-tauri", f)).readUInt32BE(16);
    expect(pngs[0]).toBe("icons/256x256.png");
    expect(width(pngs[0])).toBe(256);
    // Nothing smaller than it may come first — that was the 32 px defect.
    for (const f of pngs.slice(1)) expect(width(f) === 512 || width(f) < 256, f).toBe(true);
  });

  /**
   * ⛔⛔ **The packages filed the 256 px icon as `hicolor/256x256@2`** (clean
   * install, 2026-10-19). Tauri names the theme directory from the pixel size
   * AND the `@2x` in the FILE NAME, so `128x128@2x.png` became `256x256@2` and
   * no plain 256x256 was installed. A `@2x` file in this list is that defect.
   */
  it("⛔⛔ no @2x file in bundle.icon, and the theme gets a real 256 and 512", () => {
    const conf = JSON.parse(readFileSync(resolve(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
    const icons: string[] = conf.bundle.icon;
    expect(icons.filter((f) => f.includes("@2x"))).toEqual([]);
    expect(icons).toContain("icons/256x256.png");
    expect(icons).toContain("icons/512x512.png");
    const width = (f: string) => readFileSync(resolve(__dirname, "../src-tauri", f)).readUInt32BE(16);
    expect(width("icons/512x512.png")).toBe(512);
  });

  it("⚠ the two theme sizes are BYTE copies of the files Tauri renders", () => {
    expect(Object.keys(THEME_COPIES).sort()).toEqual(["256x256.png", "512x512.png"]);
    for (const [copy, from] of Object.entries(THEME_COPIES)) {
      expect(readFileSync(resolve(ICONS, copy)).equals(readFileSync(resolve(ICONS, from))), `${copy} = ${from}`).toBe(true);
    }
  });
});

/**
 * ⚠⚠ **THE `.ico` FRAME ENCODING, PINNED BECAUSE IT CHANGED UNANNOUNCED.**
 * `v0.6.3-beta` shipped six BMP frames and ran on Windows; the regenerated set
 * is six PNG frames, because that is what `tauri-cli` 2.11.4 writes. The tool's
 * header claimed the opposite for a day. This does not say PNG is right — it
 * says what ships, so the next change of encoding is a decision someone sees.
 */
describe("⚠ what the shipped .ico actually contains", () => {
  it("⚠ six frames, every one PNG-encoded — the first set not proven on Windows", () => {
    const buf = readFileSync(resolve(__dirname, "../src-tauri/icons/icon.ico"));
    const frames = Array.from({ length: buf.readUInt16LE(4) }, (_, i) => {
      const e = 6 + 16 * i;
      const png = buf.readUInt32BE(buf.readUInt32LE(e + 12)) === 0x89504e47;
      return `${buf[e] || 256}:${png ? "PNG" : "BMP"}`;
    });
    expect(frames.sort()).toEqual(["16:PNG", "24:PNG", "256:PNG", "32:PNG", "48:PNG", "64:PNG"]);
  });
});

describe("⚠ the sources the icons are generated from", () => {
  const SOURCE = resolve(__dirname, "../src-tauri/icons/source");
  const svg = (f: string) => readFileSync(resolve(SOURCE, f), "utf8");

  it("⚠ both marks are present and square, so rasterising them crops nothing", () => {
    for (const f of ["amalgative-draft.svg", "amalgative-draft-small.svg"]) {
      expect(svg(f), f).toContain('viewBox="0 0 100 100"');
    }
  });

  /**
   * ⛔⛔ **A COPY CAN FALL BEHIND, AND THE README IS WHAT SAYS WHERE IT CAME
   * FROM.** The marks were copied from `amalgative-support`. If someone
   * re-copies a changed mark without updating the recorded hash, the README
   * starts asserting a provenance the file no longer has — which is exactly the
   * kind of note this project has watched go stale without announcing it.
   */
  it("⛔⛔ the README's recorded hashes are the files' actual hashes", () => {
    const readme = readFileSync(resolve(SOURCE, "README.md"), "utf8");
    for (const f of ["amalgative-draft.svg", "amalgative-draft-small.svg"]) {
      const actual = createHash("sha256").update(readFileSync(resolve(SOURCE, f))).digest("hex");
      expect(readme, `${f}'s hash in README.md is stale`).toContain(actual);
    }
  });
});
