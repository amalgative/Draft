/**
 * Cooperative async chunk runner for heavy CAD/BIM imports (DWG, DXF, IFC, STEP).
 * Keeps the UI responsive with progress callbacks and AbortSignal cancellation
 * while remaining pure and compatible with both browser and Node/Vitest runtimes.
 */

export interface HeavyImportProgress {
  readonly phase: string;
  readonly percent: number;
}

export interface HeavyImportOptions {
  readonly onProgress?: (p: HeavyImportProgress) => void;
  readonly signal?: AbortSignal;
  readonly chunkSize?: number;
}

export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error("import-aborted");
  }
}

export async function mapInChunks<T, R>(
  items: readonly T[],
  fn: (item: T, index: number) => R,
  opts: HeavyImportOptions = {},
  phase = "import",
): Promise<R[]> {
  const chunkSize = Math.max(1, opts.chunkSize ?? 250);
  const out: R[] = new Array(items.length);
  if (items.length === 0) {
    opts.onProgress?.({ phase, percent: 100 });
    return out;
  }

  for (let i = 0; i < items.length; i += chunkSize) {
    checkAbort(opts.signal);
    const end = Math.min(items.length, i + chunkSize);
    for (let j = i; j < end; j++) {
      out[j] = fn(items[j]!, j);
    }
    const pct = Math.min(100, Math.round((end / items.length) * 100));
    opts.onProgress?.({ phase, percent: pct });
    if (end < items.length) {
      await yieldToMainThread();
    }
  }
  return out;
}

export async function runHeavyImport<T>(
  phase: string,
  task: (report: (percent: number) => void) => Promise<T> | T,
  opts: HeavyImportOptions = {},
): Promise<T> {
  checkAbort(opts.signal);
  opts.onProgress?.({ phase, percent: 0 });
  await yieldToMainThread();
  checkAbort(opts.signal);

  const result = await task((percent) => {
    checkAbort(opts.signal);
    opts.onProgress?.({ phase, percent: Math.max(0, Math.min(100, Math.round(percent))) });
  });
  checkAbort(opts.signal);
  opts.onProgress?.({ phase, percent: 100 });
  return result;
}
