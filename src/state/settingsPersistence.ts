import {
  keybindingsLoad,
  keybindingsSave,
  settingsBackupLoad,
  settingsBackupSave,
  settingsLoad,
  settingsQuarantine,
  settingsSave,
} from "../ipc/commands";
import { migrateEdgeLines, migrateToolbarIconSize } from "../ui/toolbarIds";
import { useSettingsStore, type DraftingSettings } from "./settingsStore";
import { bus } from "../ipc/bus";
import { hasCompletedFirstBoot, openFirstBoot } from "./firstBoot";
import {
  deepDiff,
  deepMerge,
  fromBindingFile,
  toBindingFile,
  writeJson,
} from "./settingsCascade";

/**
 * §11.1's two files (spec.md §11.1).
 *
 * **§11.1's file was half-built and never connected**, and then connected in the
 * crudest way that could work: `JSON.stringify(state.drafting)` on one line,
 * every key present, both binding tables buried in it. That satisfied
 * "persisted" and none of the rest of the sentence — "Plain-text JSON,
 * user-editable", "an immutable shipped defaults file, deep-merged with the
 * user's file; only specified keys are overridden", and "saving a settings file
 * takes effect immediately, without restart".
 *
 * What changed:
 *
 * - **Only what DIFFERS from the shipped defaults is written** (`deepDiff`), so
 *   a default changed in a later build reaches a drafter who has already used
 *   Draft. Writing everything froze one build's defaults into every settings
 *   file the first time anybody opened the app.
 * - **The merge is DEEP**, so a hand-written `"snaps": { "nearest": false }`
 *   turns one snap off instead of replacing the table and silently turning the
 *   other nine off with it.
 * - **Two files**, as §11.1 names them, with the bindings in §11.1's own
 *   notation.
 * - **Pretty-printed, keys sorted**, because the file is meant to be opened.
 * - **Re-read when the window regains focus**, which is what makes an edit in
 *   another program take effect without a restart.
 */

/** How long after the last change to write. One write per gesture, not per key. */
const DEBOUNCE_MS = 400;

/**
 * The fields that live in `keybindings.json` rather than `settings.json`.
 *
 * §11.1's "two binding kinds" are exactly these two: `keyOverrides` is the
 * hotkey half and `aliasOverrides` is the CAD-alias half.
 */
const BINDING_KEYS = ["aliasOverrides", "keyOverrides"] as const;

/**
 * The fields whose KEYS the drafter creates rather than Draft.
 *
 * ⚠⚠ **Both of these silently did not persist at all**, and the field's own doc
 * promised the opposite: "it belongs in settings and rides the §11.1 cascade —
 * which means it persists, is hand-editable". The cascade's central rule, that
 * a key absent from the defaults is dropped, is precisely what took both
 * clauses away — and both defaults are `{}`, so EVERY entry is absent from
 * them. A macro did not survive a restart, and a hand-added one never loaded.
 *
 * ⚠ Declared by name rather than detected, so that adding a field here is a
 * decision. `settingsUserKeyed.test.ts` checks the list against the defaults,
 * because a hand list is exactly the kind that goes stale.
 *
 * ⚠ `panelWidths` joined on 2026-09-29. Its keys are dockview panel ids rather than
 * names a drafter types, but the shape is the same — a map that defaults to `{}` —
 * and so is the loss: without this, a dragged panel width would be dropped on the
 * way out. §7.5a's library panels (`library:<id>`) are why the key set is open.
 */
const USER_KEYED = ["macros", "workspaces", "panelWidths"] as const;

/** `settings.json`'s half of the store — everything that is not a binding. */
function settingsHalf(d: DraftingSettings): Record<string, unknown> {
  const out: Record<string, unknown> = { ...d };
  for (const k of BINDING_KEYS) delete out[k];
  return out;
}

/**
 * Merge saved settings OVER the shipped defaults.
 *
 * Kept as a named export because it is the rule rather than the plumbing, and
 * because the tests are about the rule.
 */
export function mergeSettings(
  defaults: DraftingSettings,
  saved: unknown,
  rejected?: string[],
): DraftingSettings {
  const merged = deepMerge(defaults, saved, USER_KEYED, rejected);
  // ⛔ fix/121: per-toolbar rows → per-EDGE rows, for a profile saved before.
  const edgeLines = migrateEdgeLines(saved, merged);
  // ⛔ fix/123: per-toolbar icon sizes → ONE, for a profile saved before.
  const iconSize = migrateToolbarIconSize(saved, merged);
  return {
    ...merged,
    ...(edgeLines ? { toolbarEdgeLines: edgeLines } : {}),
    ...(iconSize ? { toolbarIconSize: iconSize } : {}),
  };
}

/** What the two files should contain, given the shipped defaults and the state. */
export function filesFor(
  defaults: DraftingSettings,
  current: DraftingSettings,
): { settings: string; keybindings: string } {
  // `?? {}` rather than leaving it undefined: a drafter who has reset everything
  // should see an empty object rather than the word "undefined", and `{}` is
  // what the reader treats as "no opinions" anyway.
  const diff = deepDiff(settingsHalf(defaults), settingsHalf(current), USER_KEYED) ?? {};
  return {
    settings: writeJson(diff),
    keybindings: writeJson(toBindingFile(current.aliasOverrides, current.keyOverrides)),
  };
}

/** Apply both files' contents over the defaults. Never throws. */
export function applyFiles(
  defaults: DraftingSettings,
  settingsText: string | null,
  bindingsText: string | null,
  /**
   * ⚠ Dotted names of values REJECTED for having the wrong shape. Optional
   * because most callers only want the settings; the loader passes one so a
   * drafter can be told which of their entries did not take.
   */
  rejected?: string[],
): DraftingSettings {
  let out = defaults;
  // Each file is parsed on its OWN, so a broken `keybindings.json` costs the
  // bindings and not the grid spacing. One try/catch around both would make the
  // least important file able to discard the other.
  if (settingsText) {
    try {
      out = mergeSettings(out, JSON.parse(settingsText), rejected);
    } catch {
      console.warn("settings.json could not be read; its settings are unchanged.");
    }
  }
  if (bindingsText) {
    try {
      const { aliasOverrides, keyOverrides } = fromBindingFile(JSON.parse(bindingsText));
      out = { ...out, aliasOverrides, keyOverrides };
    } catch {
      console.warn("keybindings.json could not be read; the bindings are unchanged.");
    }
  }
  return out;
  // ⚠ TWO try/catches rather than one around both, and the difference is which
  // file a failure costs: with one, a `settings.json` that will not parse would
  // take the BINDINGS down with it, because the throw would skip them. §11.1's
  // "fall back to the last good state or the defaults" is per file — losing the
  // grid spacing is not a reason to lose every alias.
}

/**
 * What was last written, so an external edit can be told from our own write.
 *
 * Without it a re-read on focus would apply the file we had just saved — which
 * is harmless — but would also mean an unparseable file we did NOT write could
 * not be distinguished from one we did. Comparing the text is the cheapest
 * honest test and needs no timestamps.
 */
let lastWritten: { settings: string; keybindings: string } | null = null;

/**
 * Re-read both files and apply them. Returns what happened, for a command to say.
 *
 * ⚠ **It applies only when the text DIFFERS from what this app last wrote.**
 * Re-applying our own file would be a no-op in principle and a way to lose a
 * change that had not been flushed yet in practice — the debounce means the
 * store can legitimately be ahead of the file for 400 ms.
 */
/**
 * Did `settings.json` hold content we could not parse?
 *
 * ⚠⚠ **Absent is NOT unreadable.** A first run has no file and must be free to
 * write one; a file that exists and does not parse is the dangerous case,
 * because **there is data in it we cannot understand and must not replace.**
 *
 * ⚠ A read FAILURE — permissions, a vanished directory — reaches us as `null`
 * too, and is indistinguishable from absent here. That is a real limit rather
 * than an oversight: `settingsLoad()` collapses both into `null`, and a write
 * would almost certainly fail for the same reason the read did.
 */
export const settingsUnreadable = (text: string | null): boolean => {
  if (text === null) return false;
  try {
    JSON.parse(text);
    return false;
  } catch {
    return true;
  }
};

/**
 * What to do about `settings.json`, given it and the backup copy.
 *
 * ⚠⚠ **A pure decision, separate from the IPC that carries it out**, because
 * this is the part worth testing exhaustively: three states of the file against
 * three of the backup, and the wrong answer in any cell either loses a
 * drafter's macros or refuses to save for no reason.
 *
 * ⚠ **`refuse` is the answer whenever the backup cannot stand in**, including
 * when the backup itself will not parse. A backup that does not parse is not a
 * lesser backup, it is not a backup — restoring it would replace one unreadable
 * file with another and report success.
 */
export type SettingsRecovery =
  | { readonly action: "use" }
  | { readonly action: "restore"; readonly text: string }
  | { readonly action: "refuse" };

export function recoveryPlan(
  settingsText: string | null,
  backupText: string | null,
): SettingsRecovery {
  // ⚠ Absent is not unreadable: a first run has no file and must be free to
  // write one. `settingsUnreadable` already draws that line.
  if (!settingsUnreadable(settingsText)) return { action: "use" };
  if (backupText !== null && !settingsUnreadable(backupText)) {
    return { action: "restore", text: backupText };
  }
  return { action: "refuse" };
}

/**
 * ⛔⛔ **THE FLAG THAT STOPS DRAFT OVERWRITING A FILE IT COULD NOT READ.**
 *
 * Measured before it existed: an unparseable `settings.json` reverts every
 * setting to its default, and then **the drafter's first change rewrites the
 * file as the diff from defaults** — so `macros`, `workspaces` and
 * `favouriteFolders` are gone, permanently, and nothing in Draft knows what they
 * were. ⚠⚠ **The trigger is the drafter's own attempt to recover**: *"my
 * settings reset, let me set the grid back"* is the gesture that deletes the
 * macros.
 *
 * ⚠ The precondition is rare and the consequence is not: everyone who hits it
 * takes that action, so the frequency of the loss is the frequency of the
 * precondition rather than some fraction of it.
 *
 * ⚠ Only the SETTINGS half is refused. `keybindings.json` is a separate file
 * with its own parse, and refusing it too would lose a binding made in this
 * session over a fault in a file that has nothing to do with it — the same
 * reason `applyFiles` catches the two separately.
 */
let refuseSettingsWrite = false;

/** For the tests, and for a caller that wants to say so. */
export const settingsWriteRefused = (): boolean => refuseSettingsWrite;

/**
 * What was last copied, so an unchanged file is not re-copied on every focus.
 */
let lastBackedUp: string | null = null;
/** Said ONCE per session — a warning repeated on every window focus is noise. */
let backupFailureReported = false;

/** For the tests. */
export const backupState = (): { copied: string | null; reported: boolean } => ({
  copied: lastBackedUp,
  reported: backupFailureReported,
});

/**
 * Keep a copy of the text that just parsed.
 *
 * ⚠⚠ **A failure here is reported when it HAPPENS, not when it is missed.** A
 * drafter told "there was no backup" at the moment they need one cannot act on
 * it; told at the time, they can look at their disk. It is the easiest key to
 * leave out and the only one that buys anything BEFORE the damage.
 */
async function backUp(text: string): Promise<void> {
  if (text === lastBackedUp) return;
  try {
    await settingsBackupSave(text);
    lastBackedUp = text;
  } catch {
    if (!backupFailureReported) {
      backupFailureReported = true;
      sayOrHold({ kind: "backupFailed" });
    }
  }
}

/**
 * ⛔⛔ **THE STARTUP RECOVERY WAS SILENT, AND THAT IS THE CASE THAT MATTERS.**
 *
 * `startSettingsPersistence()` is awaited inside `main.tsx`'s pre-render
 * `Promise.all`, so **these four events fire before React has rendered
 * anything at all** — and `EventBus` has no replay, so `emit` walks a handler
 * set that is empty. Measured 2026-09-08 by corrupting `settings.json` and
 * relaunching the shipped AppImage: the file was quarantined, the settings were
 * restored, and the command line said only its banner. **First launch after a
 * crash is exactly when a settings file is most likely to be corrupt, and it
 * was the one moment nothing could be said.**
 *
 * ⚠ So a notice with nobody to hear it is HELD rather than dropped, and drained
 * when a listener arrives. `hasListeners` is documented as being for a command
 * that must DEGRADE when the shell is absent; holding is that degrade, and
 * unlike the use its comment warns against, the drafter reads the same sentence
 * either way — only later.
 *
 * ⚠⚠ **The PAYLOAD is held, never the rendered string.** On the startup path
 * these emits happen BEFORE `setDrafting`, and `t()` reads the language from
 * that store — so a sentence rendered at emit time would come out in English
 * for a French drafter. Rendering at drain time also lets `configPaths()`
 * resolve first, which three of the four need anyway.
 */
export type SettingsNotice =
  | { readonly kind: "restored"; readonly corrupt: string }
  | { readonly kind: "notSaving" }
  | { readonly kind: "backupFailed" }
  | { readonly kind: "ignoredValues"; readonly keys: readonly string[] };

const pendingNotices: SettingsNotice[] = [];

/** Emit if anybody can hear it; hold it if nobody can. */
function sayOrHold(notice: SettingsNotice): void {
  switch (notice.kind) {
    case "restored":
      if (bus.hasListeners("settings:restored")) bus.emit("settings:restored", { corrupt: notice.corrupt });
      else pendingNotices.push(notice);
      return;
    case "notSaving":
      if (bus.hasListeners("settings:notSaving")) bus.emit("settings:notSaving", undefined);
      else pendingNotices.push(notice);
      return;
    case "backupFailed":
      if (bus.hasListeners("settings:backupFailed")) bus.emit("settings:backupFailed", undefined);
      else pendingNotices.push(notice);
      return;
    case "ignoredValues":
      if (bus.hasListeners("settings:ignoredValues")) bus.emit("settings:ignoredValues", { keys: [...notice.keys] });
      else pendingNotices.push(notice);
      return;
  }
}

/**
 * Take everything said while nobody was listening, and empty the queue.
 *
 * ⚠ Drained by `SettingsNotices` on mount, AFTER it subscribes — so a notice
 * arriving in between is delivered live rather than falling between the two.
 */
export function drainSettingsNotices(): SettingsNotice[] {
  const out = pendingNotices.slice();
  pendingNotices.length = 0;
  return out;
}

export async function reloadSettingsFiles(
  defaults: DraftingSettings,
  opts: { readonly initial?: boolean } = {},
): Promise<"applied" | "unchanged"> {
  const [settingsText, bindingsText] = await Promise.all([
    settingsLoad().catch(() => null),
    keybindingsLoad().catch(() => null),
  ]);
  if (opts.initial && settingsText === null && !hasCompletedFirstBoot()) {
    openFirstBoot();
  }
  if (
    lastWritten &&
    (settingsText ?? "") === lastWritten.settings &&
    (bindingsText ?? "") === lastWritten.keybindings
  ) {
    return "unchanged";
  }
  /**
   * ⚠ Set BEFORE the store is filled, so a save triggered by `setDrafting`
   * itself cannot slip through ahead of the flag.
   */
  /**
   * ⚠ The backup is only READ when the file will not parse. Loading it on every
   * focus re-read would be a file access per window activation to answer a
   * question that is almost always "the settings are fine".
   */
  let effective = settingsText;
  refuseSettingsWrite = settingsUnreadable(settingsText);
  if (refuseSettingsWrite) {
    const plan = recoveryPlan(settingsText, await settingsBackupLoad().catch(() => null));
    if (plan.action === "restore") {
      /**
       * ⚠⚠ **The move comes FIRST, and the restore only happens if it worked.**
       * If the unreadable file cannot be moved aside, Draft must keep refusing:
       * carrying on would leave the drafter's only copy in place with writing
       * re-enabled, which is the original defect with an encouraging message
       * attached.
       */
      const corrupt = await settingsQuarantine().catch(() => null);
      if (corrupt !== null) {
        effective = plan.text;
        refuseSettingsWrite = false;
        sayOrHold({ kind: "restored", corrupt });
      }
    }
  }
  /**
   * ⚠ No path in the payload: persistence does not know it, and inventing
   * `"settings.json"` would put a name in a drafter's sentence that is not the
   * name of any file on their disk. **The listener resolves the real one from
   * `configPaths()`** — it is the surface that has to say it.
   */
  if (refuseSettingsWrite) sayOrHold({ kind: "notSaving" });
  /**
   * ⚠⚠ **Collected as the merge walks, and reported ONLY when something was
   * actually refused.** A drafter whose file is fine must hear nothing — a
   * message that appears on an ordinary start is one that teaches them to
   * dismiss the channel these three other sentences also use.
   */
  const ignored: string[] = [];
  useSettingsStore.getState().setDrafting(applyFiles(defaults, effective, bindingsText, ignored));
  /**
   * ⚠ Not latched to once-a-session like `backupFailed`, and the difference is
   * that this one cannot repeat on its own: a reload whose files match what was
   * last seen returns "unchanged" above and never reaches here. Saying it again
   * therefore means the drafter has EDITED the file and it is still wrong,
   * which is exactly when they want to hear it.
   */
  if (ignored.length > 0) sayOrHold({ kind: "ignoredValues", keys: ignored });
  lastWritten = {
    settings: effective ?? "",
    keybindings: bindingsText ?? "",
  };
  /**
   * ⚠⚠ **Taken after a successful parse, and only then.** A copy made at write
   * time can capture a half-written file — and a partial write is one of the
   * ways this whole situation arises, so backing up at that moment would
   * preserve the damage rather than the settings.
   */
  if (!refuseSettingsWrite && effective !== null) await backUp(effective);
  return "applied";
}

/**
 * The shipped defaults — the immutable half of §11.1's cascade.
 *
 * Captured ONCE, at module load, before anything has been applied over it. Read
 * from the store later it would be whatever the last file said, and the diff
 * would then be empty forever — a settings file that stopped recording anything
 * the moment it was first read.
 */
const SHIPPED: DraftingSettings = { ...useSettingsStore.getState().drafting };

/** The shipped defaults, for anything that needs to compare against them. */
export const shippedDefaults = (): DraftingSettings => ({ ...SHIPPED });

/**
 * Read both files and apply them, then keep writing them back.
 *
 * **Loading is awaited before subscribing**, or the first debounced save would
 * race the load and write the defaults over the file a drafter just came back
 * to — the classic shape of "my settings reset themselves".
 */
/**
 * Write `settings.json` NOW, rather than at the end of the debounce.
 *
 * ⚠⚠ **The update restart is why this exists.** The subscription above waits
 * 400 ms so that one gesture is one write — right for a drafter dragging a
 * slider, and fatal for the last write before the process is replaced. The
 * reopen list would have been written into a settings file that never reached
 * the disk, and the failure would have looked like "the update forgot my
 * drawings" with nothing in the code obviously wrong.
 *
 * ⚠ The pending debounce is deliberately NOT cancelled — it is local to
 * `startSettingsPersistence`, and if it fires afterwards it writes the same
 * content. Reaching for it would buy nothing and couple the two.
 */
export async function flushSettings(): Promise<void> {
  const files = filesFor(SHIPPED, useSettingsStore.getState().drafting);
  lastWritten = files;
  // ⚠ The KEYBINDINGS go either way — see `refuseSettingsWrite`.
  await Promise.all([
    refuseSettingsWrite ? Promise.resolve() : settingsSave(files.settings),
    keybindingsSave(files.keybindings),
  ]);
}

export async function startSettingsPersistence(): Promise<() => void> {
  try {
    await reloadSettingsFiles(SHIPPED, { initial: true });
  } catch {
    // A corrupt or unreadable file must not stop the app starting. The defaults
    // are already in the store, so there is nothing to repair — and a drafter
    // who has lost their preferences would rather find out by looking than by
    // not launching.
    console.warn("Settings could not be read; starting with the defaults.");
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsub = useSettingsStore.subscribe((state, prev) => {
    if (state.drafting === prev.drafting) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const files = filesFor(SHIPPED, state.drafting);
      lastWritten = files;
      if (refuseSettingsWrite) {
        // ⚠⚠ The one place the loss used to happen. Nothing is written, and the
        // drafter is told once by whoever handles `settings:notSaving` — a
        // silent refusal is its own mystery: the setting does not stick, nothing
        // says why, and the natural next step is to go looking for a file to
        // delete.
        console.warn("settings.json was not readable; not saving over it.");
      } else {
        void settingsSave(files.settings).catch(() => {
          console.warn("settings.json could not be saved.");
        });
      }
      void keybindingsSave(files.keybindings).catch(() => {
        console.warn("keybindings.json could not be saved.");
      });
    }, DEBOUNCE_MS);
  });

  /**
   * §11.1's "saving a settings file takes effect immediately, without restart",
   * as far as a browser-hosted app can honestly reach.
   *
   * ⚠ **On window FOCUS rather than a file watcher**, and the limit is worth
   * stating rather than implying: a drafter who edits the file in another
   * program and comes back sees it applied, which is the workflow. One who edits
   * it on a second monitor while Draft stays in front does not, until they click
   * into it or run `SETTINGSRELOAD`. A real watcher is a Rust dependency and an
   * event channel; this is a `focus` listener, and it covers the case the
   * sentence is about.
   */
  const onFocus = () => {
    void reloadSettingsFiles(SHIPPED);
  };
  window.addEventListener("focus", onFocus);

  return () => {
    clearTimeout(timer);
    unsub();
    window.removeEventListener("focus", onFocus);
  };
}
