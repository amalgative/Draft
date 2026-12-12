// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import {
  dwgFormatOf,
  dwgIsR2013Plus,
  readDwgObjectHead,
  readDwgObjectMap,
  readDwgObjectPreamble,
  type DwgObjectFormat,
} from "../convert/dwg";
import { DwgBits } from "../convert/dwgBits";
import { openDwgSections } from "../convert/dwgR2007";
import type { DwgWriteCommon, DwgWriteEed } from "../convert/dwgEntityWriter";

/**
 * A DWG's objects by handle, each EXACTLY as stored — its `MS`, its `MC` and
 * `size` bytes, which is what a writer returns — with the two CRC bytes after
 * it. The walk the re-save and material tests make, shared by the layout and
 * polyface tests so the slicing is written once.
 */
export interface DwgRawObject {
  handle: number;
  type: number;
  /** The object, without its CRC. */
  bytes: Uint8Array;
  /** The object and its two CRC bytes. */
  withCrc: Uint8Array;
}

export interface DwgOpened {
  version: string;
  fmt: DwgObjectFormat;
  r2013: boolean;
  objects: Map<number, DwgRawObject>;
  section(name: string): Uint8Array | null;
}

/** Opens a DWG from a path or its bytes. */
export function openDwgObjects(source: string | Uint8Array): DwgOpened {
  const bytes = typeof source === "string" ? new Uint8Array(readFileSync(source)) : source;
  const c = openDwgSections(bytes)!;
  const data = c.section("AcDb:AcDbObjects")!;
  const map = readDwgObjectMap(c.section("AcDb:Handles")!)!;
  const fmt = dwgFormatOf(c.version);
  const objects = new Map<number, DwgRawObject>();
  for (const row of map) {
    const p = readDwgObjectPreamble(data, row.offset, fmt);
    if (!p) continue;
    const probe = new DwgBits(data.subarray(row.offset));
    probe.ms();
    const msBytes = probe.position / 8;
    const mc = fmt.r2010 ? (probe.mc(), probe.position / 8 - msBytes) : 0;
    const length = msBytes + mc + p.size;
    objects.set(row.handle, {
      handle: row.handle,
      type: p.type,
      bytes: data.subarray(row.offset, row.offset + length),
      withCrc: data.subarray(row.offset, row.offset + length + 2),
    });
  }
  return { version: c.version, fmt, r2013: dwgIsR2013Plus(c.version), objects, section: (name) => c.section(name) };
}

/** An object exactly, cut from a fixture's concatenated bytes at `at`. */
export function dwgObjectAt(all: Uint8Array, at: number, fmt: DwgObjectFormat): DwgRawObject {
  const probe = new DwgBits(all.subarray(at));
  const size = probe.ms();
  const msBytes = probe.position / 8;
  const mc = fmt.r2010 ? (probe.mc(), probe.position / 8 - msBytes) : 0;
  const length = msBytes + mc + size;
  const head = readDwgObjectHead(new DwgBits(all.subarray(at)), fmt)!;
  return {
    handle: -1,
    type: head.type,
    bytes: all.subarray(at, at + length),
    withCrc: all.subarray(at, at + length + 2),
  };
}

/** Every reference in an object's handle stream, raw — code and value as spelled. */
export function dwgRawRefs(data: Uint8Array, fmt: DwgObjectFormat): { code: number; value: number }[] {
  const head = readDwgObjectHead(new DwgBits(data), fmt)!;
  const bits = new DwgBits(data);
  bits.position = head.handlesAt;
  const out: { code: number; value: number }[] = [];
  while (head.objectEnd - bits.position >= 8) {
    const r = bits.handle();
    out.push({ code: r.code, value: r.value });
  }
  return out;
}

/** The head every non-entity object carries, read verbatim. */
export function dwgObjectHeadVerbatim(
  data: Uint8Array,
  fmt: DwgObjectFormat,
  r2013: boolean,
): { handle: number; eed: DwgWriteEed[]; reactors: number; xdicMissing: boolean; r2013Bit: boolean } {
  const bits = new DwgBits(data);
  readDwgObjectHead(bits, fmt);
  const self = bits.handle();
  const eed: DwgWriteEed[] = [];
  for (let len = bits.bs(); len !== 0; len = bits.bs()) {
    const app = bits.handle();
    const bytes: number[] = [];
    for (let k = 0; k < len; k++) bytes.push(bits.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data: bytes });
  }
  const reactors = bits.bl();
  const xdicMissing = bits.b() === 1;
  const r2013Bit = r2013 ? bits.b() === 1 : false;
  return { handle: self.value, eed, reactors, xdicMissing, r2013Bit };
}

/**
 * §20.4.1's common entity data, VERBATIM — every field a writer needs to put
 * the same bits back, and `bits` left at the entity's own fields.
 *
 * ⚠ The fifth copy of `dwgEntityWriter.test.ts`'s decoder (those test files
 * export nothing); R2010+ only, which is every file it is handed.
 */
export function dwgCommonVerbatim(bits: DwgBits, r2013Plus: boolean): DwgWriteCommon {
  const sizeBytes = bits.ms();
  const handleStreamBits = bits.mc();
  const pair = bits.bb();
  const type = pair === 0 ? bits.rc() : pair === 1 ? bits.rc() + 0x1f0 : bits.rs() & 0xffff;
  const self = bits.handle();
  const eed: DwgWriteEed[] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    const app = bits.handle();
    const data: number[] = [];
    for (let k = 0; k < length; k++) data.push(bits.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data });
  }
  let graphics: number[] | null = null;
  if (bits.b() === 1) {
    const length = bits.bll();
    graphics = [];
    for (let k = 0; k < length; k++) graphics.push(bits.rc());
  }
  const entmode = bits.bb();
  const reactors = bits.bl();
  const xdicMissing = bits.b() === 1;
  const hasDsBinaryData = r2013Plus ? bits.b() === 1 : false;
  const color = bits.enc();
  const ltypeScale = bits.bd();
  const ltypeFlags = bits.bb();
  const plotstyleFlags = bits.bb();
  const materialFlags = bits.bb();
  const shadowFlags = bits.rc();
  const visualStyles: [boolean, boolean, boolean] = [bits.b() === 1, bits.b() === 1, bits.b() === 1];
  const invisibleRaw = bits.bs();
  const lineweight = bits.rc();
  return {
    preamble: { sizeBytes, handleStreamBits },
    type,
    handle: self.value,
    eed,
    graphics,
    entmode,
    reactors,
    xdicMissing,
    hasDsBinaryData,
    color: { index: color.index, rgb: color.rgb, transparency: color.transparency, book: color.book },
    ltypeScale,
    ltypeFlags,
    plotstyleFlags,
    materialFlags,
    shadowFlags,
    visualStyles,
    invisibleRaw,
    lineweight,
  };
}

/** Base64 to bytes, for the JSON fixtures. */
export function dwgFixtureBytes(b64: string): Uint8Array {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The first bit at which two byte runs differ, or -1. */
export function firstDifferingBit(a: Uint8Array, b: Uint8Array): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? -1;
    const y = b[i] ?? -1;
    if (x === y) continue;
    if (x < 0 || y < 0) return i * 8;
    for (let k = 0; k < 8; k++) if (((x >> (7 - k)) & 1) !== ((y >> (7 - k)) & 1)) return i * 8 + k;
  }
  return -1;
}
