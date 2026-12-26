import { t } from "../../i18n/t";
import { convertToDxf, type ConvertHost } from "../../io/convert/convert";
import { loadKernel } from "../../engine/scene/boolean";
import type { Ctx, MergeOptions } from "./mergeImport";
import { couldNotReadMessage } from "./readFailure";

/**
 * **Read a DWG into a drawing — the ONE implementation, shared by two doors.**
 *
 * `DWGIN` merges a DWG into the drawing you are looking at; `OPEN` makes a new
 * drawing that IS the file. Those differ in what happens AROUND the read, and
 * in nothing about the read itself — so the routing lives here once rather than
 * twice. **Nine drafter-visible outcomes is the most branch-heavy path in the
 * file layer, and a second copy of it would drift within a week.**
 *
 * ⚠ `host` is a PARAMETER, on `convert.ts`'s stated reasoning — the reads are
 * injected so the routing is testable. With a scripted host every outcome below
 * except one is reachable from `vitest` with a synthetic six-byte DWG.
 *
 * ⚠⚠ **`hasTauri()` is deliberately NOT checked here.** It is the callers', so
 * each can say the right sentence: OPEN says *"Opening a DWG needs the desktop
 * app"* and IMPORT says *"DWG import needs the desktop app"*. Telling a drafter
 * who pressed OPEN that an import failed is how a message stops being believed.
 *
 * @returns `true` when geometry landed. Every `false` has already been echoed.
 */
export async function readDwgInto(
  ctx: Ctx,
  path: string,
  host: ConvertHost,
  opts?: MergeOptions,
): Promise<boolean> {
  const outcome = await convertToDxf(path, host);

  /**
   * ⛔⛔ **Every branch below is Draft's own reader.** An optional external
   * converter was tried FIRST here until 2026-10-19, when it was removed by
   * ruling: Draft never runs an outside program to open a file.
   */

  /* ── a `.dwg` that is really a text DXF ── */
  if (outcome.ok && outcome.dxf) {
    for (const line of outcome.report) ctx.echo(line, "info");
    /**
     * ⚠⚠ The native branch's kernel rule below, on this branch too: solids and
     * meshes are read by `dxfImport`, whose plan outlines need the kernel
     * loaded first.
     */
    const [{ dxfHoldsModels }, { mergeDxf }] = await Promise.all([
      import("../../io/dxfImport"),
      import("./mergeImport"),
    ]);
    if (dxfHoldsModels(outcome.dxf)) await loadKernel();
    // Named for what the file IS. `sniff` has already decided, so a `.dwg` that
    // is really a DXF says DXF.
    return mergeDxf(ctx, outcome.dxf, "DXF", opts);
  }

  /**
   * ⛔ **A binary DXF is read HERE, by Draft's own binary reader** — a `.dwg`
   * holding one, or one IMPORT found by its contents (`importExtensionFor`
   * routes `dxf-binary` to this door). Until 2026-10-19 this branch handed it
   * to the external converter and, with none installed, REFUSED it, though
   * `mergeDxfBytes` has read binary DXF since 2026-09-19.
   */
  if (outcome.sniffed.format === "dxf-binary") {
    let binary: Uint8Array;
    try {
      binary = await host.readBytes(path);
    } catch (err) {
      for (const line of outcome.report) ctx.echo(line, "error");
      ctx.echo(couldNotReadMessage(path, err), "error");
      return false;
    }
    for (const line of outcome.report) ctx.echo(line, "info");
    const [{ dxfHoldsModels }, { mergeDxfBytes }] = await Promise.all([
      import("../../io/dxfImport"),
      import("./mergeImport"),
    ]);
    if (dxfHoldsModels(binary)) await loadKernel();
    return mergeDxfBytes(ctx, binary, "DXF", path, opts);
  }

  /**
   * ⚠ **Only a REAL DWG reaches Draft's own DWG reader.** `sniff` has answered
   * the question, so it is not guessed here.
   */
  if (outcome.sniffed.format !== "dwg") {
    for (const line of outcome.report) ctx.echo(line, "error");
    return false;
  }

  let bytes: Uint8Array;
  try {
    bytes = await host.readBytes(path);
  } catch (err) {
    for (const line of outcome.report) ctx.echo(line, "error");
    ctx.echo(couldNotReadMessage(path, err), "error");
    return false;
  }

  /**
   * ⛔⛔ **TOO OLD IS A REFUSAL; UNREADABLE IS A FAILURE. They were one message
   * and it was the wrong one.**
   *
   * `importDwg` returns null for both, so both used to print the converter's
   * *"no converter was found, install one of these"* report and nothing else.
   * For a 1999 drawing that is misleading in the way that costs a support
   * conversation: **nothing about their machine is wrong.** Draft's reader
   * needs the R2004 system header, which the R13–R2000 generations do not
   * have, so no install and no retry changes the answer for that file.
   *
   * ⚠ Asked through `generation`, not through a null return.
   * `readDwgSystemHeader() === null` conflates *"too old"* with *"damaged"* —
   * which is precisely the distinction the drafter needs.
   *
   * ⚠ The report still travels with it, but it no longer names converters or
   * install routes: those were removed 2026-09-18, and with no converter found
   * `convert.ts` reports nothing (by ruling). **The actionable half is now
   * the refusal's own re-save**, which needs nothing installed.
   */
  const { dwgReaderVerified, readDwgHeader } = await import("../../io/convert/dwg");
  const header = readDwgHeader(bytes);
  const generation = header?.generation;
  /**
   * ⛔⛔ **`r2007+` IS NOT ONE CONTAINER** — and for one day (2026-09-24) that
   * was answered by refusing 2007 drawings up front, because R2007 (`AC1021`)
   * packs its header and pages in a scheme of its own and nothing here decoded
   * it. **It is decoded now** (`dwgR2007.ts`, proved on a real 2007
   * drawing against its 2018 twin — `docs/formats/DWG_R2007.md`), and `importDwg` opens
   * either container through `openDwgSections`. So every R2004+ generation is
   * tried.
   *
   * ⚠ Whether a success is VERIFIED is `untestedVersion`'s question, asked
   * inside `importDwg`; a pre-verified failure is named by release below.
   *
   * ✅ **2004 (`AC1018`) is verified too**, the same day, by a 2004 save of
   * the library model against its 2018 twin — every 2D entity identical.
   */
  const signature = header?.signature ?? "";
  /**
   * ✅ **And R2000 (`AC1015`)**, whose R13–R15 container has no system header at
   * all (`openDwgR2000Sections`), since the library arrived saved as 2000.
   * R13 and R14 share that generation and stay refused: no file of either has
   * been read.
   */
  const nativeCanTry = generation === "r2004" || generation === "r2007+" || signature === "AC1015";

  if (!nativeCanTry && header?.release) {
    for (const line of outcome.report) ctx.echo(line, "error");
    ctx.echo(t("file.refuse.dwgTooOld", { path, release: header.release }), "error");
    return false;
  }

  /**
   * ⚠⚠ BEFORE reading, the STEP row's rule and for its reason: a 3D solid's
   * plan outline is projected by the manifold kernel, and a solid read while
   * it is still loading gets none and draws nothing in plan. Only when the
   * drawing holds a solid — most do not, and the kernel is a WebAssembly fetch.
   */
  const [{ dwgHoldsModels, importDwg }, { canUseComputeWorker, importDwgAsync }] = await Promise.all([
    import("../../io/dwgImport"),
    import("../../engine/workers/computeClient"),
  ]);
  const holdsModels = dwgHoldsModels(bytes);
  if (holdsModels) await loadKernel();
  const native =
    !holdsModels && canUseComputeWorker()
      ? await importDwgAsync(bytes, () => ctx.nextId())
      : importDwg(bytes, () => ctx.nextId());
  if (!native) {
    for (const line of outcome.report) ctx.echo(line, "error");
    /**
     * ⛔ **A pre-2010 file that fails is named by its release, never called
     * damaged.** Nothing has ever shown the pre-2010 object path reading a real
     * 2004 drawing, so its failure says more about Draft's coverage than about
     * the file — and the re-save `dwgTooOld` names is what gets it in.
     */
    if (header?.release && !dwgReaderVerified(signature)) {
      ctx.echo(t("file.refuse.dwgTooOld", { path, release: header.release }), "error");
      return false;
    }
    /**
     * ⚠ A generation Draft reads and has verified, that Draft still could not
     * read — and an unnamed signature lands here too, deliberately: a file with
     * no name is one this sentence describes honestly and `dwgTooOld` would
     * describe with a blank where the release should be.
     */
    ctx.echo(t("file.refuse.dwgUnreadable", { path }), "error");
    return false;
  }

  /**
   * ⚠ The report stays, as INFO: it describes the file (version, preview,
   * encryption), which is still true and no longer part of a failure.
   */
  for (const line of outcome.report) ctx.echo(line, "info");
  const { mergeDwg } = await import("./mergeImport");
  return mergeDwg(ctx, native, "DWG", opts);
}
