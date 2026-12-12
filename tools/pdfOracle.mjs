#!/usr/bin/env node
/**
 * Audit Draft's plotted PDFs with SOMEBODY ELSE'S IMPLEMENTATION.
 *
 * ⚠⚠ **THE PDF WAS THE LAST EXPORT WITH NO INDEPENDENT READER.** DXF has
 * `ezdxf`; STL and OBJ have signed volume, outward winding and edge
 * manifoldness, which are mathematical properties rather than a second opinion
 * from the same code. The PDF had `plotActualSize.test.ts` — which measures the
 * plot with `pdf-lib`, **the library that wrote it**. That can only ever prove
 * that Draft's writer agrees with Draft's reader.
 *
 * ⚠ So this does not re-parse. It RENDERS, with poppler, at a stated DPI, and
 * counts pixels — exercising the content stream through a separate
 * implementation end to end. A page that declares the right size and draws the
 * wrong length passes every test in the suite and fails here.
 *
 * Usage:  npm run pdf:oracle
 * Needs:  poppler (`pdfinfo`, `pdftoppm`, `pdffonts`) — the same standing as
 *         `ezdxf` for `dxf:oracle`, and the same reason it is not part of
 *         `npm test`.
 * Exit:   0 every sample measured true | 1 a sample was wrong | 2 could not run
 *
 * ⚠⚠ **Samples are written by the SUITE** (`plotActualSize.test.ts`), so they
 * cannot go stale against the writer, and this fails loudly when it finds none
 * rather than passing over an empty directory.
 *
 * ## ⛔⛔ "POPPLER RENDERED IT" IS NOT "THE CONTAINER IS SOUND"
 *
 * **Poppler REPAIRS, and it does not always say so.** Measured on this machine
 * against `actual-size.pdf`, 2026-09-19, poppler 26.01.0:
 *
 * | damage                                   | exit | stderr  | raster         |
 * |------------------------------------------|------|---------|----------------|
 * | `%%EOF` deleted entirely                 |    0 | SILENT  | byte-identical |
 * | 24 junk bytes PREPENDED (every offset wrong) | 0 | SILENT  | correct        |
 * | garbage appended after `%%EOF`           |    0 | SILENT  | correct        |
 * | a content stream's `/Length` halved      |    0 | 2 lines | still correct  |
 * | the Flate payload's first 8 bytes flipped|    0 | 1 line  | BLANK           |
 * | `startxref` offset shifted by 2          |    1 | 3 lines | none           |
 *
 * ⚠⚠ **The top three rows are the whole warning.** A file with no end-of-file
 * marker, and a file whose every recorded byte offset is wrong, both rendered
 * pixel-for-pixel like the sound one, and poppler printed not one word about
 * either. Every length and ink measurement below would have passed them. So
 * **"it rendered" is evidence about the CONTENT STREAM and about nothing else**,
 * and this tool must not be read as certifying the container.
 *
 * ⚠ **The `/Length` row is why the complaint rule exists** and is the proof it
 * fires: poppler exited 0, the line still measured 8.0000 in exactly, and every
 * pre-existing check in this file passed. Only the complaint caught it.
 *
 * ⚠⚠ This is the same inference that cost the DWG writer months. Draft's
 * `compressDwgType2` ended a stream `0x11` where the reference application ends
 * `0x11 0x00 0x00`;
 * Draft's own decoder stopped at `0x11`, so the missing bytes were written down
 * as *"strictly optional"* — true of us, false of the format. **A reader
 * accepting a file is a fact about the reader.**
 *
 * ## What this DOES check that no repair can paper over
 *
 * 1. **The rendered length and ink.** Poppler reconstructs an object graph; it
 *    cannot invent an eight-inch line that is not drawn. This is the one check
 *    here that is immune to repair, and it is the reason the tool rasterises
 *    rather than re-parsing.
 * 2. **Every poppler diagnostic counts as a failure, even at exit 0** — the
 *    `A FIX COUNTS` rule `dxfOracle` learned on 2026-09-08, transplanted. A file
 *    poppler had to complain about before reading is not an interoperable file,
 *    and nothing promises the next reader complains the same way or copes.
 * 3. **`pdffonts`, which reports what the raster hides.** A font resource is
 *    named by the file; poppler does not add one. And it sees the class the
 *    pixel counts are structurally blind to — see the note on `fontsOf` below.
 *
 * ## ⚠ What it still CANNOT see, named rather than implied
 *
 * - **A silently-repairable container**: the first three rows above. Detecting
 *   those needs a validator that REFUSES rather than copes, which poppler is
 *   not — `qpdf --check` or `veraPDF` would be the right instrument and neither
 *   is installed here. Until one is, this hole stays open and is named in
 *   `gate.mjs`'s `notChecked` rather than left to be inferred.
 * - **Whether the reference application, a PDF reader or a plotter's RIP
 *   accepts the file.** Three
 *   independent readers is still three, and none of them is the recipient.
 * - **Anything about a sample nobody wrote.** An oracle is only as good as what
 *   it is pointed at, which is why `dxf:oracle` grew a title block.
 */
import { existsSync, readdirSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

// ⚠ The gate points this at a directory inside its own run (`tools/gate.mjs`).
const DIR = process.env.AMDR_PDF_SAMPLES || "/tmp/amdr-pdf-samples";
const DPI = 300;

const die = (code, why, fix) => {
  console.error(`\npdf:oracle: ${why}`);
  if (fix) console.error(`  ${fix}`);
  console.error("");
  process.exit(code);
};

for (const exe of ["pdfinfo", "pdftoppm", "pdffonts"]) {
  try {
    execFileSync("sh", ["-c", `command -v ${exe}`], { stdio: "ignore" });
  } catch {
    die(2, `${exe} is not installed`, "poppler-utils provides it; this is the same standing as ezdxf for dxf:oracle.");
  }
}

/**
 * Run one poppler tool and hand back BOTH its output and what it complained
 * about.
 *
 * ⛔⛔ **STDERR IS EVIDENCE AND IT WAS BEING THROWN AWAY.** Every call here was
 * `execFileSync`, whose stderr goes to the parent's terminal and is never
 * looked at — and the `pdftoppm` call passed `stdio: [_, _, "pipe"]`, which
 * captures stderr into an exception that a successful run never throws. So a
 * poppler that read a sample only after announcing *"Syntax Error: Couldn't
 * read xref table"* and reconstructing it would have printed that line into the
 * scrollback and exited `OK`.
 *
 * ⚠⚠ That is character-for-character the defect `dxfOracle` was corrected for
 * on 2026-09-08: `ezdxf` PRINTED the 154 repairs it made and the oracle judged
 * on errors alone and said `OK`. **The instrument saw it, printed it, and
 * called it a pass.** Here it did not even keep it.
 *
 * ⚠ Any non-empty stderr is a failure, not only one matching "Error". Measured
 * on this host: all three sound samples produce ZERO bytes on stderr through
 * `pdfinfo`, `pdftoppm` and `pdffonts`. There is no benign noise to filter, and
 * a filter written against today's wording is blind to tomorrow's.
 */
function poppler(exe, args) {
  const r = spawnSync(exe, args, { encoding: "utf8" });
  return {
    code: r.status ?? 1,
    out: r.stdout ?? "",
    // ⚠ Named `complaints`, not `err`: the point is that these count even when
    // the tool went on to succeed.
    complaints: (r.stderr ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
  };
}

/**
 * The font resources the file NAMES, as poppler's own parser reads them.
 *
 * ⚠⚠ **This is the check the pixel counts are structurally blind to.** Draft
 * plots the standard-14 faces and does NOT embed them — measured here,
 * `runs-bold.pdf` reports `Helvetica-Bold ... emb no`. Poppler happens to have
 * a Helvetica, so it substitutes one and the raster looks perfect; the ink
 * ratio below is therefore measuring POPPLER'S font, not Draft's. A recipient
 * without that face gets different glyphs, different metrics and a different
 * sheet, and **nothing that counts dark pixels on this machine can ever see
 * it.**
 *
 * ⚠ It is reported rather than failed on. Non-embedded standard-14 is legal
 * PDF and is a deliberate choice in `plotPdf.ts`, not a defect to trip a gate
 * over; what is not acceptable is it changing without anybody noticing, so the
 * line is printed for every sample that names a font.
 *
 * ⚠ Parsed positionally from the fixed-width table — the NAME is the first
 * column and `emb` the sixth. The two header rules are skipped by requiring a
 * name; a file with no text at all (`actual-size.pdf`) correctly yields [].
 */
function fontsOf(pdf) {
  const r = poppler("pdffonts", [pdf]);
  const fonts = [];
  for (const line of r.out.split("\n")) {
    if (!line.trim() || line.startsWith("name ") || line.startsWith("---")) continue;
    const cols = line.trim().split(/\s+/);
    // name type... encoding emb sub uni object ID -> emb is 5th from the end.
    if (cols.length >= 7) fonts.push({ name: cols[0], emb: cols[cols.length - 5] });
  }
  return { fonts, complaints: r.complaints, code: r.code };
}

if (!existsSync(DIR)) {
  die(2, `no samples at ${DIR}`, "Run `npm test` (or the plot suite) first — the SUITE writes them.");
}
const samples = readdirSync(DIR).filter((f) => f.endsWith(".pdf"));
if (samples.length === 0) {
  /**
   * ⚠⚠ **The empty case is a FAILURE, not a pass.** `dxfOracle` records the same
   * rule and the reason: an auditor that reports nothing because it looked at
   * nothing is indistinguishable from one that found nothing wrong.
   */
  die(2, `no .pdf samples in ${DIR}`, "The suite should have written at least one.");
}

/** The widest run of dark pixels on any row, and the row it was on. */
function longestRun(png) {
  // ⚠ P6 binary PPM from pdftoppm -r <dpi>, parsed here rather than with a
  // library: the point of this tool is not to trust another parser either.
  let p = 0;
  const token = () => {
    while (png[p] === 0x23) while (png[p] !== 0x0a) p++;
    while (png[p] === 0x20 || png[p] === 0x0a || png[p] === 0x0d || png[p] === 0x09) p++;
    if (png[p] === 0x23) return token();
    let s = "";
    while (p < png.length && png[p] > 0x20) s += String.fromCharCode(png[p++]);
    return s;
  };
  if (token() !== "P6") return null;
  const w = Number(token()), h = Number(token());
  token(); // maxval
  p++; // single whitespace before the raster
  let best = 0;
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      const i = p + (y * w + x) * 3;
      const dark = png[i] < 128 && png[i + 1] < 128 && png[i + 2] < 128;
      if (dark) { run++; if (run > best) best = run; } else run = 0;
    }
  }
  /**
   * ⚠⚠ **The INK, added 2026-09-09 for §8.2's per-run formatting.** A length
   * cannot see whether a word came out bold; the count of dark pixels can, and
   * it is the only property of "this plotted in a heavier face" that survives
   * being rendered by somebody else's implementation.
   *
   * ⚠ Counted in the SAME pass as the run above, so a sample is rasterised once.
   */
  let ink = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = p + (y * w + x) * 3;
      if (png[i] < 128 && png[i + 1] < 128 && png[i + 2] < 128) ink++;
    }
  }
  return { width: w, height: h, longest: best, ink };
}

let bad = 0;
/**
 * ⚠⚠ **Ink per sample, kept for the pass AFTER this loop.** §8.2's per-run
 * formatting is not a property of one sheet: "this word came out bold" is only
 * checkable against the SAME sheet without the run on it. So the comparison
 * needs two samples, and each is rendered exactly once here.
 */
const inkBy = new Map();
const wantBy = new Map();
/** The font resources each sample names — see `fontsOf` and the pass below. */
const fontsBy = new Map();
for (const name of samples.sort()) {
  const pdf = join(DIR, name);
  const manifestPath = pdf.replace(/\.pdf$/, ".json");
  const want = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : null;

  const problems = [];
  /** ⚠ Every complaint poppler makes about this sample, from any of its tools. */
  const complaints = [];

  const info = poppler("pdfinfo", [pdf]);
  complaints.push(...info.complaints.map((c) => `pdfinfo: ${c}`));
  if (info.code !== 0) { console.log(`FAIL ${name}: pdfinfo exited ${info.code}`); for (const c of complaints) console.log(`       ${c}`); bad++; continue; }
  const m = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(info.out);
  if (!m) { console.log(`FAIL ${name}: pdfinfo reported no page size`); bad++; continue; }
  const [wPt, hPt] = [Number(m[1]), Number(m[2])];

  /**
   * ⚠ The fonts the file NAMES — see `fontsOf`. Gathered here so the sample is
   * opened by all three poppler tools in one place and every one of their
   * complaints lands in the same basket.
   */
  const f = fontsOf(pdf);
  complaints.push(...f.complaints.map((c) => `pdffonts: ${c}`));
  fontsBy.set(name, f.fonts);

  if (want?.pageInches) {
    const [wi, hi] = want.pageInches;
    // ⚠ EXACT to a hundredth of a point. A page half a percent out still looks
    // right and measures wrong with a scale rule.
    if (Math.abs(wPt - wi * 72) > 0.01 || Math.abs(hPt - hi * 72) > 0.01) {
      problems.push(`page is ${wPt} x ${hPt} pt, wanted ${wi * 72} x ${hi * 72}`);
    }
  }

  /** What the raster measured, or null if it could not be read — see below. */
  let measured = null;
  const scratch = mkdtempSync(join(tmpdir(), "pdforacle-"));
  try {
    const ppmRun = poppler("pdftoppm", ["-r", String(DPI), "-singlefile", pdf, join(scratch, "page")]);
    complaints.push(...ppmRun.complaints.map((c) => `pdftoppm: ${c}`));
    if (ppmRun.code !== 0) problems.push(`pdftoppm exited ${ppmRun.code} — it could not render the page`);
    const ppm = existsSync(join(scratch, "page.ppm")) ? readFileSync(join(scratch, "page.ppm")) : Buffer.alloc(0);
    const r = longestRun(ppm);
    if (!r) problems.push("the render could not be read");
    else {
      if (Math.abs(r.width - (want?.pageInches?.[0] ?? 0) * DPI) > 1 && want?.pageInches) {
        problems.push(`rendered ${r.width}px wide at ${DPI}dpi, wanted ${want.pageInches[0] * DPI}`);
      }
      if (want?.lineInches) {
        const inches = r.longest / DPI;
        // ⚠ A pixel of tolerance, not a percentage: the stroke's anti-aliased
        // edge is a real ±1px and a ratio would hide a fault that scales.
        if (Math.abs(inches - want.lineInches) > 1.5 / DPI) {
          problems.push(
            `the line measures ${inches.toFixed(4)} in (${r.longest}px), wanted ${want.lineInches}`,
          );
        }
      }
      inkBy.set(name, r.ink);
      wantBy.set(name, want);
      measured = r;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  /**
   * ⛔⛔ **A COMPLAINT COUNTS, and it is folded in HERE — after every poppler
   * tool has spoken and BEFORE the verdict line is printed.** The old shape put
   * the `OK`/`FAIL` decision inside the render branch, so anything learned
   * afterwards could only be printed under a verdict already given. That is how
   * `dxfOracle` printed 154 repairs beneath the word `OK`.
   */
  if (complaints.length) {
    problems.push(`poppler complained ${complaints.length} time(s) — it had to cope, so this file is not clean`);
  }

  console.log(
    `${problems.length ? "FAIL" : "OK  "} ${name}  ${wPt} x ${hPt} pt` +
      (measured && want?.lineInches ? `  line ${(measured.longest / DPI).toFixed(4)} in` : "") +
      (measured && want?.inkMoreThan ? `  ink ${measured.ink}` : "") +
      // ⚠ Printed for every sample that names one, pass or fail: a font that
      // stops being embedded — or starts — is a change nobody would otherwise see.
      (f.fonts.length ? `  fonts ${f.fonts.map((x) => `${x.name}(emb ${x.emb})`).join(" ")}` : ""),
  );

  for (const p of problems) console.log(`       ${p}`);
  // ⚠ Named, not counted — `dxfOracle`'s rule: "2 complaints" says nothing a
  // reader can act on.
  for (const c of complaints) console.log(`       SAID ${c}`);
  if (problems.length) bad++;
}

/**
 * §8.2's per-run formatting, measured as INK against a control sheet.
 *
 * ⚠⚠ **The one property a second implementation can check.** Draft's own suite
 * asserts which font RESOURCE the stream selects, and that is `pdf-lib` reading
 * what `pdf-lib` wrote. Rendering both sheets and counting dark pixels asks
 * poppler instead, and a bold face genuinely puts down more ink than a regular
 * one at the same size -- measured 2026-09-09 at 49,246 against 73,435, a 49%
 * difference, on the sheet that made this check worth adding.
 *
 * ⚠ A RATIO rather than a count, because the count depends on the sample's text
 * and would have to be re-taken every time somebody edited it. The floor is well
 * under the measured 1.49 so an anti-aliasing change cannot trip it, and well
 * over 1.0 so drawing both sheets in the same face cannot pass it.
 */
for (const [name, want] of wantBy) {
  if (!want?.inkMoreThan) continue;
  const mine = inkBy.get(name);
  const control = inkBy.get(want.inkMoreThan.sample);
  if (control === undefined) {
    console.log(`FAIL ${name}: its control ${want.inkMoreThan.sample} was not rendered`);
    bad++;
    continue;
  }
  const ratio = control > 0 ? mine / control : 0;
  const floor = want.inkMoreThan.ratio;
  if (!(ratio >= floor)) {
    console.log(
      `FAIL ${name}: ${mine} ink against ${control} on ${want.inkMoreThan.sample} ` +
        `= ${ratio.toFixed(3)}x, wanted at least ${floor}x -- the run plotted in the base face`,
    );
    bad++;
  } else {
    console.log(`OK   ${name}  ${ratio.toFixed(2)}x the ink of ${want.inkMoreThan.sample}`);
  }

  /**
   * ⚠⚠ **THE SAME DEFECT, ASKED OF THE FILE RATHER THAN OF THE PIXELS — and it
   * is the half the ink ratio cannot answer.**
   *
   * The ratio above says *"these glyphs came out heavier"*. Because Draft does
   * not embed the standard-14 faces (see `fontsOf`), the glyphs poppler drew are
   * POPPLER'S Helvetica — so a heavier raster is partly a fact about this
   * machine's font stack. `pdffonts` asks the file instead: the run sheet must
   * NAME a font resource its control does not. Measured here, `Helvetica-Bold`
   * against `Helvetica`.
   *
   * ⚠ **Not repairable past.** Poppler substitutes a missing FACE at render
   * time; it does not invent a font RESOURCE in the page's dictionary. A plot
   * that dropped §8.2's run entirely writes one font and fails this whether or
   * not any Helvetica exists on the machine reading it.
   *
   * ⚠ It cannot see the CONVERSE — a file naming `Helvetica-Bold` and never
   * selecting it in the content stream names the resource and draws nothing
   * bold. That is what the ink ratio above is for. **Two instruments, and
   * neither is the whole proof**, which is the split `dxfOracle` records.
   */
  const mineFonts = new Set((fontsBy.get(name) ?? []).map((x) => x.name));
  const controlFonts = new Set((fontsBy.get(want.inkMoreThan.sample) ?? []).map((x) => x.name));
  const extra = [...mineFonts].filter((n) => !controlFonts.has(n));
  if (extra.length === 0) {
    console.log(
      `FAIL ${name}: it names no font resource that ${want.inkMoreThan.sample} does not ` +
        `(${[...mineFonts].join(", ") || "none"}) -- the run selected the base face`,
    );
    bad++;
  } else {
    console.log(`OK   ${name}  names ${extra.join(", ")}, which ${want.inkMoreThan.sample} does not`);
  }
}

console.log(
  bad
    ? `\n${bad} sample(s) did not measure true through an independent reader.`
    : `\n${samples.length} sample(s) measured true through an independent reader.`,
);
process.exit(bad ? 1 : 0);
