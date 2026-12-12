#!/usr/bin/env node
/**
 * Regenerate `src-tauri/icons/` from the brand marks.
 *
 *     node tools/generate-icons.mjs
 *
 * ⛔⛔ **ALWAYS THE FULL "AD" MARK — decided 2026-10-01: the icon is always the
 * AD.** Linux showed the small purple "A" as the app's icon, because Tauri
 * bakes the FIRST `.png` in `bundle.icon` into the window icon and that was the
 * 32 px file. `SMALL_MARK_MAX_PX` is therefore 0, so every size takes the full
 * mark. The splice machinery below is kept because it is tested and costs
 * nothing, and because the threshold is now ONE number to change if the ruling
 * is ever revisited. The paragraphs that follow are the 2026-09-23 reasoning
 * the new ruling overrides, kept as history.
 *
 * (Superseded) **TWO MARKS, CHOSEN BY PIXEL SIZE — decided 2026-09-23.** The full "AD"
 * monogram above 32 px; the small "A" at 32 px and below. At 16 px the full
 * mark's D closes its counter and the icon becomes a smudge; the small mark was
 * evidently drawn for exactly that. The cost, accepted knowingly: at 16–32 px
 * Draft differs from Redline and Sequence only by colour, because the small
 * mark is the shared reference "A" in each product's colour.
 *
 * ⚠⚠ **The rule is PIXELS, not points, and that is a deliberate choice.**
 * Legibility is a property of how many pixels a mark gets, so a 64 px image
 * shown at 32 pt on a Retina display gets the FULL mark — it has the pixels for
 * it. The consequence is that macOS shows the small mark at 32 pt on a 1x
 * display and the full mark at 32 pt on a 2x one. *Consistent by legibility,
 * inconsistent by point size*, and this comment exists so that is read as a
 * decision rather than rediscovered as a bug.
 *
 * ## ⛔ Why `tauri icon` runs TWICE and nothing is re-encoded
 *
 * `tauri icon` renders every size from ONE source. So this runs it once per
 * mark and SPLICES the results — whole files for PNGs, individual frames for
 * `.ico`, individual chunks for `.icns` — copying bytes rather than re-encoding
 * them, so the output is exactly what Tauri would have written.
 *
 * ⛔⛔ **THIS SAID "EVERY `.ico` FRAME TAURI WRITES IS BMP/DIB" AND IT WAS
 * FALSE.** I measured the icon being REPLACED — all six frames BMP at
 * `v0.6.3-beta` — and attributed it to Tauri. `tauri-cli` 2.11.4 writes all six
 * as **PNG**, and the splice copied that faithfully. Caught by the Sequence
 * session, which adopted this tool and measured both repositories' HEADs.
 *
 * ⚠ So the first build from this set is the first Draft `.ico` with PNG frames,
 * and **only BMP has been seen working on a real Windows install**. PNG frames
 * are valid since Vista and are what Tauri's own bundler is fed by default, so
 * nothing is known to break (INFERRED) — but look at the installer and taskbar
 * icon on the next Windows build before trusting that.
 * `generateIcons.test.ts` pins the encoding, so a change is seen either way.
 *
 * ⚠ **Only the files Draft already ships are written.** `tauri icon` also emits
 * `android/` and `ios/` sets; Draft targets neither, so they are generated into
 * a scratch directory and discarded rather than committed as noise.
 *
 * ## Sources
 *
 * `src-tauri/icons/source/*.svg`, copied from `amalgative-support` `brand/` —
 * see the README beside them for provenance. Rasterised with ImageMagick at
 * 1024 px, the size `tauri icon` wants as input.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

/** Pixel sizes at or below this get the small mark. 0: none do (decided 2026-10-01). */
export const SMALL_MARK_MAX_PX = 0;

/** Which mark a raster of `px` pixels gets. */
export const markFor = (px) => (px <= SMALL_MARK_MAX_PX ? "small" : "full");

/**
 * The pixel size an `.icns` chunk holds, by its OSType.
 *
 * ⚠ `ic11` is 16 pt @2x — **32 pixels** — so it takes the small mark, while
 * `ic12` is 32 pt @2x — 64 pixels — and takes the full one. See the header on
 * pixels versus points. `null` for a chunk that is not an image; those are
 * copied from the full set unchanged.
 */
export const icnsPixels = (type) =>
  ({
    is32: 16, s8mk: 16, icp4: 16,
    il32: 32, l8mk: 32, icp5: 32, ic11: 32,
    icp6: 64, ic12: 64,
    ic07: 128,
    ic13: 256, ic08: 256,
    ic14: 512, ic09: 512,
    ic10: 1024,
  })[type] ?? null;

/**
 * **Files `tauri icon` does not write, each a byte copy of one it does.**
 *
 * ⛔⛔ **The Linux packages filed the 256 px icon as `256x256@2`** (clean-install
 * test, 2026-10-19). Tauri's bundler names the hicolor directory from the PNG's
 * pixel size AND its `@2x` suffix, so `128x128@2x.png` — 256 pixels — landed in
 * `hicolor/256x256@2/apps/`, a directory the icon theme reads as 512 device
 * pixels at scale 2. No real 256x256 was installed at all.
 *
 * ▶ So `256x256.png` and `512x512.png` ship instead, and `bundle.icon` lists
 * them rather than the `@2x` file. They are the SAME BYTES as `128x128@2x.png`
 * and `icon.png` (512 px), copied rather than re-rendered, as everything else
 * here is: the window icon Linux bakes in (`256x256.png`, first in the list) is
 * pixel-for-pixel what it was.
 */
export const THEME_COPIES = {
  "256x256.png": "128x128@2x.png",
  "512x512.png": "icon.png",
};

/** PNG width from its IHDR, which is always the first chunk. */
const pngWidth = (buf) => buf.readUInt32BE(16);

/** `.ico` → [{ w, h, entry, data }], keeping each frame's bytes exactly. */
function readIco(buf) {
  const n = buf.readUInt16LE(4);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + 16 * i;
    const size = buf.readUInt32LE(e + 8);
    const off = buf.readUInt32LE(e + 12);
    frames.push({
      w: buf[e] || 256,
      entry: Buffer.from(buf.subarray(e, e + 8)),
      data: Buffer.from(buf.subarray(off, off + size)),
    });
  }
  return frames;
}

function writeIco(frames) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let off = 6 + 16 * frames.length;
  const dir = frames.map((f) => {
    const d = Buffer.alloc(16);
    f.entry.copy(d, 0);
    d.writeUInt32LE(f.data.length, 8);
    d.writeUInt32LE(off, 12);
    off += f.data.length;
    return d;
  });
  return Buffer.concat([head, ...dir, ...frames.map((f) => f.data)]);
}

/** `.icns` → [{ type, bytes }], each chunk verbatim including its header. */
function readIcns(buf) {
  if (buf.toString("latin1", 0, 4) !== "icns") throw new Error("not an icns file");
  const out = [];
  for (let i = 8; i < buf.length; ) {
    const len = buf.readUInt32BE(i + 4);
    out.push({ type: buf.toString("latin1", i, i + 4), bytes: Buffer.from(buf.subarray(i, i + len)) });
    i += len;
  }
  return out;
}

function writeIcns(chunks) {
  const body = Buffer.concat(chunks.map((c) => c.bytes));
  const head = Buffer.alloc(8);
  head.write("icns", 0, "latin1");
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", shell: process.platform === "win32" });
  if (r.status !== 0) {
    process.stderr.write(`${cmd} ${args.join(" ")} failed:\n${r.stdout}${r.stderr}`);
    process.exit(r.status ?? 1);
  }
};

function main() {
  const ICONS = "src-tauri/icons";
  const SOURCE = join(ICONS, "source");
  const work = mkdtempSync(join(tmpdir(), "amdr-icons-"));
  try {
    const sets = {};
    for (const [mark, svg] of [
      ["full", "amalgative-draft.svg"],
      ["small", "amalgative-draft-small.svg"],
    ]) {
      const png = join(work, `${mark}-1024.png`);
      run("magick", ["-background", "none", "-density", "1200", join(SOURCE, svg), "-resize", "1024x1024", png]);
      run("npx", ["tauri", "icon", png, "-o", join(work, mark)]);
      sets[mark] = join(work, mark);
    }

    const report = [];
    for (const name of readdirSync(ICONS).sort()) {
      if (name === "source" || name.startsWith(".")) continue;
      const dest = join(ICONS, name);
      if (name.endsWith(".png")) {
        const from = THEME_COPIES[name] ?? name;
        const px = pngWidth(readFileSync(join(sets.full, from)));
        const mark = markFor(px);
        copyFileSync(join(sets[mark], from), dest);
        report.push(`  ${name.padEnd(24)} ${String(px).padStart(4)} px  ${mark}${from === name ? "" : `  (= ${from})`}`);
      } else if (name === "icon.ico") {
        const full = readIco(readFileSync(join(sets.full, name)));
        const small = readIco(readFileSync(join(sets.small, name)));
        const frames = full.map((f) =>
          markFor(f.w) === "small" ? small.find((s) => s.w === f.w) ?? f : f,
        );
        writeFileSync(dest, writeIco(frames));
        report.push(`  ${name.padEnd(24)} frames ${frames.map((f) => `${f.w}:${markFor(f.w)[0]}`).join(" ")}`);
      } else if (name === "icon.icns") {
        const full = readIcns(readFileSync(join(sets.full, name)));
        const small = readIcns(readFileSync(join(sets.small, name)));
        const chunks = full.map((c) => {
          const px = icnsPixels(c.type);
          return px !== null && markFor(px) === "small" ? small.find((s) => s.type === c.type) ?? c : c;
        });
        writeFileSync(dest, writeIcns(chunks));
        report.push(
          `  ${name.padEnd(24)} chunks ${chunks.map((c) => `${c.type}:${(icnsPixels(c.type) !== null && markFor(icnsPixels(c.type)) === "small") ? "s" : "f"}`).join(" ")}`,
        );
      } else {
        report.push(`  ${name.padEnd(24)} ⚠ not a raster this tool knows — left unchanged`);
      }
    }
    console.log(`generate-icons: rewrote ${ICONS} (f = full mark, s = small mark)\n${report.join("\n")}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** ⚠ Importing this file must not regenerate anything — tests import `markFor`. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
