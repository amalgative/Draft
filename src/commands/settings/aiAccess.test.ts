import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import {
  approvePlugin,
  noteLoaded,
  onConsentChanged,
  pluginApprovals,
  revokeAllPlugins,
} from "../../plugins/pluginConsent";
/**
 * ⚠ Only the flag is faked, and only because it can otherwise be set solely by
 * a rejected write to the real config file. Mocking the whole IPC module to
 * reach one boolean would put the test's weight on machinery it is not about.
 */
const persistFailed = vi.fn<() => boolean>(() => false);
vi.mock("../../plugins/pluginConsentStore", () => ({
  consentPersistFailed: () => persistFailed(),
  clearConsentPersistFailure: () => {},
}));

/**
 * AIACCESS — one surface for *"what has read this drawing"*, whether the answer
 * came over a socket or out of a folder.
 *
 * ⚠⚠ **Until plugins were wired in, this command REFUSED OUTRIGHT whenever no
 * client was connected.** A drafter with approvals on disk and no bridge running
 * could not open the only place that lists them — **so their route to withdraw a
 * plugin was a socket they were not using.**
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const HASH = "a".repeat(64);

/**
 * ⚠⚠ **The KIND is captured, not only the text.** A refusal and a success can
 * carry the same plugin name — and did: a test that only looked for the name
 * passed happily while the command told the drafter it had withdrawn something
 * it had not. **What distinguishes them is that one is an error.**
 */
async function run(...answers: string[]): Promise<{ said: string[]; errs: string[] }> {
  const said: string[] = [];
  const errs: string[] = [];
  const session = new CommandSession(new Drawing("d1", "D1"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => {
      said.push(text);
      if (kind === "error") errs.push(text);
    },
  });
  const running = session.run(registry.get("settings.aiaccess")!);
  await settle();
  for (const a of answers) {
    session.submitText(a);
    await settle();
  }
  session.cancel();
  await running.catch(() => {});
  return { said, errs };
}

beforeEach(() => {
  onConsentChanged(null);
  revokeAllPlugins();
  persistFailed.mockReturnValue(false);
});

afterEach(() => {
  onConsentChanged(null);
  revokeAllPlugins();
  vi.unstubAllGlobals();
});

describe("⚠⚠ it opens when a PLUGIN holds access, with no bridge at all", () => {
  it("refuses when nothing holds access — and not with the bridge's advice", async () => {
    const { said } = await run();
    expect(said.length).toBeGreaterThan(0);
    // ⚠ `refuse.noBridge` tells them to set an endpoint, which is wrong advice
    // for someone who wanted to withdraw a plugin. Different sentence.
    expect(said[0]).not.toContain("MCPBRIDGE");
  });

  it("opens and lists an approved plugin", async () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    const { said } = await run();
    expect(said.some((x) => x.includes("demo"))).toBe(true);
  });

  /** ⚠ An approval nobody can see is one nobody can revoke. */
  it("lists an approval whose file is gone, differently from a running one", async () => {
    approvePlugin("ghost", HASH);
    const { said: gone } = await run();
    revokeAllPlugins();
    approvePlugin("ghost", HASH);
    noteLoaded("ghost", HASH);
    const { said: here } = await run();
    // ⚠ Found by content, not by index: `said[0]` is the invocation echo
    // ("AIACCESS"), which is what every run starts with.
    const line = (said: string[]) => said.find((x) => x.includes("ghost"));
    expect(line(gone)).toBeTruthy();
    expect(line(gone)).not.toBe(line(here));
  });
});

describe("⚠⚠ a list about to be acted on must not read as durable when it is not", () => {
  /**
   * A save that failed after a REVOKE leaves the old approval on disk: the
   * plugin the drafter just cut off comes back at the next launch. **They are
   * told before they see the list, because it changes what the list means.**
   */
  it("appears ONLY when a write failed, and BEFORE the sources", async () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    const { said: clean } = await run();
    persistFailed.mockReturnValue(true);
    const { said: warned } = await run();

    // ⚠ By difference rather than by matching text: the invocation echo and the
    // prompt are both echoed too, and a filter that tried to name them was
    // wrong about which lines a run produces.
    const extra = warned.filter((x) => !clean.includes(x));
    expect(extra.length).toBe(1);
    expect(warned.indexOf(extra[0]!)).toBeLessThan(warned.findIndex((x) => x.includes("demo")));
  });
});

describe("withdrawing a plugin", () => {
  it("takes the approval away", async () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    await run("Withdraw", "demo");
    expect(pluginApprovals()).toEqual([]);
  });

  /** ⚠⚠ A withdrawal that silently did nothing is the worst answer to this question. */
  it("names a plugin it does not hold rather than ignoring it", async () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    const { errs } = await run("Withdraw", "nosuch");
    // ⚠ An ERROR naming it. Without the membership check the command echoes the
    // ordinary "withdrawn" sentence with the same name in it, and an assertion
    // that only looked for the name could not tell the two apart.
    expect(errs.some((x) => x.includes("nosuch"))).toBe(true);
    expect(pluginApprovals().length).toBe(1);
  });

  it("cancelling the second prompt withdraws nothing", async () => {
    approvePlugin("demo", HASH);
    noteLoaded("demo", HASH);
    await run("Withdraw");
    expect(pluginApprovals().length).toBe(1);
  });
});
