import { beforeEach, describe, expect, test, vi } from "vitest";
// ⚠ Statically imported: `recoveryPlan` is PURE, so the decision table below
// needs no fresh module graph. It used to `await import` inside the test, which
// pays a full re-transform of the graph every prior `resetModules` invalidated
// — and under load that is what pushed it past the 5s default timeout. The
// wiring tests still reset, because module state is exactly what they assert.
import { recoveryPlan } from "./settingsPersistence";

/**
 * ⚠⚠ **THE BACKUP, AND THE BRANCH WHERE IT MUST NOT FIRE.**
 *
 * `settings:notSaving` stopped Draft overwriting a file it could not read. That
 * protects what is left and gives the drafter nothing back. The backup is the
 * other half — but a recovery has a failure mode the refusal does not:
 * **restoring while the unreadable file is still in place re-enables writing
 * over it.** That is the original defect with an encouraging message attached,
 * and it is the case worth the most care here.
 *
 * ⚠ Each test re-imports the module, because the refusal flag, the last copy
 * and the "said it once" latch are module state — and one of the properties
 * under test is precisely that the latch holds ACROSS reloads.
 */

let file: string | null = null;
let bindings: string | null = null;
let backup: string | null = null;
let quarantine: () => Promise<string> = () => Promise.resolve("/cfg/settings.corrupt.json");
let backupSave: () => Promise<void> = () => Promise.resolve();
const written: string[] = [];
const copied: string[] = [];
let quarantineCalls = 0;

vi.mock("../ipc/commands", () => ({
  settingsLoad: () => Promise.resolve(file),
  settingsSave: (json: string) => {
    written.push(json);
    return Promise.resolve();
  },
  keybindingsLoad: () => Promise.resolve(bindings),
  keybindingsSave: () => Promise.resolve(),
  settingsBackupLoad: () => Promise.resolve(backup),
  settingsBackupSave: (json: string) =>
    backupSave().then(() => {
      copied.push(json);
    }),
  settingsQuarantine: () => {
    quarantineCalls++;
    return quarantine();
  },
}));

interface Fresh {
  reload: () => Promise<unknown>;
  refused: () => boolean;
  macros: () => Record<string, string[]>;
  events: { name: string; payload: unknown }[];
}

/** A clean module graph, its store, and a recorder on its bus. */
async function fresh(): Promise<Fresh> {
  vi.resetModules();
  const persistence = await import("./settingsPersistence");
  const { useSettingsStore } = await import("./settingsStore");
  const { bus } = await import("../ipc/bus");
  const events: { name: string; payload: unknown }[] = [];
  for (const name of [
    "settings:notSaving",
    "settings:restored",
    "settings:backupFailed",
    "settings:ignoredValues",
  ] as const) {
    bus.on(name, (payload: unknown) => void events.push({ name, payload }));
  }
  const defaults = useSettingsStore.getState().drafting;
  return {
    reload: () => persistence.reloadSettingsFiles(defaults),
    refused: () => persistence.settingsWriteRefused(),
    macros: () => useSettingsStore.getState().drafting.macros,
    events,
  };
}

const named = (f: Fresh, n: string) => f.events.filter((e) => e.name === n);

beforeEach(() => {
  file = null;
  bindings = null;
  backup = null;
  quarantine = () => Promise.resolve("/cfg/settings.corrupt.json");
  backupSave = () => Promise.resolve();
  written.length = 0;
  copied.length = 0;
  quarantineCalls = 0;
});

describe("⚠⚠ the decision, as a table", () => {
  test("every cell", () => {
    const good = '{"textHeight":7}';
    const bad = '{"textHeight":7';
    expect(recoveryPlan(good, null), "a readable file needs nothing").toEqual({ action: "use" });
    expect(recoveryPlan(null, good), "ABSENT is not unreadable — a first run must write").toEqual({
      action: "use",
    });
    expect(recoveryPlan(good, bad), "a bad backup is irrelevant when the file is fine").toEqual({
      action: "use",
    });
    expect(recoveryPlan(bad, good)).toEqual({ action: "restore", text: good });
    expect(recoveryPlan(bad, null), "nothing to restore — refuse").toEqual({ action: "refuse" });
    /**
     * ⚠⚠ The cell that matters most. A backup that does not parse is not a
     * lesser backup, it is not a backup: restoring it would replace one
     * unreadable file with another and report a recovery.
     */
    expect(recoveryPlan(bad, bad), "an unreadable BACKUP was treated as usable").toEqual({
      action: "refuse",
    });
  });
});

describe("⚠⚠ the recovery, driven through the real load path", () => {
  test("an unreadable file with a good backup is restored, and says where the file went", async () => {
    file = '{"macros":{"qq":["LINE"]}';
    backup = '{"macros":{"qq":["LINE","0,0"]}}';
    const f = await fresh();
    await f.reload();
    expect(f.macros(), "the backup's contents did not reach the store").toEqual({
      qq: ["LINE", "0,0"],
    });
    expect(quarantineCalls, "the unreadable file was not moved aside").toBe(1);
    expect(f.refused(), "writing is safe once the file is out of the way").toBe(false);
    expect(named(f, "settings:restored")[0]?.payload).toEqual({
      corrupt: "/cfg/settings.corrupt.json",
    });
    expect(named(f, "settings:notSaving"), "both sentences would contradict each other").toHaveLength(0);
  });

  test("⛔⛔ if the file CANNOT be moved aside, Draft keeps refusing", async () => {
    /**
     * ⚠⚠ The branch that would be the original defect wearing a friendly
     * message. The drafter's only copy is still sitting there; re-enabling
     * writes because a backup happened to exist would overwrite it.
     */
    file = '{"macros":{"qq":["LINE"]}';
    backup = '{"textHeight":9}';
    quarantine = () => Promise.reject(new Error("read-only directory"));
    const f = await fresh();
    await f.reload();
    expect(f.refused(), "writing was re-enabled over a file still in place").toBe(true);
    expect(named(f, "settings:notSaving"), "the drafter was told nothing").toHaveLength(1);
    expect(named(f, "settings:restored"), "a recovery was announced that did not happen").toHaveLength(0);
  });

  test("⚠ a readable file is copied, and says nothing", async () => {
    file = '{"textHeight":7}';
    const f = await fresh();
    await f.reload();
    expect(copied, "the last good text was not backed up").toEqual(['{"textHeight":7}']);
    expect(f.events, "an ordinary start reported something").toHaveLength(0);
    expect(quarantineCalls, "an ordinary start moved a file").toBe(0);
  });

  test("⚠ an ABSENT file is not backed up — there is nothing to copy", async () => {
    // The control that stops the backup writing "null" or "{}" over a real one.
    file = null;
    const f = await fresh();
    await f.reload();
    expect(copied).toEqual([]);
    expect(f.events).toHaveLength(0);
  });

  test("⚠⚠ a failed backup is reported ONCE, not on every focus", async () => {
    file = '{"textHeight":7}';
    backupSave = () => Promise.reject(new Error("disk full"));
    const f = await fresh();
    await f.reload();
    file = '{"textHeight":8}'; // a second read, as a window focus would produce
    await f.reload();
    expect(named(f, "settings:backupFailed"), "said on every reload — that is noise").toHaveLength(1);
    expect(f.refused(), "a failed BACKUP must not stop settings being saved").toBe(false);
  });

  test("⚠⚠ unchanged settings are not re-copied when the BINDINGS change", async () => {
    /**
     * ⛔ **The first version of this test drove two reloads with an identical
     * file and passed against a mutant with the check deleted.** It never
     * reached the check: `reloadSettingsFiles` returns "unchanged" early when
     * BOTH files match what was last seen, so the copy was skipped by a
     * different guard entirely, and the test was named after the one it was not
     * exercising.
     *
     * ⚠ The path that reaches it is a reload where `keybindings.json` changed
     * and `settings.json` did not — an external edit to the bindings, which is
     * exactly what the focus re-read exists for.
     */
    file = '{"textHeight":7}';
    bindings = "[]";
    const f = await fresh();
    await f.reload();
    bindings = '[{"alias":"zz","command":"LINE"}]';
    await f.reload();
    expect(copied, "the settings text was copied again though it had not changed").toHaveLength(1);
  });
});

describe("⚠⚠ a rejected value is REPORTED, not merely refused", () => {
  test("the wrong-shaped keys reach the bus", async () => {
    /**
     * ⚠ Refusing silently is strictly better than letting a string into the
     * store, and still not the end state: a setting the drafter wrote down did
     * not take effect, and nothing on screen distinguishes that from Draft
     * disagreeing with them about what they typed.
     */
    file = '{"gridSpacing": "banana", "snaps": {"nearest": 5}, "textHeight": 7}';
    const f = await fresh();
    await f.reload();
    const said = named(f, "settings:ignoredValues");
    expect(said, "a wrong-shaped value was refused in silence").toHaveLength(1);
    expect((said[0].payload as { keys: string[] }).keys).toEqual(["gridSpacing", "snaps.nearest"]);
  });

  test("⚠ a clean file says NOTHING — the control", async () => {
    /**
     * Without this, the assertion above passes against an emit that fires on
     * every start. A sentence on an ordinary launch teaches a drafter to
     * dismiss the channel the other three settings messages also use.
     */
    file = '{"textHeight": 7}';
    const f = await fresh();
    await f.reload();
    expect(
      named(f, "settings:ignoredValues"),
      "an ordinary start reported a rejection",
    ).toHaveLength(0);
  });
});
