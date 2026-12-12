import { describe, expect, it } from "vitest";
import capabilities from "../../../src-tauri/capabilities/default.json";

/**
 * ⚠⚠ **Registering `onCloseRequested` makes the window UNCLOSABLE unless the
 * capability file grants BOTH close and destroy.** Found by driving the real
 * desktop build, after the guard had already been written, tested and PUSHED.
 *
 * `@tauri-apps/api/window`'s wrapper is:
 *
 * ```js
 * this.listen(TauriEvent.WINDOW_CLOSE_REQUESTED, async (event) => {
 *   const evt = new CloseRequestedEvent(event);
 *   await handler(evt);
 *   if (!evt.isPreventDefault()) await this.destroy();   // <- needs allow-destroy
 * });
 * ```
 *
 * So the moment a handler exists, EVERY close the handler allows goes through
 * `destroy()`. Without the permission that call rejects and the window simply
 * stays — no dialog, no console line a drafter would see, nothing. The app
 * cannot be shut down at all, including when there is no unsaved work.
 *
 * ⚠ `QUIT` needs `allow-close` for its own `close()` call, and the wrapper then
 * needs `allow-destroy`; the first attempt granted only the first and the
 * symptom merely changed from a visible error to silence.
 *
 * ⚠⚠ **Nothing at runtime can see this.** There is no Tauri in the suite and
 * none in the browser preview, where `hasTauri()` is false and the whole
 * registration is skipped — which is exactly why it reached `origin/main`. It is
 * a property of the SOURCE and the manifest together, so it is asserted as one,
 * the same argument `promptKeywordSweep.test.ts` makes for its own sweep.
 */

const SHELL = import.meta.glob("../../ui/App.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const RUST_SRC = import.meta.glob("../../../src-tauri/src/lib.rs", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const QUIT_GLOB = import.meta.glob("./quitCommand.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const UPDATER = import.meta.glob("../../updater/draftUpdaterHost.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/**
 * ⚠⚠ **Comments stripped before matching, and this file needed it.** The first
 * version of the relaunch assertion passed with the CALL deleted, because the
 * word `relaunch()` also appears in the comment explaining why the call is
 * there. That is the house rule — anchor on the CALL, not the name — failing in
 * the very guard written to enforce a call, and only the teeth check found it.
 */
const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const shellSource = stripComments(Object.values(SHELL).join("\n"));
const updaterSource = stripComments(Object.values(UPDATER).join("\n"));
const RUST = stripComments(Object.values(RUST_SRC).join("\n"));
const QUIT_SRC = Object.values(QUIT_GLOB).join("\n");
const permissions = capabilities.permissions as string[];

describe("§the window close guard, and the permissions it needs", () => {
  /**
   * ⚠⚠ **THE GUARD MOVED TO RUST ON 2026-08-20, because the JS one was DEAD.**
   * `App.tsx` registered `onCloseRequested`, the listener attached, the
   * registration reported success — and the callback was never called, in
   * `tauri dev` and in the AppImage alike. An unconditional `preventDefault()`
   * inside it still let the window die, taking unsaved work with it. This file
   * used to assert that registration existed; asserting the presence of a call
   * that does nothing is precisely the vacuous guard it warns about elsewhere.
   */
  it("⚠⚠ the RUST side really decides the close", () => {
    // ⚠ Anchored on the CALLS, not on a module name: `on_window_event` is what
    // Tauri invokes and `may_close_now` is what decides, and either one missing
    // means unsaved work goes without a word.
    expect(RUST, "lib.rs no longer handles the window close event").toContain(
      "on_window_event(",
    );
    expect(RUST, "the close event is handled but nothing decides it").toContain(
      "closeguard::may_close_now()",
    );
    expect(RUST, "the refusal does not prevent the close").toContain("prevent_close()");
  });

  it("⚠⚠ QUIT authorises the close, or the way OUT is refused by the guard", () => {
    // The trap this codebase names repeatedly: a veto with no way out. Rust
    // refuses while anything is unsaved, so the command that ASKS has to tell
    // Rust the question was answered.
    expect(
      stripComments(QUIT_SRC),
      "QUIT no longer calls allowNextClose() — the drafter who says Yes gets refused",
    ).toContain("allowNextClose()");
  });

  it("⚠ the shell pushes the one fact Rust decides on", () => {
    expect(
      shellSource,
      "nothing tells Rust whether there is unsaved work, so it can only ever allow",
    ).toContain("setUnsaved(");
  });

  it("⚠ grants allow-close, which QUIT's own close() still needs", () => {
    // ⚠ `allow-destroy` is no longer required now that no JS handler routes
    // closes through `destroy()` — but it stays granted and harmless, and the
    // lesson that cost a shipped unclosable app is recorded above.
    expect(
      permissions,
      "core:window:allow-close is missing — QUIT cannot close the window",
    ).toContain("core:window:allow-close");
  });

  it("⚠ the manifest being read is the real one", () => {
    // A renamed file or a changed shape would empty the list and pass the
    // assertion above vacuously — its emptiness is indistinguishable from
    // success, which is the side that needs the control.
    expect(Array.isArray(permissions)).toBe(true);
    expect(permissions.length, "the capability file read as empty").toBeGreaterThan(3);
    expect(permissions).toContain("core:default");
  });
});

/**
 * ⚠⚠ **The updater's restart needs a permission too, and its absence is just as
 * silent.** `install()` exits the process only on WINDOWS — in
 * `tauri-plugin-updater` 2.10.1 the `std::process::exit(0)` is in the
 * `ShellExecuteW` branch, and `install_appimage` writes the new file and returns
 * `Ok(())`. So on Draft's only shipping target the relaunch is what makes
 * "restart" true, and `process:allow-restart` is what makes the relaunch work.
 *
 * ⚠ This cannot be driven end to end without a signed update and a control-plane
 * feed (C1/C2), so the manifest is tied to the CALL instead.
 */
describe("§the updater's relaunch and the permission it needs", () => {
  it("⚠ the updater really does call relaunch", () => {
    expect(
      updaterSource,
      "installAndRestart no longer relaunches — on Linux install() alone leaves the old version running",
    ).toContain("await relaunch()");
  });

  it("⚠⚠ grants process:allow-restart, or the restart silently does not happen", () => {
    if (!updaterSource.includes("await relaunch()")) return;
    expect(
      permissions,
      "process:allow-restart is missing — the app would install the update and keep running the old build",
    ).toContain("process:allow-restart");
  });
});
