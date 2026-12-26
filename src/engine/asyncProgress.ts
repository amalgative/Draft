/**
 * Cooperative chunked async runner that yields to the event loop between
 * slices so heavy PDF, schedule, and IFC jobs keep UI progress responsive.
 */
export async function runChunkedAsync<T>(
  items: readonly T[],
  fn: (item: T, index: number) => void | Promise<void>,
  onProgress?: (done: number, total: number) => void,
  chunkSize = 16,
): Promise<void> {
  const total = items.length;
  const step = Math.max(1, Math.floor(chunkSize));
  for (let i = 0; i < total; i++) {
    await fn(items[i]!, i);
    if ((i + 1) % step === 0 || i + 1 === total) {
      onProgress?.(i + 1, total);
      if (i + 1 < total) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
  }
}
