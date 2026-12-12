// @ts-expect-error no @types/node in this app tsconfig; see `privateRoot.ts`.
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
  type DwgPageEntry,
  type DwgSection,
} from "../io/convert/dwg";

/**
 * **The DWGs written by the reference application that ARE in the repository** — the
 * public witnesses that stand in, where they can, for the real-drawing extracts that
 * moved to the private root on 2026-10-10 (`privateRoot.ts`).
 *
 * All six are AC1032 and every byte of them was written by the reference application:
 *
 * - the four `refapp-resaved-*` files are the reference application's 2027 release's
 *   re-saves of Draft's own sample (`fixtures/dwg/PROVENANCE.md`) — its encoding of
 *   Draft's content;
 * - the two `library-*` files are the real library model, drawn in the reference
 *   application: 7,517 LINEs, 1,438 ARCs, 995 CIRCLEs, 532 LWPOLYLINEs, 200 INSERTs
 *   and 74 HATCHes in the final model alone. They were ruled publishable on 2026-10-10.
 *
 * ⚠⚠ **What they cannot stand in for, stated.** None is AC1024 or AC1027, so the R2010
 * and R2013 generations have no public witness written by the reference application at
 * all. And none holds a VIEWPORT, LEADER, MULTILEADER, IMAGE, WIPEOUT, old-style POLYLINE
 * or an xref.
 */
export const PUBLIC_REFAPP_DWGS = [
  "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-blocks-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-curves-AC1032.dwg",
  "fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg",
  "fixtures/dwg/library-final-model-AC1032.dwg",
  "fixtures/dwg/library-sketch-solids-AC1032.dwg",
] as const;

/** One object as the object map places it. */
export interface PublicDwgObject {
  handle: number;
  type: number;
  /** Preamble to the end of the handle stream — the bytes the extracts called a blob. */
  data: Uint8Array;
  /** The same with §20.2's two CRC bytes after it. */
  withCrc: Uint8Array;
}

export interface PublicDwg {
  path: string;
  bytes: Uint8Array;
  version: string;
  pages: DwgPageEntry[];
  sectionMap: DwgSection[];
  /** Where the page map and the section map pages start in the file. */
  systemPages: number[];
  section(name: string): Uint8Array;
  objects: PublicDwgObject[];
}

const cache = new Map<string, PublicDwg>();

/**
 * Open one of `PUBLIC_REFAPP_DWGS` (a repo-relative path) through Draft's own container
 * reader. ⚠ That reader is under test elsewhere; this is its CONSUMER, so a defect in it
 * fails here loudly rather than being assumed away.
 */
export function openPublicDwg(path: string): PublicDwg {
  const hit = cache.get(path);
  if (hit) return hit;
  const bytes = new Uint8Array(readFileSync(path) as Uint8Array);
  const version = String.fromCharCode(...bytes.subarray(0, 6));
  const system = readDwgSystemHeader(bytes);
  if (!system) throw new Error(`${path}: no system header`);
  const pages = readDwgPageMap(bytes, system.pageMapAddress);
  if (!pages) throw new Error(`${path}: no page map`);
  const sectionMapAt = pages.find((p) => p.number === system.sectionMapId)?.address;
  const sectionMap = sectionMapAt === undefined ? null : readDwgSectionMap(bytes, sectionMapAt);
  if (!sectionMap || sectionMapAt === undefined) throw new Error(`${path}: no section map`);
  const sections = new Map<string, Uint8Array>();
  const section = (name: string): Uint8Array => {
    const got = sections.get(name);
    if (got) return got;
    const entry = sectionMap.find((s) => s.name === name);
    const out = entry ? assembleDwgSection(bytes, pages, entry) : null;
    if (!out) throw new Error(`${path}: section ${name} does not assemble`);
    sections.set(name, out);
    return out;
  };
  const stream = section("AcDb:AcDbObjects");
  const objects: PublicDwgObject[] = [];
  for (const row of readDwgObjectMap(section("AcDb:Handles")) ?? []) {
    const p = readDwgObjectPreamble(stream.subarray(row.offset, row.offset + 32), 0, true);
    if (!p) throw new Error(`${path}: no object preamble at handle 0x${row.handle.toString(16)}`);
    const size = Math.floor((p.dataAt - 10) / 8) + p.size;
    objects.push({
      handle: row.handle,
      type: p.type,
      data: stream.subarray(row.offset, row.offset + size),
      withCrc: stream.subarray(row.offset, row.offset + size + 2),
    });
  }
  const opened: PublicDwg = {
    path,
    bytes,
    version,
    pages,
    sectionMap,
    systemPages: [system.pageMapAddress, sectionMapAt],
    section,
    objects,
  };
  cache.set(path, opened);
  return opened;
}

/** Every object of `type` across the public files, with the file it came from. */
export function publicObjectsOfType(type: number): (PublicDwgObject & { file: string })[] {
  return PUBLIC_REFAPP_DWGS.flatMap((path) =>
    openPublicDwg(path)
      .objects.filter((o) => o.type === type)
      .map((o) => ({ ...o, file: path.slice(path.lastIndexOf("/") + 1) })),
  );
}
