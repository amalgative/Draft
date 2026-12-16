/**
 * Lightweight zero-dependency ZIP / OPC container reader (methods 0 store & 8 deflate).
 *
 * Used for `.dwfx` (OPC/XPS packages) and `.dwf` v6 ZIP packages. Never throws
 * on corrupt or truncated input — returns structured refusals so importers can
 * report honest errors without uncaught exceptions.
 */

const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

export type ZipReadRefusal = "notZip" | "truncated" | "unsupportedMethod" | "tooLarge" | "corrupt";

export type ZipReadResult =
  | { readonly ok: true; readonly entries: Map<string, Uint8Array> }
  | { readonly ok: false; readonly refusal: ZipReadRefusal };

const utf8Decode = new TextDecoder("utf-8", { fatal: false });

function normalizeEntryName(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\/+/, "");
}

function findEocdOffset(view: DataView, len: number): number {
  if (len < 22) return -1;
  const minPos = Math.max(0, len - 65557);
  for (let i = len - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === len) return i;
    }
  }
  // Second pass without strict comment length match in case trailing bytes exist
  for (let i = len - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) return i;
  }
  return -1;
}

async function inflateRawBounded(compressed: Uint8Array, limit: number): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const writePromise = writer.write(copy).then(() => writer.close());
    // Consume readable concurrently so streams do not backpressure-deadlock.
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          await writePromise.catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
    await writePromise;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Read all files from a ZIP / OPC container into a normalized path map.
 * Directory entries (ending with `/`) are skipped.
 */
export async function readZipEntries(bytes: Uint8Array): Promise<ZipReadResult> {
  if (bytes.length < 22) return { ok: false, refusal: "notZip" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocdOffset(view, bytes.length);
  if (eocd < 0) return { ok: false, refusal: "notZip" };

  const totalEntries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > bytes.length || cdOffset > eocd) {
    return { ok: false, refusal: "truncated" };
  }

  const entries = new Map<string, Uint8Array>();
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdEnd) return { ok: false, refusal: "truncated" };
    if (view.getUint32(cursor, true) !== CD_SIG) return { ok: false, refusal: "corrupt" };

    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const lfhOffset = view.getUint32(cursor + 42, true);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdEnd) {
      return { ok: false, refusal: "truncated" };
    }
    const rawName = utf8Decode.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const name = normalizeEntryName(rawName);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith("/")) continue;
    if (uncompSize > MAX_ENTRY_BYTES || compSize > MAX_ENTRY_BYTES) {
      return { ok: false, refusal: "tooLarge" };
    }
    if (lfhOffset + 30 > bytes.length) return { ok: false, refusal: "truncated" };
    if (view.getUint32(lfhOffset, true) !== LFH_SIG) return { ok: false, refusal: "corrupt" };

    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    if (dataStart + compSize > bytes.length) return { ok: false, refusal: "truncated" };

    const slice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, slice.slice());
    } else if (method === 8) {
      const inflated = await inflateRawBounded(slice, MAX_ENTRY_BYTES);
      if (!inflated) return { ok: false, refusal: "corrupt" };
      entries.set(name, inflated);
    } else {
      return { ok: false, refusal: "unsupportedMethod" };
    }
  }

  return { ok: true, entries };
}
