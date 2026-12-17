const FIRST_BOOT_STORAGE_KEY = "amalgative-draft:first-boot-done";

let open = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function isFirstBootOpen(): boolean {
  return open;
}

export function openFirstBoot(): void {
  if (open) return;
  open = true;
  notify();
}

export function closeFirstBoot(): void {
  if (!open) return;
  open = false;
  notify();
}

export function subscribeFirstBoot(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function hasCompletedFirstBoot(): boolean {
  try {
    if (typeof localStorage === "undefined") return true;
    return localStorage.getItem(FIRST_BOOT_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markFirstBootDone(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(FIRST_BOOT_STORAGE_KEY, "1");
  } catch {
    // Ignore storage errors in restricted hosts.
  }
  closeFirstBoot();
}

export function resetFirstBootForTests(): void {
  open = false;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(FIRST_BOOT_STORAGE_KEY);
  } catch {
    // Ignore.
  }
  notify();
}
