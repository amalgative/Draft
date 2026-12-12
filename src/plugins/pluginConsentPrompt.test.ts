import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registryCore";
import {
  approvePlugin,
  consentState,
  forgetLoaded,
  noteLoaded,
  onConsentChanged,
  revokeAllPlugins,
} from "./pluginConsent";
import { pluginConsentAsk } from "./pluginConsentPrompt";

/**
 * §5.3 — the drafter is asked at a plugin's first READ, and the two facts it can
 * report are different sentences rather than two spellings of one.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const A = "a".repeat(64);
const B = "b".repeat(64);

async function ask(answer: string | null): Promise<{ allowed: boolean; said: string[] }> {
  const said: string[] = [];
  const session = new CommandSession(new Drawing("d1", "D1"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => said.push(text),
  });
  let allowed = false;
  const running = session.run(pluginConsentAsk("demo", (a) => (allowed = a)));
  await settle();
  if (answer === null) session.cancel();
  else session.submitText(answer);
  await settle();
  await running.catch(() => {});
  return { allowed, said };
}

beforeEach(() => {
  onConsentChanged(null);
  revokeAllPlugins();
  forgetLoaded("demo");
});

describe("asking the drafter", () => {
  it("Yes approves the source that is actually running", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask("Yes");
    expect(allowed).toBe(true);
    expect(consentState("demo", A)).toBe("approved");
  });

  it("No approves nothing", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask("No");
    expect(allowed).toBe(false);
    expect(consentState("demo", A)).toBe("new");
  });

  /** ⚠⚠ Escape must never be a grant. A dismissed permission question is unanswered. */
  it("CANCELLING is a refusal", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask(null);
    expect(allowed).toBe(false);
    expect(consentState("demo", A)).toBe("new");
  });

  /**
   * ⚠⚠ **THE TWO NON-ANSWERS BEHAVE DIFFERENTLY, and BOTH land safe — which I
   * had backwards twice.** My first version asserted *"anything that is not Yes
   * is a refusal"* and hung the suite for five seconds; my second assumed the
   * opposite pairing and hung it again. **Measured: an unrecognised word
   * re-asks, and an empty submit ends the command as a refusal.** Neither
   * grants, which is the property that matters and the one I could not have
   * reasoned my way to.
   */
  it("an unrecognised word asks again instead of deciding", async () => {
    noteLoaded("demo", A);
    const session = new CommandSession(new Drawing("d1", "D1"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    let answered = 0;
    let finished = false;
    const running = session
      .run(pluginConsentAsk("demo", () => answered++))
      .then(() => {
        finished = true;
      });
    await settle();
    for (const noise of ["maybe", "Noo"]) {
      session.submitText(noise);
      await settle();
      expect(finished, noise).toBe(false);
      expect(answered, noise).toBe(0);
    }
    session.cancel();
    await settle();
    await running.catch(() => {});
    expect(consentState("demo", A)).toBe("new");
  });

  it("an empty submit is a refusal, never a default yes", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask("");
    expect(allowed).toBe(false);
    expect(consentState("demo", A)).toBe("new");
  });

  it("No is a refusal", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask("No");
    expect(allowed).toBe(false);
  });

  /**
   * ⚠ **`y` IS a yes**, because keyword matching in this app is by prefix and
   * that is the prompt grammar every other command uses. Pinned rather than
   * excluded: my first version of the test above listed `y` among the
   * refusals, which would have made this command the one place where the
   * drafter's habitual answer silently did nothing.
   */
  it("the usual prefix answer works, as it does everywhere else", async () => {
    noteLoaded("demo", A);
    const { allowed } = await ask("y");
    expect(allowed).toBe(true);
  });

  /** ⚠ Nothing is running under this id — refuse rather than describe a ghost. */
  it("a plugin that is not loaded is refused without a prompt", async () => {
    const { allowed, said } = await ask("Yes");
    expect(allowed).toBe(false);
    expect(said).toEqual([]);
  });

  it("an already-approved plugin is not asked again", async () => {
    approvePlugin("demo", A);
    noteLoaded("demo", A);
    const { allowed, said } = await ask("No");
    expect(allowed).toBe(true);
    expect(said).toEqual([]);
  });

  /**
   * ⚠⚠ The whole reason consent is keyed on a hash: changed source asks again,
   * and it says something different when it does.
   */
  it("CHANGED source asks again, and says a different thing than NEW does", async () => {
    approvePlugin("demo", A);
    noteLoaded("demo", B);
    const changed = await ask("Yes");
    expect(changed.allowed).toBe(true);
    expect(consentState("demo", B)).toBe("approved");

    revokeAllPlugins();
    noteLoaded("demo", A);
    const fresh = await ask("Yes");
    expect(changed.said[0]).not.toBe(fresh.said[0]);
    expect(changed.said[0]).toBeTruthy();
  });

  it("approving records against the LOADED source, never another", async () => {
    approvePlugin("demo", A);
    noteLoaded("demo", B);
    await ask("Yes");
    expect(consentState("demo", A)).toBe("changed");
  });
});

describe("⚠ the ask is not something a drafter or a plugin can invoke", () => {
  it("is not on the register", () => {
    pluginConsentAsk("demo", () => {});
    expect(registry.get("plugin.demo.__consent")).toBeUndefined();
    expect(registry.resolve("__consent")).toBeUndefined();
  });
});
