/**
 * Hand a blob to the browser as a download named for `path`'s last segment.
 *
 * ⚠ ONE helper for every writer, so the name and the type are decided in one
 * place — the two copies it replaced had already disagreed about the type. It
 * moved out of `commands.ts` in W2 so `browserDrawings.ts` could deliver a
 * drawing with it without importing the IPC bridge back (a cycle).
 *
 * ⚠ The URL is revoked on the NEXT task, not synchronously: revoking straight
 * after `click()` can cancel the download in Firefox before it has started.
 */
export function download(blob: Blob, path: string, fallbackName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = path.split(/[\\/]/).pop() || fallbackName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
