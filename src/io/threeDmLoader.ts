// @ts-expect-error rhino3dm declares types only on its CJS main entry; rhino3dm.module.js exports the identical ESM factory
import threeDmLibrary from "rhino3dm/rhino3dm.module.js";
import wasmUrl from "rhino3dm/rhino3dm.wasm?url";
import type { ThreeDmLike } from "./threeDmImport";
import type { ThreeDmWriteLike } from "./threeDmExport";

/**
 * ⚠⚠ **THE ONE MODULE THAT MAY IMPORT `rhino3dm`, AND IT MUST NEVER BE IMPORTED
 * STATICALLY.**
 *
 * Reach it with `await import("./threeDmLoader")` and nothing else, exactly as
 * with `pdfjsLoader.ts`. **`rhino3dm.wasm` is 2,658,201 bytes — 1,026,656
 * gzipped** — against a 4.26 MB / 1.43 MB-gzip first load. **Statically imported
 * that is +65% raw and +74% gzip on every drafter who never opens a `.3dm`.**
 *
 * ⚠ `lazyDeps.test.ts` fails if any file imports this one statically. **A
 * comment cannot hold that line** — three comments in this repository were found
 * describing a hazard while the code beneath them performed it.
 *
 * ⚠ The `.wasm` is fetched by URL rather than bundled, on `boolean.ts`'s pattern,
 * so it costs nothing until a `.3dm` is actually opened. `locateFile` is skipped
 * where there is no `document`, which is what lets the tests load the same
 * module the app does rather than a second entry point.
 */
/**
 * ⚠⚠ **`locateFile` IS UNDECLARED, AND IT IS THE SAME CLASS AS pdf.js's
 * `DrawOPS`.**
 *
 * `rhino3dm.d.ts` declares `rhino3dm(): Promise<RhinoModule>` — **no parameter
 * at all** — while the shipped module is an Emscripten factory that accepts the
 * usual options object and needs one to find its `.wasm` in a bundled build.
 * So the cast below is load-bearing and invisible to the compiler.
 *
 * ⚠ What holds it is that `threeDmImport.test.ts` loads through this function
 * and reads a real file: **if the options stop being honoured, the wasm does not
 * resolve and every test fails at once** rather than the app failing quietly on
 * a drafter's machine.
 */
type ThreeDmFactory = (options?: { locateFile: () => string }) => Promise<unknown>;

async function loadModule(): Promise<unknown> {
  const factory = threeDmLibrary as unknown as ThreeDmFactory;
  return await (typeof document === "undefined"
    ? factory()
    : factory({ locateFile: () => wasmUrl }));
}

export async function loadThreeDm(): Promise<ThreeDmLike> {
  return (await loadModule()) as ThreeDmLike;
}

/**
 * The same module, typed for the WRITER.
 *
 * ⚠⚠ **One module, two views of it — not two loads.** The library's factory
 * instantiates a 2.66 MB WebAssembly binary; calling it a second time to get a
 * differently typed handle on the identical object would double that for
 * nothing. Reading a `.3dm` and then writing one in the same session is an
 * ordinary thing to do.
 *
 * ⚠ `ThreeDmLike` and `ThreeDmWriteLike` are deliberately separate interfaces
 * rather than one wide one: the reader names only what it reads and the writer
 * only what it writes, so neither can quietly start depending on the other's
 * half of the binding.
 */
export async function loadThreeDmWriter(): Promise<ThreeDmWriteLike> {
  return (await loadModule()) as ThreeDmWriteLike;
}
