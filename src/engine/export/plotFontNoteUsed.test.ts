import { expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";
import { plotLayoutToPdf } from "./plotPdf";
import { createDrawing } from "../scene/drawing";
import { makeText } from "../scene/entity";
import { runUnless } from "../../testing/privateFixtures";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * ⛔ **Every PUBLISH said 'Font "Helvetica Neue" plotted as "Nimbus Sans"' over
 * PDFs with no text in them** (DRIVE nd1: `pdffonts` listed no font). The
 * pre-pass embeds every STYLE's face on purpose — the walk is synchronous and
 * `embedFont` is not — and it recorded the substitution there, at embedding,
 * for faces no plotted string ever used.
 *
 * The rule held here: **a font note is about what reached the paper.** A
 * substitution, or a licence that forbade embedding, is reported for a face
 * some plotted text was actually drawn in, and for no other.
 */

/** Any real font file off this machine; the loader is a stub, so which does not matter. */
function anyRealFont(): Uint8Array | null {
  for (const path of [
    "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
    "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
    "/usr/share/fonts/google-noto/NotoSans-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "C:/Windows/Fonts/arial.ttf",
  ]) {
    try {
      return new Uint8Array(readFileSync(path));
    } catch {
      /* try the next */
    }
  }
  return null;
}
const anyFont = anyRealFont();

/** The shipped Standard style's stack, which the drive's notes named. */
const STANDARD = '"Helvetica Neue", Helvetica, Arial, sans-serif';

/** A sheet whose first style asks for `family`, with or without a text on it. */
function sheet(family: string, withText: boolean) {
  const d = createDrawing();
  const layout = d.layouts()[0]!;
  d.setTextStyles(d.textStyles().map((st, i) => (i === 0 ? { ...st, font: family } : st)) as never);
  if (withText) layout.space.put(makeText("t", { x: 1, y: 1 }, "ABC", 0.5, "0"));
  return { d, layout };
}

/** The same file with its OS/2 `fsType` set — Restricted License is 0x0002. */
function withFsType(bytes: Uint8Array, value: number): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const tables = view.getUint16(4);
  for (let i = 0; i < tables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(...out.subarray(rec, rec + 4));
    if (tag === "OS/2") view.setUint16(view.getUint32(rec + 8) + 8, value);
  }
  return out;
}

runUnless(!anyFont && "no installed font this test knows is found on this machine").describe("⛔ a font note names only a face plotted text used", () => {
  const plot = async (withText: boolean, matched = "Nimbus Sans", bytes = anyFont!) => {
    setLanguageSource(() => "en-US");
    try {
      const { d, layout } = sheet(STANDARD, withText);
      return (await plotLayoutToPdf(d, layout, { loadFont: async () => ({ matched, bytes }) })).degraded;
    } finally {
      resetLanguageSource();
    }
  };

  test("⛔ a sheet with NO text says nothing about a substitution", async () => {
    expect((await plot(false)).join(" | ")).not.toMatch(/plotted as/);
  });

  test("⚠ the control: the same style, with a text drawn in it, IS reported", async () => {
    expect((await plot(true)).join(" | ")).toMatch(/Helvetica Neue.*plotted as.*Nimbus Sans/);
  });

  test("⛔ a restricted face nothing plotted in is not reported either", async () => {
    const restricted = withFsType(anyFont!, 0x0002);
    expect((await plot(false, "Nimbus Sans", restricted)).join(" | ")).not.toMatch(/permit embedding/);
  });

  test("⚠ the control: a restricted face that plotted text IS reported", async () => {
    const restricted = withFsType(anyFont!, 0x0002);
    expect((await plot(true, "Nimbus Sans", restricted)).join(" | ")).toMatch(/permit embedding/);
  });
});
