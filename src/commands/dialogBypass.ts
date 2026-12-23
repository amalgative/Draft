const bypassed = new Set<string>();

/** Skip dialog-first routing once for the next run of `commandId` (e.g., from a dialog's "Command Line…" button). */
export function bypassNextDialog(commandId: string): void {
  bypassed.add(commandId);
}

/** Consume a pending one-shot dialog bypass for `commandId`. */
export function consumeDialogBypass(commandId: string): boolean {
  return bypassed.delete(commandId);
}
