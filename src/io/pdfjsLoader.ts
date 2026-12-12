import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import type { PdfjsLike } from "./pdfImport";

/**
 * ⚠⚠ **THE ONE MODULE THAT MAY IMPORT `pdfjs-dist`, AND IT MUST NEVER BE
 * IMPORTED STATICALLY.**
 *
 * Reach it with `await import("./pdfjsLoader")` and nothing else. Vite gives a
 * dynamically-imported module its own chunk; a single `import … from
 * "./pdfjsLoader"` anywhere folds it back into the main graph and **the whole
 * point of this file is gone with no error and no test failure.**
 *
 * ## The measurement this is protecting
 *
 * ```
 * baseline JS                4,871,185 raw / 1,427,899 gzip
 * pdf.js main, tree-shaken     +10.0% raw / +10.4% gzip
 * plus pdf.worker.min.mjs      +37.1% raw / +37.8% gzip
 * ```
 *
 * **+37.8% gzip on every drafter who never opens a PDF is not a trade anyone
 * chose.** The worker is 1.3 MB on its own and is fetched by URL rather than
 * bundled, so it costs nothing until a page is actually rasterised.
 *
 * ⚠ `lazyDeps.test.ts` fails if any file imports this one statically — the
 * assertion is *"NOBODY imports the loader statically"*, and it sweeps this
 * package and the 3DM library from one list. **A comment cannot hold this line** —
 * three comments describing a hazard have been found performing that hazard in
 * this repository today, and this pointer was itself the fourth.
 *
 * ⚠ The LEGACY build, not the modern one: it is the build that runs outside a
 * browser, which is what keeps `pdfImport`'s tests honest — they exercise the
 * same code the app does rather than a second entry point.
 */
export async function loadPdfjs(): Promise<PdfjsLike> {
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs as unknown as PdfjsLike;
}
