import { preselectOpenPath } from "./fileCommands";
import { preselectImportPath } from "./transferCommands";
import { preselectTemplatePath } from "./templateCommands";
import { isTemplateExtension, opensDirectly, pathExtension } from "./openFormats";
import { importFormatFor } from "./importFormats";
import { parseConnectUri, parseOpenResourceUri, type ParsedOpenResourceUri } from "../../net/serverAuth";
import { t } from "../../i18n/t";
import type { CommandContext } from "../types";

/**
 * ## The files Draft is STARTED with — a double-click, Open With, the command line
 *
 * ⛔⛔ **Open With and a double-click opened an EMPTY window** (clean-install
 * test, 2026-10-19). The `.desktop` claimed `.amdr` and nothing read the file it
 * was given. Rust now collects them — argv at start, a second launch's argv, and
 * macOS's Finder events (`src-tauri/src/launch.rs`) — and this decides what each
 * one becomes.
 *
 * ⚠⚠ **Each goes through a COMMAND's door, as a drop does** (`ui/fileDrop.ts`):
 * pre-chosen, then the command runs, so a launched file opens in its own tab,
 * zooms and reports exactly as if it had been picked in that command's chooser.
 * Nothing here reads a file.
 *
 * ▶ **Which door, by the rules the commands already have:**
 *
 * | the file | the door | why |
 * |---|---|---|
 * | `.amdr`, `.amsys` | OPEN | `OPEN_EXTENSIONS` — Draft's own document |
 * | `.amdt`, `.dwt` | NEW FROM TEMPLATE | a template starts a NEW drawing and adopts no path (the 2026-09-09 ruling) |
 * | `.dwg`, `.dxf`, `.3dm`, `.svg`, `.step`… | IMPORT | `IMPORT_FORMATS` — OPEN refuses these and names IMPORT, so the double-click does what the refusal would have told the drafter to do |
 * | no extension | IMPORT | IMPORT reads the BYTES when the name says nothing, and names the file if it cannot |
 * | any other extension | refused, with a sentence | no command reads it |
 * | a URI that is not a local file | refused, with a sentence | there is nothing on this disk to open |
 *
 * ⚠ The packages claim only `.amdr`, `.amdt` and `.amsys` (the file-association
 * ruling of 2026-09-17), so a double-click reaches the first two rows. The rest
 * are reachable from Open With and from the command line, and get the same
 * answer the drop does.
 *
 * ⚠ **One at a time, awaited**, for OPEN's reason: each is IO into a session,
 * and sequential is the only order in which "the last one is the one you are
 * looking at" is true. A command running when a file arrives is cancelled, as
 * typing a new command cancels it — CAD convention, and what a drop does.
 */

export type LaunchDoor = "open" | "import" | "template";

export type LaunchRoute =
  | { readonly door: LaunchDoor }
  | { readonly door: "connect"; readonly serverUrl: string; readonly pkiPath?: string }
  | { readonly door: "openResource"; readonly resource: ParsedOpenResourceUri }
  | { readonly door: "refuse"; readonly sentence: string };

/** `scheme://…` that Rust could not turn into a local path. A drive letter is not a scheme. */
const NOT_LOCAL = /^[A-Za-z][A-Za-z0-9+.-]+:\/\//;

/** The leaf name, for a sentence — either separator, since Windows paths arrive too. */
const leaf = (path: string): string => path.split(/[\\/]/).pop() || path;

/** Which door a launched file goes through, or the sentence that refuses it. */
export function launchRouteFor(path: string): LaunchRoute {
  const paired = parseConnectUri(path);
  if (paired) {
    return {
      door: "connect",
      serverUrl: paired.serverUrl,
      ...(paired.pkiPath ? { pkiPath: paired.pkiPath } : {}),
    };
  }
  const opened = parseOpenResourceUri(path);
  if (opened) {
    return { door: "openResource", resource: opened };
  }
  if (NOT_LOCAL.test(path)) return { door: "refuse", sentence: t("launch.refuse.notLocal", { uri: path }) };
  const extension = pathExtension(path);
  if (opensDirectly(extension)) return { door: "open" };
  if (isTemplateExtension(extension)) return { door: "template" };
  if (!extension || importFormatFor(extension)) return { door: "import" };
  return { door: "refuse", sentence: t("launch.refuse.unknownFormat", { name: leaf(path), extension }) };
}

/** The three commands a launched file can be handed to, plus optional server pairing. */
export interface LaunchDoors {
  open(): Promise<unknown>;
  import(): Promise<unknown>;
  template(): Promise<unknown>;
  connect?(serverUrl: string, pkiPath?: string): void | Promise<unknown>;
  openResource?(resource: ParsedOpenResourceUri): void | Promise<unknown>;
}

const PRESELECT: Record<LaunchDoor, (path: string | null) => void> = {
  open: preselectOpenPath,
  import: preselectImportPath,
  template: preselectTemplatePath,
};

/**
 * Hand each launched file to its command, in order.
 *
 * @returns how many were handed to a command; every refusal has been echoed.
 */
export async function handLaunched(
  paths: readonly string[],
  doors: LaunchDoors,
  echo: CommandContext["echo"],
): Promise<number> {
  let handed = 0;
  for (const path of paths) {
    const route = launchRouteFor(path);
    if (route.door === "refuse") {
      echo(route.sentence, "error");
      continue;
    }
    if (route.door === "connect") {
      await doors.connect?.(route.serverUrl, route.pkiPath);
      echo(t("launch.echo.pairedServer", { url: route.serverUrl }), "info");
      handed++;
      continue;
    }
    if (route.door === "openResource") {
      await doors.openResource?.(route.resource);
      echo(
        t("launch.echo.openedResource", {
          kind: route.resource.kind,
          id: route.resource.label || route.resource.id,
        }),
        "info",
      );
      handed++;
      continue;
    }
    const preselect = PRESELECT[route.door];
    preselect(path);
    try {
      await doors[route.door]();
    } finally {
      /**
       * ⚠⚠ Disarmed whether or not the command ran, for the drop's reason: a
       * preselect left armed answers the NEXT time the drafter runs that
       * command, with a file they launched minutes ago instead of the chooser.
       */
      preselect(null);
    }
    handed++;
  }
  return handed;
}

let inFlight: Promise<unknown> = Promise.resolve();

/**
 * {@link handLaunched}, after every batch handed before it has finished.
 *
 * ⚠⚠ **Two batches must not overlap.** Starting a command cancels the one that
 * is running, so a second launch arriving while the first one's OPEN was still
 * reading its file would cancel that read. The start-up files and each later
 * handoff join one queue here instead.
 */
export function queueLaunched(
  paths: readonly string[],
  doors: LaunchDoors,
  echo: CommandContext["echo"],
): Promise<number> {
  const mine = inFlight.then(() => handLaunched(paths, doors, echo));
  inFlight = mine.catch(() => undefined);
  return mine;
}
