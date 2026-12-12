/**
 * ⛔ The DESKTOP IMPORT of a DXF, run inside WebKitGTK by `webkitProbe.py`.
 *
 * ⚠⚠ **Why this exists: `fixtures/ezdxf-dimstyles.dxf` imported in every
 * vitest run and FAILED in the AppImage** — *"Could not read …: Type error"*,
 * 2026-10-20. vitest read the file as TEXT; the app reads BYTES and decodes
 * them in `mergeDxfBytes`, which decoded an R2000 cp1252 file as strict UTF-8
 * and threw at its one `±`. The path the app takes, in the engine the app
 * ships, is what this runs: the file's own bytes, through `mergeDxfBytes`,
 * into a fresh drawing.
 *
 * Bundled by esbuild at probe time; the page hands it the bytes as latin-1 so
 * every byte survives the trip intact.
 */
import { mergeDxfBytes } from "../src/commands/file/mergeImport";
import { decodeTextDxf } from "../src/io/dxfEncoding";
import { createDrawing } from "../src/engine/scene/drawing";
import { History } from "../src/engine/commands/history";

declare const window: { __IMPORT__?: (latin1: string, path: string) => unknown };

window.__IMPORT__ = (latin1: string, path: string) => {
  const bytes = new Uint8Array(latin1.length);
  for (let i = 0; i < latin1.length; i++) bytes[i] = latin1.charCodeAt(i) & 0xff;
  const said: { text: string; severity: string }[] = [];
  let n = 0;
  const drawing = createDrawing();
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `w${n++}`,
    echo: (text: string, severity?: string) => said.push({ text, severity: severity ?? "info" }),
  };
  try {
    const ok = mergeDxfBytes(ctx as never, bytes, "DXF", path);
    const texts = drawing
      .blocks()
      .flatMap((b) => b.entities)
      .filter((e) => e.type === "text")
      .map((e) => (e as { content?: string }).content ?? "");
    // ⚠ The `±` lives only in a dimension's anonymous `*D` picture, which IMPORT
    // no longer keeps (fix/087: Draft draws its own dimensions), so the drawing
    // cannot witness it. The decode is what failed in this engine; ask it directly.
    const decoded = decodeTextDxf(bytes);
    const decodedPlusMinus = "text" in decoded && decoded.text.includes("\u00b1");
    return { ok, said, dimStyles: drawing.dimStyles().map((s) => s.name), texts, decodedPlusMinus };
  } catch (e) {
    return { ok: false, said, threw: String(e), stack: (e as Error)?.stack ?? null };
  }
};
