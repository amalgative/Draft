/**
 * ## A newer web version is on the server — tell the open tab
 *
 * ⚠⚠ Asked 2026-09-14: can something be done so that browsers know that a new
 * version has been uploaded? A Chrome that had loaded the app before kept going
 * to the older version. The host caches index.html briefly (the old host's
 * `.htaccess` sent `no-cache`; GitHub Pages, since 2026-10-27, caches every file for
 * ten minutes), so a NEW navigation revalidates soon enough — but
 * **a tab that is already open never re-fetches index.html** and keeps running the
 * code it loaded for as long as it stays open. Nothing told it a deploy happened.
 *
 * Ported from Redline's `src/ipc/webUpdate.ts` (amalgative_redline@6efbbc5), which
 * was written for the same question. ⚠ Ported rather than copied: the mechanism is
 * theirs and correct; what a drafter SEES is Draft's decision, and Draft has no
 * notice surface with a button — see `startWebUpdateWatch`.
 *
 * What it does: asks the server for index.html, never from cache, when the tab
 * comes back into view and every five minutes while visible; reads which hashed
 * entry script it names; compares with the one this page is running.
 *
 * ⛔ It never reloads by itself. A reload mid-gesture loses an unsaved drawing, and
 * the drafter is the one who knows whether their work is saved.
 * ⚠ Both sides must be KNOWN: a failed fetch, an error page, or an entry that is
 * not under `/assets/` is "no news", never "new version". That makes it a no-op on
 * the dev server, whose entry is `/src/main.tsx`.
 */

import { hasTauri } from "./commands";

/** The hashed entry script an index.html names (`/assets/index-<hash>.js`), or null. */
export function entryScriptOf(html: string): string | null {
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const src = /\bsrc=["']([^"']+)["']/i.exec(tag)?.[1];
    if (src && /\/assets\/[^/]+\.js$/.test(src)) return src;
  }
  return null;
}

/**
 * Is the served version different from the running one?
 *
 * ⚠⚠ BOTH must be known. Returning true when `served` is null would announce a new
 * version every time the network hiccups, and a notice that cries wolf is worse
 * than none — the drafter stops reading it, which is the same failure a
 * permanently-red CI signal produces.
 */
export function newerVersionAvailable(running: string | null, served: string | null): boolean {
  return running !== null && served !== null && running !== served;
}

export interface UpdateWatchDeps {
  /** The entry script this page is running. */
  running: string | null;
  /** index.html as the server has it now, or null when it could not be read. */
  fetchIndex: () => Promise<string | null>;
  /** Is the notice showing right now? Then there is nothing to do. */
  showing: () => boolean;
  /** Tell the drafter. */
  announce: () => void;
}

export interface UpdateCheck {
  /** One check. Returns the served entry when it announced, else null. */
  (): Promise<string | null>;
  /** The drafter dismissed the notice: do not offer THIS version again. */
  dismiss: () => void;
}

export function makeUpdateCheck(deps: UpdateWatchDeps): UpdateCheck {
  let latest: string | null = null;
  let dismissed: string | null = null;
  const check = (async () => {
    const html = await deps.fetchIndex().catch(() => null);
    const served = html === null ? null : entryScriptOf(html);
    if (!newerVersionAvailable(deps.running, served)) return null;
    latest = served;
    // ⚠ A DISMISSED version is not offered again. One merely pushed aside — the
    // drafter never saw it because something else took the line — IS offered at
    // the next check, and a LATER deploy is always offered.
    if (served === dismissed || deps.showing()) return null;
    deps.announce();
    return served;
  }) as UpdateCheck;
  check.dismiss = () => {
    dismissed = latest;
  };
  return check;
}

let active: UpdateCheck | null = null;

/** The drafter dismissed the notice. */
export function dismissWebUpdate(): void {
  active?.dismiss();
}

const EVERY_MS = 5 * 60 * 1000;

/**
 * Start watching. Returns a stop function.
 *
 * ⛔ Does nothing under Tauri. The desktop app's code arrives in an installer, not
 * a deploy, and it has a real updater (`src/updater/`). Redline relies on its
 * desktop entry not matching `/assets/`; Draft refuses EXPLICITLY, because relying
 * on a path shape to disable a feature is an accident waiting for a bundler
 * change — and it would otherwise fetch `/` every five minutes forever.
 */
export function startWebUpdateWatch(showing: () => boolean, announce: () => void): () => void {
  if (hasTauri()) return () => {};
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  const running = script ? entryScriptOf(script.outerHTML) : null;
  if (running === null) return () => {};
  const check = makeUpdateCheck({
    running,
    fetchIndex: async () => {
      const r = await fetch(new URL("/", window.location.href), { cache: "no-store" });
      return r.ok ? r.text() : null;
    },
    showing,
    announce,
  });
  active = check;
  // ⚠ Only when VISIBLE. A hidden tab does not poll — it checks the moment the
  // drafter comes back, which is also the only moment the answer matters.
  const onVisible = () => {
    // ⚠⚠ A REAL catch, not a `// void-safe:` annotation. The guard counts
    // annotations and cannot read them, so an annotation here would be a CLAIM
    // that `announce` never throws — and `announce` is supplied by a caller this
    // file does not control. A check that fails is "no news", the same answer as
    // a server that could not be read, so there is nothing to report and nothing
    // may reject into an event handler.
    if (document.visibilityState === "visible") void check().catch(() => null);
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  const timer = window.setInterval(onVisible, EVERY_MS);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
    window.clearInterval(timer);
  };
}
