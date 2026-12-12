import { describe, expect, it } from "vitest";
import {
  performCloseChoice,
  tabAuthoriser,
  windowAuthoriser,
  type CloseDeps,
} from "./closeDecision";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";

/**
 * What happens when a drafter answers *"closing this would lose work"*.
 *
 * ⛔⛔ **Reported 2026-09-11: the window's ✕ clicked five times gave five red
 * lines, and no way to act.** The refusal named `QUIT` — a command the drafter
 * would have to go and type — where a pop-up should have asked. Worse, the two
 * paths disagreed: typing `CLOSE` asked, clicking the ✕ refused, so the gesture
 * a drafter actually uses was the one with no affordance.
 *
 * ⚠⚠ **Every assertion here is about the DECISION, because the dialog itself
 * cannot be tested in this repo at all** — no jsdom, no testing-library. That is
 * precisely how the tab's ✕ came to destroy a drawing silently in the first
 * place. So the component is three buttons with no logic, and everything that
 * can be wrong is in `performCloseChoice`.
 */
const dirty = (name: string): Drawing => {
  const d = new Drawing(name, name);
  d.add(makeLine("L", pt(0, 0), pt(1, 0), d.activeLayer));
  return d;
};

/** A recording set of dependencies. */
function deps(over: Partial<CloseDeps> = {}) {
  const calls: string[] = [];
  const base: CloseDeps = {
    unsaved: [dirty("A")],
    saveEach: async (d) => {
      calls.push(`save:${d.name}`);
      return true;
    },
    authorise: async () => void calls.push("authorise"),
    reissue: async () => void calls.push("close"),
    ...over,
  };
  return { d: base, calls };
}

describe("⛔ Cancel keeps the window and authorises nothing", () => {
  it("⛔ touches neither guard, so the ✕ still refuses afterwards", async () => {
    const { d, calls } = deps();
    expect(await performCloseChoice("cancel", d)).toBe("stayed");
    expect(
      calls,
      "Cancel authorised a guard — the next ✕ would close and lose the work " +
        "without asking",
    ).toEqual([]);
  });
});

describe("⛔⛔ Don't Save closes, and authorises before it does", () => {
  it("⛔ and in that ORDER — authorised before the close is re-issued", async () => {
    const { d, calls } = deps();
    expect(await performCloseChoice("discard", d)).toBe("closed");
    expect(
      calls,
      "the close was asked for before the guards were satisfied — the handler " +
        "consults them, so telling it afterwards is telling it too late",
    ).toEqual(["authorise", "close"]);
  });

  it("⚠ saves nothing — that is what Don't Save means", async () => {
    const { d, calls } = deps();
    await performCloseChoice("discard", d);
    expect(calls.filter((c) => c.startsWith("save:"))).toEqual([]);
  });
});

describe("⛔⛔ Save closes only if EVERY drawing was actually saved", () => {
  it("⛔ saves each unsaved drawing, then closes", async () => {
    const { d, calls } = deps({ unsaved: [dirty("A"), dirty("B")] });
    expect(await performCloseChoice("save", d)).toBe("closed");
    expect(calls).toEqual(["save:A", "save:B", "authorise", "close"]);
  });

  /**
   * ⛔⛔ **A CANCELLED FILE PICKER IS NOT "DISCARD".** A never-saved drawing has
   * no path, so Save opens a picker — and a drafter who cancels it has answered
   * nothing. Closing then would destroy the work they had just tried to keep.
   */
  it("⛔ a refused save keeps the window and authorises NOTHING", async () => {
    const { d, calls } = deps({ saveEach: async () => false });
    expect(
      await performCloseChoice("save", d),
      "a cancelled save closed the window and lost the drawing",
    ).toBe("stayed");
    expect(calls, "a guard was authorised despite nothing being saved").toEqual([]);
  });

  it("⛔ and stops at the FIRST failure rather than asking about the rest", async () => {
    const tried: string[] = [];
    const { d } = deps({
      unsaved: [dirty("A"), dirty("B"), dirty("C")],
      saveEach: async (x) => {
        tried.push(x.name);
        return x.name !== "B";
      },
    });
    expect(await performCloseChoice("save", d)).toBe("stayed");
    expect(
      tried,
      "it kept opening pickers after the drafter had already backed out of one",
    ).toEqual(["A", "B"]);
  });

  /** ⚠ Nothing unsaved is the degenerate case, and it must still close. */
  it("⚠ with nothing to save it just closes", async () => {
    const { d, calls } = deps({ unsaved: [] });
    expect(await performCloseChoice("save", d)).toBe("closed");
    expect(calls).toEqual(["authorise", "close"]);
  });
});

/**
 * ⛔⛔ **THE TWO DOORS, which is what the second report was about.** The
 * dialog was wired to the WINDOW event alone, so clicking a TAB's ✕ still got
 * the refusal, where it should ask whether to save when a drawing is closed. The
 * guards differ between the doors, and these are where that difference lives.
 */
describe("⛔⛔ each door authorises its own guards", () => {
  it("⛔ a WINDOW close satisfies the frontend guard AND the Rust one, in order", async () => {
    const calls: string[] = [];
    await windowAuthoriser(
      () => calls.push("allowQuit"),
      async () => void calls.push("allowNextClose"),
    )();
    expect(
      calls,
      "the RUST guard is what actually refuses the window — satisfying only the " +
        "frontend one is a close refused by the guard the drafter just satisfied",
    ).toEqual(["allowQuit", "allowNextClose"]);
  });

  it("⛔ a TAB close authorises the closeGuard ledger for THAT drawing", async () => {
    const ids: string[] = [];
    await tabAuthoriser((id) => ids.push(id), "d7")();
    expect(ids, "the wrong drawing was authorised, or none was").toEqual(["d7"]);
  });

  /** ⚠ And it authorises only ONE — a tab ✕ must not license closing others. */
  it("⚠ and only that one", async () => {
    const ids: string[] = [];
    await tabAuthoriser((id) => ids.push(id), "d7")();
    expect(ids).toHaveLength(1);
  });
});
