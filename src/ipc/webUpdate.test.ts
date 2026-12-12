import { describe, expect, it, vi } from "vitest";
import { entryScriptOf, makeUpdateCheck, newerVersionAvailable } from "./webUpdate";

/**
 * A newer web version on the server, and the tab that is already open.
 *
 * ⚠⚠ The two HTML shapes below are REAL, taken on 2026-09-14: the first from
 * https://draft.amalgative.com/ after the first deploy, the second from this
 * repo's `index.html`, which is what the dev server serves. Redline's advice when
 * handing the mechanism over was to pin the test to THIS product's index, because
 * `entryScriptOf` reports "no news" — silently, forever — if the entry is not
 * under `/assets/`, and a base or chunk-naming change would do that.
 */
const LIVE = '<script type="module" crossorigin src="/assets/index-l7VPQPld.js"></script>';
const DEPLOYED_AGAIN = '<script type="module" crossorigin src="/assets/index-2NH3oWMY.js"></script>';
const DEV_SERVER = '<script type="module" src="/src/main.tsx"></script>';

describe("⚠ entryScriptOf — what this page is running", () => {
  it("finds the hashed entry in the real live index", () => {
    expect(entryScriptOf(LIVE)).toBe("/assets/index-l7VPQPld.js");
  });

  it("⛔ the dev server's entry is NOT a version — it is 'no news'", () => {
    expect(entryScriptOf(DEV_SERVER)).toBeNull();
  });

  it("ignores a non-module script even when it is under /assets/", () => {
    expect(entryScriptOf('<script src="/assets/analytics-abc.js"></script>')).toBeNull();
  });

  it("is null for an error page, which is what a failed fetch often returns", () => {
    expect(entryScriptOf("<html><body>404 Not Found</body></html>")).toBeNull();
  });
});

describe("⛔⛔ newerVersionAvailable — an unknown side is never news", () => {
  it("different and both known is news", () => {
    expect(newerVersionAvailable("/assets/a.js", "/assets/b.js")).toBe(true);
  });

  it("the same build is not news", () => {
    expect(newerVersionAvailable("/assets/a.js", "/assets/a.js")).toBe(false);
  });

  /**
   * ⚠⚠ The failure this prevents: announcing a new version whenever the network
   * hiccups. A notice that cries wolf is worse than none — the drafter stops
   * reading it, which is the same failure a permanently-red CI signal produces.
   */
  it.each([
    ["the server could not be read", "/assets/a.js", null],
    ["this page's own entry is unknown", null, "/assets/b.js"],
    ["neither is known", null, null],
  ])("%s → not news", (_why, running, served) => {
    expect(newerVersionAvailable(running, served)).toBe(false);
  });
});

describe("⛔ makeUpdateCheck — announces once, and respects a dismissal", () => {
  const harness = (pages: string[]) => {
    let i = 0;
    const announce = vi.fn();
    let showing = false;
    const check = makeUpdateCheck({
      running: "/assets/index-l7VPQPld.js",
      fetchIndex: async () => pages[Math.min(i++, pages.length - 1)] ?? null,
      showing: () => showing,
      announce: () => {
        showing = true;
        announce();
      },
    });
    return { check, announce, hide: () => (showing = false) };
  };

  it("says nothing while the server serves the same build", async () => {
    const h = harness([LIVE, LIVE]);
    await h.check();
    await h.check();
    expect(h.announce).not.toHaveBeenCalled();
  });

  it("announces after a deploy", async () => {
    const h = harness([LIVE, DEPLOYED_AGAIN]);
    await h.check();
    await h.check();
    expect(h.announce).toHaveBeenCalledTimes(1);
  });

  it("⚠ does not announce again while the notice is already showing", async () => {
    const h = harness([DEPLOYED_AGAIN]);
    await h.check();
    await h.check();
    expect(h.announce).toHaveBeenCalledTimes(1);
  });

  it("⛔ a DISMISSED version is not offered again", async () => {
    const h = harness([DEPLOYED_AGAIN]);
    await h.check();
    h.check.dismiss();
    h.hide();
    await h.check();
    expect(h.announce).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠ The distinction that makes dismissal safe: a version merely PUSHED ASIDE —
   * the notice was replaced, the drafter never acted on it — is offered again.
   * Only an explicit dismissal silences a version, and only THAT version.
   */
  it("a notice that was hidden without being dismissed IS offered again", async () => {
    const h = harness([DEPLOYED_AGAIN]);
    await h.check();
    h.hide();
    await h.check();
    expect(h.announce).toHaveBeenCalledTimes(2);
  });

  it("⛔ a LATER deploy is offered even after the previous one was dismissed", async () => {
    const h = harness([DEPLOYED_AGAIN, DEPLOYED_AGAIN, "<script type=\"module\" src=\"/assets/index-THIRD.js\"></script>"]);
    await h.check();
    h.check.dismiss();
    h.hide();
    await h.check();
    await h.check();
    expect(h.announce).toHaveBeenCalledTimes(2);
  });

  it("⚠ a failed fetch is silent, not an announcement", async () => {
    const announce = vi.fn();
    const check = makeUpdateCheck({
      running: "/assets/index-l7VPQPld.js",
      fetchIndex: async () => {
        throw new Error("offline");
      },
      showing: () => false,
      announce,
    });
    await expect(check()).resolves.toBeNull();
    expect(announce).not.toHaveBeenCalled();
  });
});
