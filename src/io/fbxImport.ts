import { emptyMeshReport, finalizeMeshBodies, type MeshBodies } from "./meshImport";
import { extractBodiesFromThreeGroup } from "./threeMaterialExtract";

/**
 * FBX 3D scene importer (`.fbx`, binary & ASCII) powered by Three.js's bundled
 * `FBXLoader` (lazy dynamic import — zero new npm dependencies).
 *
 * Converts Y-up geometry to Draft Z-up and extracts PBR materials/textures via
 * `threeMaterialExtract.ts`. Never throws on malformed input.
 */

export type FbxRefusal = "notFbx" | "corrupt";

export type FbxOutcome =
  | { readonly ok: true; readonly value: MeshBodies }
  | { readonly ok: false; readonly refusal: FbxRefusal };

function startsWithAscii(bytes: Uint8Array, text: string): boolean {
  if (bytes.length < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export function looksLikeFbx(bytes: Uint8Array): boolean {
  if (bytes.length < 18) return false;
  if (startsWithAscii(bytes, "Kaydara FBX Binary")) return true;
  const headLen = Math.min(bytes.length, 1024);
  let head = "";
  for (let i = 0; i < headLen; i++) head += String.fromCharCode(bytes[i]!);
  return /^\s*;\s*FBX\b/i.test(head) || /\bFBXHeaderExtension\s*\{/.test(head);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function readFbx(bytes: Uint8Array): Promise<FbxOutcome> {
  if (!looksLikeFbx(bytes)) {
    return { ok: false, refusal: "notFbx" };
  }

  let group: import("three").Group;
  try {
    const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
    const loader = new FBXLoader();
    group = loader.parse(toArrayBuffer(bytes), "");
  } catch {
    return { ok: false, refusal: "corrupt" };
  }

  const report = emptyMeshReport();
  const { bodies, materials } = extractBodiesFromThreeGroup(group, "fbx", "fbx", report);
  return finalizeMeshBodies(bodies, report, materials) as FbxOutcome;
}
