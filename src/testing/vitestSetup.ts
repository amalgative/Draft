import {
  defaultDestinationFor,
  downloadDestination,
  routeDrawingDestinations,
  useSqlEngine,
  type DeliveredFile,
  type DrawingDestination,
} from "../ipc/browserDrawings";
import { nodeSqlEngine } from "./nodeSqlEngine";
// ⚠ Preload all language overlays in the test suite so synchronous tests over
// every language never depend on async chunk loading.
import "../i18n/locales";

/**
 * ## What every vitest file gets before it runs (WEB_SCOPE W2)
 *
 * ⛔⛔ **The browser branch of `commands.ts` runs in EVERY vitest file** — there
 * is no Tauri here — so what a save and an open do in this suite is what they
 * do in the web build. Until W2 that was a localStorage slot holding JSON, and
 * every save/open test in the repo passed through a format no drafter's file
 * is in. Now:
 *
 * - **the SQLite engine is Node's own** (`nodeSqlEngine.ts`) — a real SQLite,
 *   so every save test writes and every open test reads the `.amdr` format;
 * - **a delivered file is RECORDED** rather than downloaded (node has no
 *   `document` to click a link in). `delivered` is what a drafter's browser
 *   would have been handed; a test that asserts on a save should read THAT
 *   file's payload — `tools/web-build-traps.md` §4: a reopen can be satisfied
 *   by a copy, so a green reopen does not prove the file holds anything;
 * - **an `fsa:` path (W3) goes to its HANDLE**, as in Chromium — a test's fake
 *   handle holds what was written, and IS the file to read.
 */
export const delivered: DeliveredFile[] = [];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

useSqlEngine(nodeSqlEngine);
const record: DrawingDestination = async (file) => {
  delivered.push(file);
  return "download";
};
/**
 * ⚠ The PRODUCT's choice is asked first (`defaultDestinationFor`) and only its
 * DOWNLOAD answer is replaced — so a change to which paths go to a handle is
 * seen by every save test, rather than this setup deciding it a second time.
 */
routeDrawingDestinations((path) => {
  const chosen = defaultDestinationFor(path);
  return chosen === downloadDestination ? record : chosen;
});
