import type { FdmPrintSettings } from "../cam/fdmPrint";
import { failureText } from "../../failureText";
import {
  slicePlatePayloadForFdm,
  sliceToGcode,
  type FdmPlatePayload,
  type FdmSliceResult,
} from "../cam/fdmSlicer";

export type ComputeWorkerRequest =
  | {
      readonly id: number;
      readonly kind: "fdmSlice";
      readonly payload: FdmPlatePayload;
      readonly settings: FdmPrintSettings;
    }
  | {
      readonly id: number;
      readonly kind: "fdmGcode";
      readonly slice: FdmSliceResult;
      readonly settings: FdmPrintSettings;
    }
  | {
      readonly id: number;
      readonly kind: "importDxf";
      readonly text: string;
    }
  | {
      readonly id: number;
      readonly kind: "importDwg";
      readonly bytes: Uint8Array;
    }
  | {
      readonly id: number;
      readonly kind: "exportDwg";
      readonly dtoJson: string;
      readonly options?: Record<string, unknown>;
    };

export type ComputeWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: "fdmSlice";
      readonly result: FdmSliceResult;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: "fdmGcode";
      readonly result: { readonly gcode: string; readonly lineCount: number; readonly layerCount: number };
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: "importDxf";
      readonly result: unknown;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: "importDwg";
      readonly result: unknown;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: "exportDwg";
      readonly result: unknown;
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly error: string;
    };

/**
 * Pure request dispatcher — exported so unit tests can exercise the worker
 * protocol directly without requiring a real browser Worker thread.
 */
export async function handleComputeRequest(
  req: ComputeWorkerRequest,
): Promise<ComputeWorkerResponse> {
  try {
    if (req.kind === "fdmSlice") {
      const result = slicePlatePayloadForFdm(req.payload, req.settings);
      return { id: req.id, ok: true, kind: "fdmSlice", result };
    }
    if (req.kind === "fdmGcode") {
      const result = sliceToGcode(req.slice, req.settings);
      return { id: req.id, ok: true, kind: "fdmGcode", result };
    }
    if (req.kind === "importDxf") {
      const { importDxf } = await import("../../io/dxfImport");
      let seq = 0;
      const result = importDxf(req.text, () => `w_dxf_${seq++}`);
      return { id: req.id, ok: true, kind: "importDxf", result };
    }
    if (req.kind === "importDwg") {
      const { importDwg } = await import("../../io/dwgImport");
      let seq = 0;
      const result = importDwg(req.bytes, () => `w_dwg_${seq++}`);
      return { id: req.id, ok: true, kind: "importDwg", result };
    }
    if (req.kind === "exportDwg") {
      const [{ deserialize }, { exportDwg }] = await Promise.all([
        import("../../io/amdr"),
        import("../../io/dwgExport"),
      ]);
      const parsed = JSON.parse(req.dtoJson) as unknown;
      const loaded = deserialize(parsed, "dwg_worker_export");
      const result = exportDwg(loaded.drawing, req.options);
      return { id: req.id, ok: true, kind: "exportDwg", result };
    }
    return { id: (req as { id: number }).id, ok: false, error: "unknown_task" };
  } catch (err) {
    return {
      id: req.id,
      ok: false,
      error: failureText(err),
    };
  }
}

// Attach only when executing inside a dedicated Web Worker global scope.
const workerScope = globalThis as unknown as {
  postMessage?: (msg: ComputeWorkerResponse) => void;
  onmessage?: ((ev: MessageEvent<ComputeWorkerRequest>) => void) | null;
  document?: unknown;
};

if (typeof workerScope.document === "undefined" && typeof workerScope.postMessage === "function") {
  workerScope.onmessage = (ev: MessageEvent<ComputeWorkerRequest>) => {
    void handleComputeRequest(ev.data)
      .then((res) => {
        workerScope.postMessage?.(res);
      })
      .catch((err) => {
        workerScope.postMessage?.({
          id: ev.data?.id ?? -1,
          ok: false,
          error: failureText(err),
        });
      });
  };
}
