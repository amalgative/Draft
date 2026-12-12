/**
 * Does a plot on THIS machine embed the system font the screen draws?
 *
 *   node --import tsx tools/fontEmbedProbe.ts
 *
 * ⚠⚠ **End to end across the language boundary, with no stub in the middle.**
 * `font_for`'s Rust tests prove the bytes are one face; `plotFontEmbed.test.ts`
 * proves the plot embeds whatever a loader hands it. Neither proves that what
 * the Rust side ACTUALLY returns for the shipped `Standard` stack reaches the PDF
 * as that face — which is the whole claim, and on a Mac the one that was false
 * (fontkit cannot embed a `.ttc`, and Helvetica Neue is one). So this:
 *
 *   1. runs the real resolver — `cargo test probe_dump_for_the_plot_path` with
 *      `DRAFT_FONT_PROBE_OUT` set — which writes exactly what `font_for` answers
 *      for `Standard`, regular and bold;
 *   2. plots a sheet whose two styles name that stack, through `plotLayoutToPdf`,
 *      with a loader that returns those bytes and nothing else;
 *   3. reads the finished PDF's font DESCRIPTORS: each must carry an embedded
 *      program (`FontFile2` TrueType / `FontFile3` CFF) and name the face asked
 *      for, and neither may be the standard Helvetica;
 *   4. where poppler is installed, asks `pdffonts` — somebody else's reader — and
 *      fails on any *Error* in its stderr (captured, never suppressed: see
 *      `plotFontEmbed.test.ts` on how a CFF corruption hid behind `2>/dev/null`).
 *
 * ⚠ Not in `npm test`: it compiles the Rust crate, and the answer depends on the
 * fonts this machine has. What the suite CAN pin without either is pinned there.
 *
 * Exit: 0 embedded as asked | 1 it was not | 2 could not run.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";

/*
 * ⚠ `Drawing` reaches `boolean.ts`, which imports the manifold kernel's `.wasm`
 * as a Vite `?url` asset. Node has no Vite, so it tries to link the wasm as a
 * module and fails on its first import. The URL is only read in a browser; here
 * it is stubbed to a string, and the modules that need it are imported AFTER.
 */
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("?url")) return { url: `data:text/javascript,export default "stub"`, shortCircuit: true };
    return next(specifier, context);
  },
});
const { plotLayoutToPdf } = await import("../src/engine/export/plotPdf.ts");
const { createDrawing } = await import("../src/engine/scene/drawing.ts");
const { makeText } = await import("../src/engine/scene/entity.ts");
const { embeddingOf } = await import("../src/engine/export/fontEmbedding.ts");

interface Match {
  matched: string;
  path: string;
  base64: string;
}

const dir = mkdtempSync(join(tmpdir(), "amdr-font-probe-"));
const dump = join(dir, "font_for.json");
try {
  const cargo = spawnSync(
    process.env.CARGO ?? "cargo",
    ["test", "--lib", "probe_dump_for_the_plot_path", "--", "--exact", "commands::system_fonts::tests::probe_dump_for_the_plot_path"],
    { cwd: "src-tauri", env: { ...process.env, DRAFT_FONT_PROBE_OUT: dump }, encoding: "utf8" },
  );
  if (cargo.status !== 0) {
    console.error(`cargo failed (${cargo.status}):\n${cargo.stderr.slice(-2000)}`);
    process.exit(2);
  }
  let answer: {
    stack: string;
    regular: Match | null;
    bold: Match | null;
    restrictedStack: string;
    restricted: Match | null;
  };
  try {
    answer = JSON.parse(readFileSync(dump, "utf8"));
  } catch {
    // ⚠ The Linux build has no `system_fonts` module — the filter matched no
    // test, cargo exited 0, and nothing was written. Say so rather than pass.
    console.error("font_for wrote nothing — this probe is for the macOS/Windows resolver");
    process.exit(2);
  }
  const bytesOf = (m: Match) => new Uint8Array(Buffer.from(m.base64, "base64"));
  for (const [k, m] of Object.entries({ regular: answer.regular, bold: answer.bold, restricted: answer.restricted })) {
    if (!m) {
      console.error(`font_for answered nothing for ${k}`);
      process.exit(1);
    }
    const tag = Buffer.from(bytesOf(m).subarray(0, 4)).toString("latin1");
    const perm = embeddingOf(bytesOf(m));
    console.log(
      `font_for(${k}) → ${m.matched}  ${m.path}  ${bytesOf(m).length} bytes, tag ${JSON.stringify(tag)}, ` +
        `fsType says ${perm ? (perm.embeddable ? "embeddable" : "NOT embeddable") : "unreadable"}`,
    );
  }
  // ⚠ The control for the restricted half: it must really BE restricted, or
  // "not embedded" below would be a pass for some other reason.
  if (embeddingOf(bytesOf(answer.restricted!))?.embeddable !== false) {
    console.error(`${answer.restricted!.matched} is not restricted on this machine — the probe cannot test the refusal`);
    process.exit(2);
  }

  // Two styles on the one stack, regular and bold — the two faces the pre-pass
  // embeds — and a third naming the restricted face, which it must NOT.
  const d = createDrawing();
  const std = d.textStyles()[0];
  d.setTextStyles([
    { ...std, font: answer.stack, bold: false, italic: false },
    { ...std, id: "PROBE_BOLD" as never, name: "Probe bold", font: answer.stack, bold: true, italic: false },
    { ...std, id: "PROBE_RESTRICTED" as never, name: "Probe restricted", font: answer.restrictedStack, bold: false, italic: false },
  ]);
  const layout = d.layouts()[0];
  // ⚠ The fifth argument is the LAYER; the style is an option.
  layout.space.put(makeText("t1", { x: 1, y: 1 }, "Regular ABC", 0.25, "0", { styleId: std.id }));
  layout.space.put(makeText("t2", { x: 1, y: 2 }, "Bold ABC", 0.25, "0", { styleId: "PROBE_BOLD" }));
  layout.space.put(makeText("t3", { x: 1, y: 3 }, "Restricted ABC", 0.25, "0", { styleId: "PROBE_RESTRICTED" }));

  const { bytes, degraded } = await plotLayoutToPdf(d, layout, {
    loadFont: async (family, bold) => {
      const m = family === answer.restrictedStack ? answer.restricted : bold ? answer.bold : answer.regular;
      return m ? { matched: m.matched, bytes: bytesOf(m) } : null;
    },
  });

  // The descriptors: what a viewer uses to find the letterforms.
  const pdf = await PDFDocument.load(bytes);
  const embedded: string[] = [];
  const named: string[] = [];
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    if (obj.get(PDFName.of("Type"))?.toString() === "/FontDescriptor") {
      const name = obj.get(PDFName.of("FontName"))?.toString() ?? "?";
      const file = obj.has(PDFName.of("FontFile2")) ? "FontFile2" : obj.has(PDFName.of("FontFile3")) ? "FontFile3" : null;
      if (file) embedded.push(`${name} (${file})`);
    }
    const base = obj.get(PDFName.of("BaseFont"))?.toString();
    if (base) named.push(base);
  }
  console.log(`embedded programs: ${embedded.join(", ") || "NONE"}`);
  console.log(`BaseFont names:    ${named.join(", ")}`);
  console.log(`degraded:          ${degraded.length ? degraded.join(" | ") : "(nothing to say)"}`);

  const failures: string[] = [];
  const has = (re: RegExp) => embedded.some((e) => re.test(e));
  // ⚠ pdf-lib names an embedded face `<PostScript name>-<digits>` (measured:
  // `HelveticaNeue-2000`), not the `ABCDEF+` subset prefix other writers use.
  if (!has(/^\/HelveticaNeue-\d+ /)) failures.push("no embedded HelveticaNeue (regular)");
  if (!has(/^\/HelveticaNeue-Bold-\d+ /)) failures.push("no embedded HelveticaNeue-Bold");
  if (degraded.some((n) => /plotted as/.test(n))) failures.push("a substitution was reported for an exact match");
  // ⛔ The restricted face: never embedded, and SAID — by name, with the reason.
  if (embedded.some((e) => /Ayuthaya/i.test(e))) failures.push("the restricted face Ayuthaya was EMBEDDED");
  if (!named.some((n) => /^\/Helvetica$/.test(n))) failures.push("no standard Helvetica to fall back to");
  if (!degraded.some((n) => /Ayuthaya.*does not permit embedding/.test(n))) {
    failures.push("the fallback for Ayuthaya was not SAID");
  }

  const out = join(dir, "probe.pdf");
  writeFileSync(out, bytes);
  const pf = spawnSync("pdffonts", [out], { encoding: "utf8" });
  if (pf.error) {
    console.log("pdffonts: not installed — the pdf-lib read above is the only reader");
  } else {
    console.log(`pdffonts:\n${pf.stdout}${pf.stderr ? `stderr: ${pf.stderr}` : ""}`);
    if (/Error/.test(pf.stderr)) failures.push(`pdffonts reported an error: ${pf.stderr.trim()}`);
    if (/Ayuthaya/i.test(pf.stdout)) failures.push("pdffonts lists Ayuthaya in the PDF");
    // Both faces, each `emb yes` — the page USES them, which is pdffonts' view.
    for (const face of ["HelveticaNeue-\\d+", "HelveticaNeue-Bold-\\d+"]) {
      if (!new RegExp(`^${face}\\s.*\\syes\\s`, "m").test(pf.stdout)) {
        failures.push(`pdffonts does not list ${face} as embedded`);
      }
    }
  }

  if (failures.length) {
    console.error(`\nFAIL:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log("\nOK — permitted faces are embedded; the restricted one fell back and was named.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
