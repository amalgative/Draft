import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { rememberFile, type ChosenFile } from "../../ipc/browserFiles";
import { convertHost } from "../../io/convert/host";
import { importFormatFor } from "./importFormats";
import { startFromDwgTemplate } from "./templateCommands";
import { describeFile } from "./convertCommands";
import { readDwgInto } from "./readDwg";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandContext } from "../types";
import fixture from "../../../fixtures/dxf-binary-ezdxf.json";

/**
 * ## ⛔⛔ Every door that reads a DWG reads it with Draft's own code
 *
 * **Ruled 2026-10-19: Draft never runs an outside program to open a file.**
 * Until then every DWG door first asked the host for an optional external
 * converter and preferred its output when one was installed. The hook, its host
 * effects and its Rust commands were removed, and this file holds what the
 * drafter must still get: every DWG version Draft supports, through every door
 * that reads one, plus a binary DXF at the DWG door — which the hook used to
 * take, and REFUSE when no converter was installed.
 *
 * ⚠ The REAL host (`convertHost()`), not a scripted one: the point is the doors
 * as shipped. vitest is the browser branch, so a file is REMEMBERED as the
 * picker remembers one and handed to the door as its token.
 *
 * ⚠ The doors: IMPORT and DWGIN are one row (`importFormatFor("dwg")`), NEW
 * FROM TEMPLATE reads a `.dwt` through `startFromDwgTemplate`, and IDENTIFY
 * describes without importing. **OPEN reads no DWG** — it refuses one by name and
 * names IMPORT (the ruling of 2026-09-09), which `openRouting.test.ts` holds.
 * R2007 (AC1021) is witnessed in `readDwgR2007.test.ts` from the private root.
 */

const chosen = (name: string, bytes: Uint8Array): ChosenFile => ({
  name,
  arrayBuffer: async () => bytes.slice().buffer,
});

const fileBytes = (path: string) => new Uint8Array(readFileSync(path) as ArrayLike<number>);

function target() {
  const drawing = new Drawing("d", "Into");
  const said: { text: string; kind: string }[] = [];
  const echo = (text: string, kind = "info") => said.push({ text, kind });
  const ctx = {
    drawing,
    history: historyFor(drawing),
    echo,
    refuse: (text: string) => said.push({ text, kind: "error" }),
    nextId: () => drawing.nextId(),
  } as unknown as CommandContext;
  return { drawing, said, ctx };
}

const errors = (said: { text: string; kind: string }[]) =>
  said.filter((s) => s.kind === "error").map((s) => s.text);

/** One per container generation Draft reads, all committed fixtures. */
const VERSIONS = [
  ["AC1015 (2000)", "fixtures/dwg/library-final-model-AC1015.dwg"],
  ["AC1018 (2004)", "fixtures/dwg/library-final-model-AC1018.dwg"],
  ["AC1032 (2018)", "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg"],
] as const;

const SMALL = "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg";

describe("⛔ every supported DWG version lands through the shared read, with the real host", () => {
  it.each(VERSIONS)("%s", async (_name, file) => {
    const path = rememberFile(chosen("plan.dwg", fileBytes(file)));
    const { drawing, said, ctx } = target();
    const ok = await readDwgInto(ctx, path, convertHost());

    expect(ok, said.map((s) => s.text).join("\n")).toBe(true);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount).toBeGreaterThan(0);
  }, 180_000);
});

describe("⛔ every door that reads a DWG lands it", () => {
  it("IMPORT and DWGIN (one row)", async () => {
    const path = rememberFile(chosen("plan.dwg", fileBytes(SMALL)));
    const { drawing, said, ctx } = target();
    expect(await importFormatFor("dwg")!.importFrom(ctx, path)).toBe(true);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount).toBeGreaterThan(0);
  }, 60_000);

  it("NEW FROM TEMPLATE, for a .dwt", async () => {
    const path = rememberFile(chosen("office.dwt", fileBytes(SMALL)));
    const { drawing, said } = target();
    const into = {
      drawing,
      history: historyFor(drawing),
      echo: (text: string, kind = "info") => said.push({ text, kind }),
    } as Parameters<typeof startFromDwgTemplate>[0];
    expect(await startFromDwgTemplate(into, path)).toBe(true);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount).toBeGreaterThan(0);
  }, 60_000);

  it("IDENTIFY names the release, and nothing is an error", async () => {
    const path = rememberFile(chosen("plan.dwg", fileBytes(SMALL)));
    const { said, ctx } = target();
    await describeFile(ctx as Parameters<typeof describeFile>[0], path);
    expect(said.map((s) => s.text).join("\n")).toMatch(/2018/);
    expect(errors(said)).toEqual([]);
  });
});

describe("⛔ a binary DXF at the DWG door is read by Draft itself", () => {
  /**
   * ⚠ ezdxf's own binary DXF, the witness `dxfBinary.test.ts` reads. It reached
   * this door when IMPORT found it by content (`importExtensionFor` routes
   * `dxf-binary` here) or when it was named `.dwg`, and was refused with no
   * converter installed until 2026-10-19.
   */
  it("lands through the IMPORT/DWGIN row", async () => {
    const bin = atob(fixture.r2010.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = bin.charCodeAt(i);
    const path = rememberFile(chosen("binary.dwg", bytes));
    const { drawing, said, ctx } = target();
    expect(await importFormatFor("dwg")!.importFrom(ctx, path)).toBe(true);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount).toBeGreaterThan(0);
  });
});
