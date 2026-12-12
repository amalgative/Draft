import { afterEach, describe, expect, it } from "vitest";
import { installImageHost, resetImageHost, forgetImage, type ImageDecode } from "./imageHost";
import { imagePaint, imagePainter, invalidateImageRasters } from "../engine/render/imageRaster";
import type { ImageDefinition } from "../engine/scene/image";

/**
 * ⚠⚠ **THE TEST BEHIND A `void-safe:` ANNOTATION.**
 *
 * `installImageHost`'s painter does `void load(def)`, and the floating-promise
 * guard's own header is explicit about what that annotation is worth: *"It
 * counts annotations. It cannot read them. `// void-safe:` is a CLAIM by the
 * author that the function catches. An annotation on a function that throws
 * downgrades a real defect."*
 *
 * **So the claim is proved here rather than asserted there.**
 *
 * ⚠ And the decode is INJECTED for the reason this file exists at all: the real
 * one reaches `readFileBytes` and `createImageBitmap`, **neither of which can
 * answer in the test runtime**, so with it hard-coded these paths could only be
 * described. That is the wall another session hit with a decision inside a click
 * handler — *a decision made where the suite cannot reach it cannot be tested.*
 */

const def = (id: string): ImageDefinition => ({
  id,
  path: `/pictures/${id}.png`,
  size: { width: 8, height: 8 },
  loaded: true,
});

const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => resetImageHost());

describe("⚠⚠ the load never rejects, whatever the decode does", () => {
  it("⚠⚠ a decode that THROWS leaves a cached null, not an unhandled rejection", async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (e: unknown) => rejections.push(e);
    /**
     * ⚠ The repository's convention for reaching Node from an app test — see
     * `chooserDrift.test.ts`. The app tsconfig carries no `@types/node` on
     * purpose, because app CODE must not reach for one.
     *
     * ⚠⚠ Vitest also fails a test on an unhandled rejection by itself, so this
     * listener is belt AND braces — but it is the belt: it makes the assertion
     * about the rejection EXPLICIT rather than relying on the runner's default
     * staying what it is.
     */
    // @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
    process.on("unhandledRejection", onUnhandled);
    try {
      installImageHost(() => Promise.reject(new Error("file has moved")));
      const d = def("gone");
      expect(imagePaint(d)).toBeNull();
      await settle();
      invalidateImageRasters();
      // ⚠ Still null — and the point is that it is null from a CAUGHT failure
      // rather than from the load never having finished.
      expect(imagePaint(d)).toBeNull();
      expect(rejections, "the load rejected and the annotation is a lie").toEqual([]);
    } finally {
      // @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("⚠ a decode that throws SYNCHRONOUSLY is caught too", async () => {
    // ⚠ A different failure shape from a rejected promise, and `async` only
    // converts one of them — a decoder that throws before its first await would
    // escape a catch written for rejections alone.
    const bad: ImageDecode = () => {
      throw new Error("no filesystem");
    };
    installImageHost(bad);
    expect(imagePaint(def("sync"))).toBeNull();
    await settle();
    expect(imagePaint(def("sync"))).toBeNull();
  });

  it("⚠⚠ a FAILED decode is not retried on every frame", async () => {
    let calls = 0;
    installImageHost(() => {
      calls++;
      return Promise.reject(new Error("still gone"));
    });
    const d = def("gone");
    imagePaint(d);
    await settle();
    invalidateImageRasters();
    imagePaint(d);
    imagePaint(d);
    await settle();
    // ⚠ The cached null must replace the "not started" null, or a doomed read
    // restarts forever — which is why `load` invalidates in its `finally`.
    expect(calls).toBe(1);
  });
});

describe("⚠ and a decode that SUCCEEDS arrives on a later frame", () => {
  it("⚠⚠ null first, then the picture — the async-into-sync bridge", async () => {
    const paint = { width: 8, height: 8 } as unknown as Awaited<ReturnType<ImageDecode>>;
    installImageHost(() => Promise.resolve(paint));
    const d = def("ok");
    // The renderer cannot await a frame, so the first answer is null and the
    // placeholder is drawn.
    expect(imagePaint(d)).toBeNull();
    await settle();
    // ⚠ No manual invalidate here: `load` does it, which is what makes the
    // picture appear without the renderer being told to ask again.
    expect(imagePaint(d)).toBe(paint);
  });

  it("⚠ RELOAD forgets one definition and keeps the others", async () => {
    const seen: string[] = [];
    installImageHost((path) => {
      seen.push(path);
      return Promise.resolve({ width: 8, height: 8 } as never);
    });
    const a = def("a");
    const b = def("b");
    imagePaint(a);
    imagePaint(b);
    await settle();
    forgetImage("a");
    imagePaint(a);
    imagePaint(b);
    await settle();
    // ⚠ `a` twice and `b` once: two placements share a definition, so reloading
    // one file must not throw away the pictures of the others.
    expect(seen.filter((p) => p.includes("/a."))).toHaveLength(2);
    expect(seen.filter((p) => p.includes("/b."))).toHaveLength(1);
  });

  it("⚠ with no decoder and no platform support, nothing is installed at all", () => {
    // ⚠⚠ `imagePainter()` being null says *no reader in this build*, which the
    // renderer and every headless test already understand — a painter that
    // always answered null would be a reader that is there and useless.
    resetImageHost();
    installImageHost();
    expect(imagePainter()).toBeNull();
  });
});
