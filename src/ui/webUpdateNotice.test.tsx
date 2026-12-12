// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WebUpdateNotice } from "./WebUpdateNotice";

/**
 * ⛔⛔ **THE WIRING, not the mechanism.** `webUpdate.test.ts` proves the detection
 * — this file proves the component USES it correctly, which no amount of testing
 * the mechanism can show.
 *
 * ⛔⛔ **WHAT THIS FILE CANNOT DO, measured rather than assumed.** It was written
 * to catch a stale-closure bug: `startWebUpdateWatch` runs ONCE, so a `showing`
 * callback closing over the state VALUE captures `false` forever and re-announces
 * at every focus. **Mutating the ref back to the value on 2026-09-14 left all five
 * tests PASSING.**
 *
 * ⚠⚠ The reason is worth more than the test: announcing twice produces no second
 * notice, because `announce` is `setShowing(true)` and React bails out on an
 * unchanged value. Counting elements cannot see a repeated call. Dismissal cannot
 * either — it is keyed on the dismissed VERSION, not on `showing`.
 *
 * **So the stale closure is currently unobservable from outside**, and the case
 * below is a guard against a future `announce` that is not idempotent, not
 * evidence that today's one is right. ⚠ If `announce` ever gains a side effect —
 * a sound, a log line, a counter — this file must count THAT, not elements.
 */

const LIVE = '<script type="module" crossorigin src="/assets/index-AAA.js"></script>';
const DEPLOYED = '<script type="module" crossorigin src="/assets/index-BBB.js"></script>';

let root: Root;
let host: HTMLDivElement;

/** Make the page look like a built one running LIVE's entry. */
const mountPage = (servedHtml: string) => {
  document.head.innerHTML = LIVE;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, text: async () => servedHtml })),
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<WebUpdateNotice />));
};

const focus = async () => {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });
};

beforeEach(() => vi.useRealTimers());
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("⚠ a newer web version is on the server", () => {
  it("shows nothing while the server serves the same build", async () => {
    mountPage(LIVE);
    await focus();
    expect(host.textContent).toBe("");
  });

  it("⛔ offers a reload after a deploy", async () => {
    mountPage(DEPLOYED);
    await focus();
    expect(host.textContent).toContain("A new version");
    expect(host.querySelector(".webupdate-reload")).not.toBeNull();
  });

  /** ⚠ Passes with OR without the ref — see the file header. Kept as a shape guard. */
  it("only ever one notice is on screen", async () => {
    mountPage(DEPLOYED);
    await focus();
    await focus();
    await focus();
    expect(host.querySelectorAll(".webupdate")).toHaveLength(1);
  });

  it("⚠ dismissing hides it, and the SAME version is not offered again", async () => {
    mountPage(DEPLOYED);
    await focus();
    act(() => {
      host.querySelector<HTMLButtonElement>(".webupdate-dismiss")?.click();
    });
    expect(host.textContent).toBe("");
    await focus();
    expect(host.textContent).toBe("");
  });

  it("⛔ renders nothing at all when the page is not a built one (the dev server)", async () => {
    document.head.innerHTML = '<script type="module" src="/src/main.tsx"></script>';
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, text: async () => DEPLOYED })),
    );
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<WebUpdateNotice />));
    await focus();
    expect(host.textContent).toBe("");
  });
});
