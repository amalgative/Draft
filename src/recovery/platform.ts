import { t } from "../i18n/t";
import { canonicalPath, hasTauri } from "../ipc/commands";
import { allowDiscard } from "../commands/file/closeGuard";
import { idHoldingPath } from "../commands/file/pathIdentity";
import {
  activeDocument,
  closeDocument,
  documents,
  newDocument,
  shellDocument,
} from "../state/documents";
import { activeAutosaver, type AutosaveOptions } from "./autosaveRuntime";
import { desktopRecoveryStore } from "./desktopRecoveryStore";
import { browserRecoveryStore } from "./browserRecoveryStore";
import { indexedDbRecovery } from "../ipc/indexedDbRecovery";
import { adoptSession, holdSessionLock, liveSessions, newSessionId } from "../ipc/sessionLocks";
import { migrateLegacySlot } from "../ipc/legacySlot";
import type { RecoveryStore } from "./recoveryStore";
import type { RestoreDeps } from "./restore";

/**
 * **Which `RecoveryStore` this build keeps its copies in** -- the desktop's
 * app-data folder or the browser's IndexedDB, one interface, one choice here.
 *
 * ⚠ The browser half is W2's, assembled: a visit id and its Web Lock
 * (`sessionLocks.ts`), the IndexedDB table (`indexedDbRecovery.ts`), and the
 * retired localStorage slot moved in once before the first offer
 * (`legacySlot.ts`). It was built in `App.tsx`'s browser effect until the two
 * designs were made one.
 */
let chosen: RecoveryPlatform | undefined;

export interface RecoveryPlatform {
  readonly store: RecoveryStore;
  /** Options for `startAutosave` that differ by build. */
  readonly autosave: AutosaveOptions;
}

export function recoveryPlatform(): RecoveryPlatform {
  if (chosen) return chosen;
  if (hasTauri()) {
    chosen = { store: desktopRecoveryStore(), autosave: { failureKey: "recovery.echo.writeFailed" } };
    return chosen;
  }
  const session = newSessionId();
  holdSessionLock(session);
  chosen = {
    store: browserRecoveryStore({
      records: indexedDbRecovery(),
      session,
      liveSessions,
      adopt: (s) => adoptSession(s),
      migrate: (records) => migrateLegacySlot(records, Date.now()),
    }),
    autosave: { flushWhenHidden: true, failureKey: "recovery.refuse.storeFailed" },
  };
  return chosen;
}

/**
 * The shell's side of a restore: the real document store, the real one-path-
 * one-tab check, the real close guard.
 *
 * ⚠ **`idHoldingPath` with canonical paths, exactly as `openDrawingAt` asks** —
 * a second spelling of "is this file already open" would be the drift that
 * function's comment records.
 */
export function shellRestoreDeps(recoveryStore: RecoveryStore): RestoreDeps {
  // ⚠ Translated HERE, at the echo — see `RestoreDeps.say`. Read at call time,
  // because a restore makes a new tab active and its line is where this belongs.
  const say: RestoreDeps["say"] = (key, params, kind) =>
    (activeDocument() ?? shellDocument())?.session.echo(t(key, params), kind);
  return {
    store: recoveryStore,
    mint: newDocument,
    isOpen: async (path, exceptId) => {
      const open = documents().map((d) => ({ id: d.drawing.id, filePath: d.drawing.filePath }));
      const [target, ...canonicals] = await Promise.all([
        canonicalPath(path),
        ...open.map((d) => (d.filePath ? canonicalPath(d.filePath) : Promise.resolve(null))),
      ]);
      return (
        idHoldingPath(
          path,
          open.map((d, i) => ({ ...d, canonical: canonicals[i] ?? null })),
          exceptId,
          target,
        ) !== null
      );
    },
    secure: async (key) => (await activeAutosaver()?.writeNow(key)) ?? false,
    close: (id) => {
      allowDiscard(id);
      closeDocument(id);
    },
    say,
  };
}
