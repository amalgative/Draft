import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { mergeDxfBytes } from "./mergeImport";
import { couldNotReadMessage, isEngineError } from "./readFailure";
import { readFailureMessage } from "./fileCommands";
import { decodeTextDxf, textDxfEncoding } from "../../io/dxfBinary";
import { importDxfWithEveryBlock } from "../../io/dxfImport";
import { createDrawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

/**
 * ⛔⛔ **"Could not read …/ezdxf-dimstyles.dxf: Type error"** — the AppImage,
 * 2026-10-20, on a file every vitest run had imported.
 *
 * ⚠⚠ **The cause was not WebKitGTK's.** vitest read the fixture as TEXT
 * (`readFileSync(…, "utf8")`, which replaces a bad byte silently); the app
 * reads BYTES and `mergeDxfBytes` decoded them as strict UTF-8 — and the file
 * is an R2000 DXF in `ANSI_1252`, with one `±` (byte `0xB1`) in a tolerance.
 * V8 throws there too; JavaScriptCore's message is only shorter. The engine was
 * merely where the drafter saw it. So these tests feed the file's BYTES through
 * the door the app takes; `tools/webkitProbe.py` does the same in WebKitGTK.
 *
 * ⚠ And the sentence a drafter read was the engine's — `readFailure.ts`.
 */

function merge(bytes: Uint8Array) {
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const drawing = createDrawing();
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `x${n++}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  const ok = mergeDxfBytes(ctx, bytes, "DXF", "/f/file.dxf");
  return { ok, said, drawing };
}

const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
/** A DXF with a header of `version` and `codepage`, and one TEXT whose value is `value`'s bytes. */
const dxf = (version: string | null, codepage: string | null, value: Uint8Array) =>
  join(
    ascii(
      [
        "0", "SECTION", "2", "HEADER",
        ...(version ? ["9", "$ACADVER", "1", version] : []),
        ...(codepage ? ["9", "$DWGCODEPAGE", "3", codepage] : []),
        "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES",
        "0", "TEXT", "8", "0", "10", "0", "20", "0", "40", "1", "1", "",
      ].join("\n"),
    ),
    value,
    ascii(["", "0", "ENDSEC", "0", "EOF", ""].join("\n")),
  );
const textOf = (drawing: ReturnType<typeof createDrawing>) =>
  ([...drawing.modelSpace().all()].find((e) => e.type === "text") as { content: string } | undefined)?.content;

describe("⛔⛔ a TEXT DXF's bytes are decoded by its own era — R2007+ UTF-8, before it its code page", () => {
  it("⛔⛔ the fixture the AppImage refused imports from its BYTES, its ± intact and its styles landed", () => {
    const bytes = new Uint8Array(readFileSync(new URL("../../../fixtures/ezdxf-dimstyles.dxf", import.meta.url)));
    // ⚠ The premise, held: the file IS cp1252, and strict UTF-8 refuses it.
    expect(() => new TextDecoder("utf-8", { fatal: true }).decode(bytes)).toThrow();
    expect(textDxfEncoding(bytes)).toEqual({ encoding: "windows-1252", fatal: false, stated: true });
    const { ok, said, drawing } = merge(bytes);
    expect(said.filter((s) => s.severity === "error")).toEqual([]);
    expect(ok).toBe(true);
    expect(drawing.dimStyles().map((s) => s.name)).toEqual(["Standard", "Ticks", "Open", "Lossy"]);
    /**
     * ⚠ The `±` lives in the file's `*D` dimension PICTURES, which a drawing no
     * longer keeps as blocks (0.6.7, `importBlocks.ts`) — so it is looked for
     * where the bytes are decoded, through the reader that keeps every block.
     */
    const decoded = decodeTextDxf(bytes);
    expect("text" in decoded).toBe(true);
    let k = 0;
    const every = importDxfWithEveryBlock((decoded as { text: string }).text, () => `e${++k}`);
    const texts = every.blocks.flatMap((b) => b.entities).filter((e) => e.type === "text") as { content: string }[];
    expect(texts.some((e) => e.content.includes("±"))).toBe(true);
  });

  it("⚠ an R2000 file in ANSI_1251 reads as Cyrillic, not as cp1252", () => {
    // "Дом" in windows-1251.
    const { ok, drawing } = merge(dxf("AC1015", "ANSI_1251", new Uint8Array([0xc4, 0xee, 0xec])));
    expect(ok).toBe(true);
    expect(textOf(drawing)).toBe("Дом");
  });

  it("⚠ an R2018 file is UTF-8, and one that is not is REFUSED — with a sentence, not the engine's words", () => {
    const good = merge(dxf("AC1032", null, new Uint8Array([0xc2, 0xb1])));
    expect([good.ok, textOf(good.drawing)]).toEqual([true, "±"]);
    const bad = merge(dxf("AC1032", null, new Uint8Array([0xb1])));
    expect(bad.ok).toBe(false);
    expect(bad.said).toEqual([{ text: t("fileImport.refuse.dxfNotUtf8", { path: "/f/file.dxf" }), severity: "error" }]);
    expect(bad.said[0]!.text).not.toMatch(/Type ?error|encoded data|utf-8 decod/i);
  });

  it("⚠ a file that states no version reads as UTF-8, and is REFUSED — by name, in a sentence — when it is not", () => {
    expect(decodeTextDxf(dxf(null, null, new Uint8Array([0xc2, 0xb0])))).toEqual({ text: expect.stringContaining("°") });
    expect(decodeTextDxf(dxf(null, null, new Uint8Array([0xb0])))).toEqual({ refused: "unknown" });
    const bad = merge(dxf(null, null, new Uint8Array([0xb0])));
    expect(bad.said).toEqual([{ text: t("fileImport.refuse.dxfEncodingUnknown", { path: "/f/file.dxf" }), severity: "error" }]);
  });
});

describe("⛔ an ENGINE's exception is not a sentence — IMPORT's and OPEN's read failures", () => {
  const quiet = <T>(f: () => T): T => {
    const was = console.error;
    console.error = () => {};
    try {
      return f();
    } finally {
      console.error = was;
    }
  };

  it("a TypeError reads as Draft's own sentence; the engine's text does not reach it", () => {
    const err = new TypeError("Type error");
    expect(isEngineError(err)).toBe(true);
    const said = quiet(() => couldNotReadMessage("/f/a.dxf", err));
    expect(said).toBe(t("file.refuse.couldNotReadUnexpected", { path: "/f/a.dxf" }));
    expect(said).not.toContain("Type error");
    // OPEN's door, the same way.
    expect(quiet(() => readFailureMessage("/f/a.amdr", err))).toBe(t("file.refuse.couldNotReadUnexpected", { path: "/f/a.amdr" }));
  });

  it("⚠ the platform's words and a catalogue sentence are KEPT — only the engine's own classes are replaced", () => {
    expect(couldNotReadMessage("/f/a.dxf", "No such file or directory (os error 2)")).toBe(
      t("file.refuse.couldNotRead", { path: "/f/a.dxf", error: "No such file or directory (os error 2)" }),
    );
    const chosen = new Error("already a sentence");
    expect(isEngineError(chosen)).toBe(false);
    expect(couldNotReadMessage("/f/a.dxf", chosen)).toBe(t("file.refuse.couldNotRead", { path: "/f/a.dxf", error: "already a sentence" }));
  });
});
