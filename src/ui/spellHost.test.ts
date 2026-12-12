import { beforeEach, describe, expect, test, vi } from "vitest";
import { initSpellChecking, spellHasNoDictionary, spellStatus } from "./spellHost";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { CATALOG } from "../i18n/catalog";

/**
 * ⚠⚠ **THE SUBSCRIPTION IS WHAT IS BEING TESTED, not the IPC.**
 *
 * Redline reported a defect of exactly this shape: their user-word list was
 * pushed into the spell engine by ONE caller — a dialog's open handler — so a
 * design without that dialog updates the setting correctly and leaves the engine
 * stale. **The button appears to do nothing and nothing is wrong anywhere you
 * would look.**
 *
 * ⚠ So every test here goes through the SETTINGS STORE, never by calling
 * `setSpellChecking` directly. A test that called the IPC would prove the IPC
 * works and be blind to the wiring, which is the whole defect.
 */

const calls: { enabled: boolean; language: string }[] = [];

vi.mock("../ipc/commands", () => ({
  setSpellChecking: (enabled: boolean, language: string) => {
    calls.push({ enabled, language });
    // ⚠ Mirrors the measured behaviour: a language with no dictionary comes back
    // EMPTY rather than as an error. `fr_FR` is not installed on this machine.
    const ok = enabled && language.startsWith("en");
    return Promise.resolve({ enabled, languages: ok ? [language] : [] });
  },
}));

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * ⚠⚠ **Every subscription is stopped, and the first version of this file did not
 * do it.** `initSpellChecking` installs a store subscriber that lives for the
 * process; a test that leaves one running keeps applying in the NEXT test, which
 * showed up as two IPC calls where one was expected. **A leaked subscriber makes
 * a suite order-dependent**, and the failure names the wrong thing — it reads as
 * the subscriber firing twice rather than as two subscribers firing once.
 */
const stops: (() => void)[] = [];
const start = (): void => void stops.push(initSpellChecking());

describe("§358: the setting reaches the webview", () => {
  beforeEach(() => {
    while (stops.length) stops.pop()!();
    calls.length = 0;
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, spellCheck: true, language: "en-US" },
    }));
  });

  test("⚠ it is applied at startup, without anyone touching a dialog", async () => {
    start();
    await settle();
    expect(calls).toEqual([{ enabled: true, language: "en_US" }]);
  });

  test("⚠⚠ turning it OFF reaches the webview — the stale-cache defect", async () => {
    /**
     * The Redline shape, asserted through the store. If the subscription is
     * removed, the setting still changes and this is the only thing that
     * notices.
     */
    start();
    await settle();
    calls.length = 0;
    useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, spellCheck: false } }));
    await settle();
    expect(calls, "the toggle did not reach the webview").toEqual([
      { enabled: false, language: "en_US" },
    ]);
  });

  test("⚠⚠ changing the LANGUAGE reaches it too — the half easy to leave out", async () => {
    // A drafter switching Draft to French must get French squiggles. Watching
    // only the toggle would keep checking their prose against the language the
    // app started in.
    start();
    await settle();
    calls.length = 0;
    useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, language: "fr-FR" } }));
    await settle();
    expect(calls).toEqual([{ enabled: true, language: "fr_FR" }]);
  });

  test("⚠ an unrelated setting does NOT re-ask", async () => {
    // The control. Without it, a subscriber that fired on every settings write
    // would pass every test above and hammer the IPC on each keystroke of the
    // grid spacing.
    start();
    await settle();
    calls.length = 0;
    useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, textHeight: 3.5 } }));
    await settle();
    expect(calls).toEqual([]);
  });
});

describe("⚠⚠ a missing dictionary is DETECTED, not assumed", () => {
  beforeEach(() => {
    while (stops.length) stops.pop()!();
    calls.length = 0;
  });

  test("English installed: the request took", async () => {
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, spellCheck: true, language: "en-US" },
    }));
    start();
    await settle();
    expect(spellStatus()?.languages).toEqual(["en_US"]);
    expect(spellHasNoDictionary()).toBe(false);
  });

  test("⚠⚠ French requested, none installed: enabled but EMPTY", async () => {
    /**
     * ⚠ The measured behaviour, and the reason the read-back exists: WebKitGTK
     * accepts the language, reports no error, and checks nothing. **A
     * successful call with a well-formed empty result** — indistinguishable
     * from a machine where nobody has typed a mistake yet.
     */
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, spellCheck: true, language: "fr-FR" },
    }));
    start();
    await settle();
    expect(spellStatus()?.enabled).toBe(true);
    expect(spellStatus()?.languages).toEqual([]);
    expect(spellHasNoDictionary(), "a missing dictionary went undetected").toBe(true);
  });

  test("⚠ switched OFF is not a missing dictionary", async () => {
    // The two states both show no squiggles and must not share a message: one
    // is the drafter's choice and the other is a machine they can fix.
    useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, spellCheck: false } }));
    start();
    await settle();
    expect(spellHasNoDictionary()).toBe(false);
  });
});

describe("⚠⚠ every occurrence of a placeholder is substituted", () => {
  /**
   * ⚠⚠ **THIS TEST USED TO NAME `spell.echo.dictionaryMissing` AND BROKE WHEN
   * THAT SENTENCE WAS REWORDED — which is the finding, not the inconvenience.**
   *
   * It was written to check that `t.ts`'s replace uses a `/g` regex, and it
   * checked that ONE key happened to say the language twice. **A guard pinned to
   * a witness rather than to the property dies whenever the witness changes for
   * unrelated reasons** — here, a French grammar fix that moved the endonym into
   * parentheses and left it named once.
   *
   * ⚠ So it now DERIVES its witness: 12 keys in the catalogue repeat a
   * placeholder, and the test finds one rather than being told. Rewording any
   * single one of them can no longer make this check vacuous or red.
   */
  test("a formatter that replaced only the first would ship a half-broken message", () => {
    const repeated = Object.entries(CATALOG).find(([, v]) => {
      if (typeof v !== "string") return false;
      const ph = v.match(/\{(\w+)\}/g) ?? [];
      return ph.length > 1 && new Set(ph).size < ph.length;
    });
    expect(repeated, "no catalogue key repeats a placeholder — this check is now blind").toBeDefined();

    const [key, template] = repeated as [string, string];
    const name = (template.match(/\{(\w+)\}/g) ?? []).find(
      (x, _i, all) => all.filter((y) => y === x).length > 1,
    ) as string;
    const times = (template.match(new RegExp(name.replace(/[{}]/g, "\\$&"), "g")) ?? []).length;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rendered = t(key as any, { [name.slice(1, -1)]: "WITNESS" } as any);
    expect(rendered, `a placeholder survived substitution in ${key}`).not.toContain(name);
    expect(
      rendered.match(/WITNESS/g)?.length,
      `${key} repeats ${name} ${times}x and only some were substituted`,
    ).toBe(times);
  });

  test("the missing-dictionary sentence resolves its own placeholder", () => {
    // ⚠ The spell key keeps a check of its own — it names the language ONCE now,
    //   in parentheses, because the endonym is a label and not an adjective.
    const rendered = t("spell.echo.dictionaryMissing", { language: "French" });
    expect(rendered, "a placeholder survived substitution").not.toContain("{language}");
    expect(rendered, "the sentence no longer names the language at all").toContain("French");
  });
});
