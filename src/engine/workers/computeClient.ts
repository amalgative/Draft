import type { Drawing } from "../scene/drawing";
import { failureText } from "../../failureText";
import type { EntityId } from "../scene/entity";
import type { FdmPrintSettings } from "../cam/fdmPrint";
import type { DxfImportResult } from "../../io/dxfImport";
import type { DwgImportResult } from "../../io/dwgImport";
import type { DwgExportOptions, DwgExportResult } from "../../io/dwgExport";
import {
  extractFdmPlatePayload,
  slicePlatePayloadForFdm,
  sliceToGcode,
  type FdmSliceResult,
} from "../cam/fdmSlicer";
import type { ComputeWorkerRequest, ComputeWorkerResponse } from "./computeWorker";

interface PendingJob {
  readonly resolve: (res: ComputeWorkerResponse) => void;
  readonly reject: (err: Error) => void;
}

let sharedWorker: Worker | null = null;
let workerFailed = false;
let nextJobId = 1;
const pending = new Map<number, PendingJob>();

/** True when running in a browser/webview environment that supports module Web Workers. */
export function canUseComputeWorker(): boolean {
  if (workerFailed) return false;
  if (typeof Worker !== "function") return false;
  // In Vitest/jsdom, `Worker` is undefined (or mocked); guard against Node-only environments.
  if (typeof window === "undefined") return false;
  return true;
}

function getWorker(): Worker | null {
  if (!canUseComputeWorker()) return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL("./computeWorker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (ev: MessageEvent<ComputeWorkerResponse>) => {
      const msg = ev.data;
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      if (msg.ok) job.resolve(msg);
      else job.reject(new Error(msg.error));
    };
    w.onerror = () => {
      workerFailed = true;
      sharedWorker = null;
      for (const [, job] of pending) {
        job.reject(new Error("worker_error"));
      }
      pending.clear();
    };
    sharedWorker = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

function postJob(
  req: ComputeWorkerRequest,
  transfer?: Transferable[],
): Promise<ComputeWorkerResponse> {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error("worker_unavailable"));
  }
  return new Promise<ComputeWorkerResponse>((resolve, reject) => {
    pending.set(req.id, { resolve, reject });
    try {
      if (transfer && transfer.length > 0) w.postMessage(req, transfer);
      else w.postMessage(req);
    } catch (err) {
      pending.delete(req.id);
      reject(new Error(failureText(err)));
    }
  });
}

/** Terminate the background compute worker (used on app teardown or test reset). */
export function terminateComputeWorker(): void {
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // Ignore cleanup errors
    }
    sharedWorker = null;
  }
  pending.clear();
}

/**
 * Slice a drawing for FDM 3D printing off the UI main thread when Web Workers
 * are available, with a seamless synchronous fallback in test/headless hosts.
 */
export async function sliceFdmAsync(
  drawing: Drawing | undefined,
  settings: FdmPrintSettings,
): Promise<FdmSliceResult> {
  const payload = extractFdmPlatePayload(drawing, settings);
  if (!canUseComputeWorker()) {
    return slicePlatePayloadForFdm(payload, settings);
  }
  // Keep a backup copy only if worker boot fails before first message.
  const coordsCopy = new Float32Array(payload.triCoords);
  try {
    const id = nextJobId++;
    const res = await postJob(
      { id, kind: "fdmSlice", payload, settings },
      [payload.triCoords.buffer],
    );
    if (res.ok && res.kind === "fdmSlice") return res.result;
  } catch {
    // Fallback to in-process slicing if worker fails
  }
  return slicePlatePayloadForFdm({ ...payload, triCoords: coordsCopy }, settings);
}

/**
 * Generate Marlin G-code off the UI main thread when Web Workers are available.
 */
export async function sliceToGcodeAsync(
  slice: FdmSliceResult,
  settings: FdmPrintSettings,
): Promise<{ readonly gcode: string; readonly lineCount: number; readonly layerCount: number }> {
  if (!canUseComputeWorker()) {
    return sliceToGcode(slice, settings);
  }
  try {
    const id = nextJobId++;
    const res = await postJob({ id, kind: "fdmGcode", slice, settings });
    if (res.ok && res.kind === "fdmGcode") return res.result;
  } catch {
    // Fallback
  }
  return sliceToGcode(slice, settings);
}

/**
 * Remap temporary worker-minted entity IDs (`w_dxf_*` / `w_dwg_*`) onto the
 * main drawing's handle sequence via `nextId()` without losing references.
 */
function remapWorkerIds<T>(value: T, prefix: string, nextId: () => EntityId): T {
  const map = new Map<string, string>();
  const mapId = (id: string): string => {
    if (!id.startsWith(prefix)) return id;
    let mapped = map.get(id);
    if (!mapped) {
      mapped = nextId();
      map.set(id, mapped);
    }
    return mapped;
  };
  const visit = (node: unknown): unknown => {
    if (typeof node === "string") return node.startsWith(prefix) ? mapId(node) : node;
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = visit(v);
      }
      return out;
    }
    return node;
  };
  return visit(value) as T;
}

/**
 * Parse DXF text off the UI main thread when Web Workers are available,
 * remapping minted IDs onto `nextId()` and falling back synchronously in tests.
 */
export async function importDxfAsync(
  text: string,
  nextId: () => EntityId,
): Promise<DxfImportResult> {
  if (!canUseComputeWorker()) {
    const { importDxf } = await import("../../io/dxfImport");
    return importDxf(text, nextId);
  }
  try {
    const id = nextJobId++;
    const res = await postJob({ id, kind: "importDxf", text });
    if (res.ok && res.kind === "importDxf" && res.result) {
      return remapWorkerIds(res.result as DxfImportResult, "w_dxf_", nextId);
    }
  } catch {
    // Fallback to main thread
  }
  const { importDxf } = await import("../../io/dxfImport");
  return importDxf(text, nextId);
}

/**
 * Parse DWG bytes off the UI main thread when Web Workers are available,
 * remapping minted IDs onto `nextId()` and falling back synchronously in tests.
 */
export async function importDwgAsync(
  bytes: Uint8Array,
  nextId: () => EntityId,
): Promise<DwgImportResult | null> {
  if (!canUseComputeWorker()) {
    const { importDwg } = await import("../../io/dwgImport");
    return importDwg(bytes, nextId);
  }
  try {
    const id = nextJobId++;
    const copy = bytes.slice();
    const res = await postJob({ id, kind: "importDwg", bytes: copy }, [copy.buffer]);
    if (res.ok && res.kind === "importDwg") {
      return res.result ? remapWorkerIds(res.result as DwgImportResult, "w_dwg_", nextId) : null;
    }
  } catch {
    // Fallback to main thread
  }
  const { importDwg } = await import("../../io/dwgImport");
  return importDwg(bytes, nextId);
}

/**
 * Export a drawing to DWG bytes off the UI main thread when Web Workers are
 * available, falling back synchronously in headless/test hosts.
 */
export async function exportDwgAsync(
  drawing: Drawing,
  options: DwgExportOptions = {},
): Promise<DwgExportResult> {
  if (!canUseComputeWorker()) {
    const { exportDwg } = await import("../../io/dwgExport");
    return exportDwg(drawing, options);
  }
  try {
    const { serialize } = await import("../../io/amdr");
    const dtoJson = JSON.stringify(serialize(drawing));
    const id = nextJobId++;
    const res = await postJob({ id, kind: "exportDwg", dtoJson, options: options as Record<string, unknown> });
    if (res.ok && res.kind === "exportDwg") {
      return res.result as DwgExportResult;
    }
  } catch {
    // Fallback to main thread
  }
  const { exportDwg } = await import("../../io/dwgExport");
  return exportDwg(drawing, options);
}
