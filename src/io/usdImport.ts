import { emptyMeshReport, finalizeMeshBodies, type MeshBodies } from "./meshImport";
import { extractBodiesFromThreeGroup } from "./threeMaterialExtract";

/**
 * OpenUSD importer (`.usd`, `.usda`, `.usdc`, `.usdz`) powered by Three.js's
 * bundled `USDLoader` (zero new npm packages).
 *
 * Normalizes USD `upAxis` (`Y` or `Z`) into Amalgative Draft's Z-up CAD frame,
 * extracts PBR materials & embedded textures, and follows `gltfImport.ts`'s
 * `MeshBodies` contract. Never throws on bad input.
 */

export type UsdRefusal = "notUsd" | "corrupt";

export type UsdOutcome =
  | { readonly ok: true; readonly value: MeshBodies }
  | { readonly ok: false; readonly refusal: UsdRefusal };

function startsWithAscii(bytes: Uint8Array, text: string): boolean {
  if (bytes.length < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export function looksLikeUsd(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // Binary Crate (.usdc / .usd)
  if (startsWithAscii(bytes, "PXR-USDC")) return true;
  // ZIP archive (.usdz)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return true;
  }
  // ASCII (.usda / .usd)
  const headLen = Math.min(bytes.length, 512);
  let head = "";
  for (let i = 0; i < headLen; i++) head += String.fromCharCode(bytes[i]!);
  return /^\s*#usda\b/i.test(head);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function readUsd(bytes: Uint8Array): Promise<UsdOutcome> {
  if (!looksLikeUsd(bytes)) {
    return { ok: false, refusal: "notUsd" };
  }

  let group: import("three").Group;
  try {
    const { USDLoader } = await import("three/examples/jsm/loaders/USDLoader.js");
    const loader = new USDLoader();
    group = loader.parse(toArrayBuffer(bytes));
  } catch {
    return { ok: false, refusal: "corrupt" };
  }

  const report = emptyMeshReport();
  const { bodies, materials } = extractBodiesFromThreeGroup(group, "usd", "usd", report);
  return finalizeMeshBodies(bodies, report, materials) as UsdOutcome;
}
