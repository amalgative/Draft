import {
  invalidateImageRasters,
  setImagePainter,
  type ImagePaint,
} from "../engine/render/imageRaster";
import type { ImageDefinition } from "../engine/scene/image";
import { readFileBytes } from "../ipc/commands";

/**
 * §7.5c's raster, wired to the platform's own decoder — the app-shell half of
 * the registry `imageRaster.ts` declares.
 *
 * ## ⚠⚠ THERE IS NO DEPENDENCY HERE, AND THAT IS THE POINT
 *
 * `underlayHost.ts` holds pdf.js behind a dynamic `import()` because it is 10.0%
 * of the bundle plus a 1.3 MB worker. **A raster needs no library at all**:
 * `createImageBitmap` is a platform API and `package.json` contains no image
 * package. So the cost to a drawing with no images is nothing **by construction
 * rather than by arrangement**, and there is nothing for `lazyDeps.test.ts` to
 * hold a line on.
 *
 * ⚠ This module exists for the OTHER half of that header's argument — *"a build
 * with no reader is a STATE, not a failure"* — because `engine/` holds no I/O
 * and `createImageBitmap` is `undefined` in the test runtime.
 *
 * ## ⚠⚠ AND THE PLATFORM IS WebKitGTK, NOT CHROMIUM
 *
 * Draft ships as Tauri on Linux, so the runtime is **WebKitGTK 2.52.5** — not
 * the engine any local browser would give, and not Node.
 *
 * ⚠⚠ **MEASURED IN THAT ENGINE RATHER THAN READ ABOUT.** An earlier draft of
 * this comment said `createImageBitmap` *"has been in WebKit since Safari 15 and
 * should be there"*, which is a documentary claim about a runtime nobody had
 * run. The probe loads the system `WebKit2-4.1` typelib — the same
 * `libwebkit2gtk-4.1.so` Tauri links, from package `webkit2gtk4.1-2.52.5` — into
 * an offscreen `WebKit2.WebView` and decodes a real file of each format:
 *
 * | | |
 * |---|---|
 * | `createImageBitmap` | ✅ present (UA `AppleWebKit/605.1.15 Version/60.5`) |
 * | PNG · JPEG · GIF · BMP · WebP | ✅ decode |
 * | ⛔ **TIFF** · TGA · PCX · ICO | ❌ *"Cannot decode the data"* |
 *
 * ⚠⚠ **TIFF IS THE ONE THAT MATTERS, AND IT IS THE CONTAINER RATHER THAN A
 * CODEC** — uncompressed, LZW, Deflate and 1-bit Group 4 all fail in the same
 * run in which PNG succeeds, so it is not a compression this build lacks.
 * **`.tif` is the classic CAD raster reference** — scans and aerials — so a
 * DWG that imports perfectly can still draw nothing but frames, and the
 * placeholder is then permanent rather than transient. **A drafter cannot tell
 * that from a file that has moved, and the two repairs are different: find the
 * file, versus convert it.** That distinction is a §13.2 report waiting to be
 * designed and is deliberately NOT invented here.
 *
 * ⚠ The capability is still FEATURE-DETECTED rather than assumed from the
 * measurement, because the measurement is of THIS machine's build. Its absence
 * stays an ordinary state: every image draws its placeholder, exactly as before
 * a painter is installed at all. **This project has already had a GPU workaround
 * test passing while inert, for precisely the reason that a platform API present
 * in the runtime you can see is not evidence about the runtime that ships** —
 * which is the same reason the table above was measured instead of recalled.
 */

/**
 * What a decode is doing, by definition id.
 *
 * ⚠ A decode is ASYNCHRONOUS and the painter is SYNCHRONOUS — the renderer
 * cannot await a frame. So a first call starts the work and answers null, the
 * placeholder is drawn, and the completion invalidates the raster cache so the
 * next frame asks again and gets the picture. **`underlayRaster`'s epoch exists
 * for this exact shape**, which is why nothing new was needed for it.
 */
const decoded = new Map<string, ImagePaint | null>();
const inFlight = new Set<string>();

/** ⚠ Detected once, and never assumed — see the header. */
const canDecode = (): boolean => typeof createImageBitmap === "function";

/**
 * Bytes in, a drawable picture out.
 *
 * ⚠⚠ **INJECTED, so that `load`'s never-rejects promise is testable.** The
 * default reaches `readFileBytes` and `createImageBitmap`, and **the test
 * runtime has no file to read and no bitmap decoder** — so with the decode hard-coded the failure paths
 * below could only ever be asserted about by reading them, which is the wall
 * another session hit with a guard inside a click handler: *a decision made
 * where the suite cannot reach it cannot be tested, only described.*
 */
export type ImageDecode = (path: string) => Promise<ImagePaint>;

const defaultDecode: ImageDecode = async (path) => {
  const bytes = await readFileBytes(path);
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  return bitmap as unknown as ImagePaint;
};

let decode: ImageDecode = defaultDecode;

/**
 * ⚠⚠ **NEVER REJECTS**, which is what the `void-safe:` annotation at its call
 * site claims and what `imageHostNeverRejects.test.ts` proves. Every failure —
 * a moved file, a format the engine will not decode, a host with no filesystem —
 * lands in the same cached null, because all three are the same answer to a
 * renderer that can only draw a picture or a frame.
 */
async function load(def: ImageDefinition): Promise<void> {
  try {
    decoded.set(def.id, await decode(def.path));
  } catch {
    /**
     * ⚠ A file that has moved, a format the engine will not decode, or a host
     * with no filesystem. **All three are the same answer to the renderer** —
     * null, and the placeholder — and none of them is an error a drafter can act
     * on from here. The panel is where a missing file gets named.
     */
    decoded.set(def.id, null);
  } finally {
    inFlight.delete(def.id);
    // ⚠ Even on failure: the cached null must replace the "not started" null, or
    // the next frame starts the same doomed read again.
    invalidateImageRasters();
  }
}

/**
 * Install the painter.
 *
 * ⚠⚠ **A no-op where the platform cannot decode**, rather than installing one
 * that always answers null. The difference is legible: `imagePainter()` being
 * null says *no reader in this build*, which is a state the renderer and the
 * tests already understand.
 */
export function installImageHost(decoder?: ImageDecode): void {
  // ⚠ An explicit decoder is a test's, and it bypasses the platform check for
  // the reason the check exists: the capability question is about the SHIPPING
  // runtime, and a caller supplying its own decoder has already answered it.
  if (!decoder && !canDecode()) return;
  decode = decoder ?? defaultDecode;
  setImagePainter((def) => {
    const hit = decoded.get(def.id);
    if (hit !== undefined) return hit;
    if (!inFlight.has(def.id)) {
      inFlight.add(def.id);
      void load(def); // void-safe: load — see imageHostNeverRejects.test.ts
    }
    return null;
  });
}

/** ⚠ Tests only: restore the platform decoder and forget every picture. */
export function resetImageHost(): void {
  decode = defaultDecode;
  decoded.clear();
  inFlight.clear();
  setImagePainter(null);
  invalidateImageRasters();
}

/**
 * Forget one definition's decoded picture — what RELOAD calls.
 *
 * ⚠ Keyed by id rather than clearing everything, because two placements share a
 * definition and reloading one file must not throw away the others.
 */
export function forgetImage(id: string): void {
  decoded.delete(id);
  inFlight.delete(id);
  invalidateImageRasters();
}
