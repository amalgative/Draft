// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RecoveryRecord, RecoveryRecords } from "../ipc/indexedDbRecovery";
import type { LocksLike } from "../ipc/sessionLocks";
import { t } from "../i18n/t";

/**
 * ⛔⛔ **The offer AS THE APP MOUNTS IT — under `React.StrictMode`** (`main.tsx`).
 *
 * StrictMode runs `RecoveryOffer`'s mount effect twice and throws the first
 * run's answer away, so the page shows whatever the SECOND `list()` says. On
 * 2026-09-23 that was nothing: the first list had adopted the ended visit's
 * Web Lock, and the second counted it as another tab's live work. The dev
 * server — the one the support site's screenshots come from — never offered a
 * recovery copy at all, while every store test passed.
 *
 * ⚠ Only the two things jsdom has no real version of are faked: the IndexedDB
 * table (a map — the repo has no `fake-indexeddb`) and `navigator.locks`.
 * `platform.ts`, `sessionLocks.ts`, `browserRecoveryStore.ts` and the dialog
 * are the real ones.
 */

const rows = new Map<string, RecoveryRecord>();
vi.mock("../ipc/indexedDbRecovery", () => ({
  indexedDbRecovery: (): RecoveryRecords => ({
    write: async (r) => void rows.set(r.id, r),
    list: async () => [...rows.values()],
    read: async (id) => rows.get(id) ?? null,
    delete: async (id) => void rows.delete(id),
  }),
}));

/** One browser's Web Locks: one holder per name, and not re-entrant. */
function sharedLocks(): LocksLike {
  const held = new Set<string>();
  return {
    request(name: string, a: unknown, b?: unknown): Promise<unknown> {
      const cb = (typeof a === "function" ? a : b) as (lock: unknown) => Promise<unknown>;
      if (held.has(name)) return cb(null);
      held.add(name);
      return cb({ name });
    },
    async query() {
      return { held: [...held].map((name) => ({ name })) };
    },
  } as LocksLike;
}

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  rows.clear();
});

describe("⛔⛔ a reload after unsaved work is OFFERED it — in the app as mounted", () => {
  it("under StrictMode, the dialog appears for the ended visit's copy", async () => {
    Object.defineProperty(navigator, "locks", { value: sharedLocks(), configurable: true });
    rows.set("gone:d1", {
      id: "gone:d1",
      session: "gone",
      origin: "autosave",
      name: "Plan",
      filePath: null,
      autosavedAt: 1_000,
      lastSavedAt: null,
      doc: "{}",
      versions: null,
    });
    const { RecoveryOffer } = await import("./RecoveryOffer");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <StrictMode>
          <RecoveryOffer />
        </StrictMode>,
      );
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    });
    const dialog = host.querySelector('[role="dialog"]');
    expect(dialog, "no recovery dialog under StrictMode — the dev server offers nothing").not.toBeNull();
    expect(dialog!.getAttribute("aria-label")).toBe(t("recovery.dialog.title"));
    expect(dialog!.textContent).toContain("Plan");
  });
});
