// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import "./registry";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { CommandSession } from "./session";
import { submitLine } from "./submitLine";
import { registry } from "./registry";
import { askedQuestion } from "./askPrefix";
import { assistantPanelAvailable } from "./askTheAssistant";
import { bus } from "../ipc/bus";
import { appendLog, logLines, resetLog, type LogLine } from "../state/commandLog";
import { askThread } from "../assistant/askThread";
import { isAwaitingAccept, REJECT_KEYWORD, startProposal } from "../assistant/proposalSession";
import { statusMessage } from "./settings/assistantCommand";
import { spaceCommits } from "../ui/spaceCommits";
import { CommandLine } from "../ui/CommandLine";
import { AssistantPanel } from "../ui/panels/AssistantPanel";
import { resetLanguageSource, setLanguageSource, t } from "../i18n/t";

/**
 * §10.1 / Phase 7.3: a command-line line that STARTS WITH A BACKTICK asks the
 * Assistant (`askPrefix.ts`, `askTheAssistant.ts`).
 *
 * ⚠⚠ **The provider is stubbed where every assistant test stubs it: the global
 * `fetch`.** Nothing in here talks to a real local runner. "Ready" answers the
 * Ollama probe with one model and its chat endpoint with a one-line proposal;
 * "not ready" refuses every request, which is "nothing is listening".
 */

const GOOD = JSON.stringify({
  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
  note: "One wall.",
});

interface Wire {
  /** The `content` of every user message sent to a chat endpoint. */
  readonly asked: string[];
}

function stubProvider(ready: boolean): Wire {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (!ready) throw new TypeError("fetch failed: no local model server in tests");
    if (url === "http://127.0.0.1:11434/api/tags") {
      return { ok: true, json: async () => ({ models: [{ name: "m" }] }) };
    }
    if (url === "http://127.0.0.1:11434/api/chat") {
      const body = JSON.parse(init?.body ?? "{}") as { messages?: { role: string; content: string }[] };
      for (const m of body.messages ?? []) if (m.role === "user") asked.push(m.content);
      return { ok: true, json: async () => ({ message: { content: GOOD } }) };
    }
    throw new TypeError(`fetch failed: nothing at ${url}`);
  });
  return { asked };
}

/** Every event the shell would have received. */
function listen() {
  const shown: string[] = [];
  const proposed: unknown[] = [];
  const offs = [
    bus.on("panel:show", (id) => shown.push(id)),
    bus.on("assistant:propose", (p) => proposed.push(p)),
  ];
  return { shown, proposed, off: () => offs.forEach((f) => f()) };
}

function harness() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  // ⚠ The app's own wiring: the session echoes into the same store the
  // command line reads, so history is derived from what a drafter would see.
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => appendLog({ text, kind }),
  });
  return { drawing, session };
}

/** Until the session lets go — the ask holds it while the model "thinks". */
async function untilIdle(session: CommandSession): Promise<void> {
  for (let i = 0; i < 200 && session.isBusy; i++) await new Promise((r) => setTimeout(r, 0));
  expect(session.isBusy, "the ask never let go of the session").toBe(false);
}

const texts = (): string[] => logLines().map((l) => l.text);
const inputs = (): string[] => logLines().filter((l) => l.kind === "input").map((l) => l.text);
const entityCount = (d: Drawing): number => [...d.all()].length;

let events: ReturnType<typeof listen>;
beforeEach(() => {
  resetLog();
  events = listen();
});
afterEach(() => {
  events.off();
  vi.unstubAllGlobals();
  resetLanguageSource();
});

describe("what a backtick line is", () => {
  it("a leading backtick is an ask, and the rest of the line is the question", () => {
    expect(askedQuestion("`how do I hatch")).toBe("how do I hatch");
    expect(askedQuestion("  `  how do I hatch  ")).toBe("how do I hatch");
    // ⚠ A dead-key layout's double press is one prefix, not a quoted backtick.
    expect(askedQuestion("``how do I hatch")).toBe("how do I hatch");
    expect(askedQuestion("`")).toBe("");
    expect(askedQuestion("LINE")).toBeNull();
    expect(askedQuestion("=1200/3")).toBeNull();
    // ⚠ Only a LEADING one: a backtick elsewhere is an ordinary character.
    expect(askedQuestion("a`b")).toBeNull();
  });

  it("⚠ CONTROL — this build has the panel, so the panel cases below are not vacuous", () => {
    expect(assistantPanelAvailable()).toBe(true);
  });

  it("⚠ space does not commit a question at the idle prompt, and still does inside a command", () => {
    expect(spaceCommits(null, "`how")).toBe(false);
    // ⚠ Inside a command the backtick is that command's character.
    expect(spaceCommits("point", "`how")).toBe(true);
    // ⚠ And the rule it sits beside is untouched.
    expect(spaceCommits(null, "LINE")).toBe(true);
  });
});

describe("⚠⚠ `how do I hatch at the top-level prompt", () => {
  it("opens the panel and asks the provider ONCE, with the question", async () => {
    const wire = stubProvider(true);
    const { drawing, session } = harness();
    submitLine(session, "`how do I hatch");
    await untilIdle(session);

    expect(events.shown).toEqual(["assistant"]);
    expect(wire.asked).toEqual(["how do I hatch"]);
    expect(events.proposed).toHaveLength(1);
    expect(texts()).toContain(t("assistant.echo.askedSeePanel"));
    expect(texts()).toContain(t("assistant.echo.note", { provider: "local", note: "One wall." }));
    // ⚠ In the panel's conversation, as SENT.
    expect(askThread(drawing).lines).toEqual([{ question: "how do I hatch", sent: true }]);
  });

  it("⚠⚠ the line typed is the transcript's LAST input, so Up recalls it", async () => {
    stubProvider(true);
    const { session } = harness();
    submitLine(session, "`how do I hatch");
    await untilIdle(session);
    // ⚠ No `ASSISTANT` echo after it, and no second echo of the bare question.
    expect(inputs()).toEqual(["`how do I hatch"]);
  });

  it("⚠⚠ nothing reaches the drawing on the ask alone", async () => {
    stubProvider(true);
    const { drawing, session } = harness();
    const before = entityCount(drawing);
    submitLine(session, "`draw a wall");
    await untilIdle(session);
    // ⚠ The proposal is HANDED OFF (`assistant:propose`); with no shell to take
    // it, nothing runs.
    expect(events.proposed).toHaveLength(1);
    expect(entityCount(drawing)).toBe(before);
  });

  it("⚠⚠ and through the shell's hand-off it waits on Keep/Discard — Discard puts it back", async () => {
    stubProvider(true);
    const { drawing, session } = harness();
    // ⚠ What App.tsx's `assistant:propose` listener does, and only that.
    const joined: Promise<void>[] = [];
    const off = bus.on("assistant:propose", ({ provider, proposal }) => {
      joined.push(startProposal(session, provider, proposal));
    });
    try {
      const before = entityCount(drawing);
      submitLine(session, "`draw a wall");
      for (let i = 0; i < 200 && !isAwaitingAccept(session.pendingPrompt); i++) {
        await new Promise((r) => setTimeout(r, 0));
      }
      expect(isAwaitingAccept(session.pendingPrompt), "the approval step never came up\n" + texts().join("\n")).toBe(true);
      submitLine(session, REJECT_KEYWORD);
      await Promise.all(joined);
      expect(entityCount(drawing)).toBe(before);
      expect(texts()).toContain(t("assistant.echo.rejected"));
    } finally {
      off();
    }
  });
});

describe("⚠ a bare backtick", () => {
  it("opens the panel and asks for its input — and asks the provider nothing", async () => {
    const wire = stubProvider(true);
    const { drawing, session } = harness();
    submitLine(session, "`");
    expect(session.isBusy, "a bare backtick must not run the ask").toBe(false);
    expect(events.shown).toEqual(["assistant"]);
    expect(askThread(drawing).focusWanted).toBe(true);
    expect(wire.asked).toEqual([]);
    expect(inputs()).toEqual(["`"]);
  });
});

describe("⚠⚠ when the assistant cannot answer", () => {
  it("echoes ASSISTANT's own explanation and keeps the question in the panel", async () => {
    const wire = stubProvider(false);
    const { drawing, session } = harness();
    submitLine(session, "`how do I hatch");
    await untilIdle(session);

    // ⚠ The SAME sentence a typed AI gives for the provider it would ask.
    expect(texts()).toContain(statusMessage({ kind: "no-local-runner" }));
    expect(texts()).toContain(t("assistant.echo.keptInPanel"));
    expect(texts()).not.toContain(t("assistant.echo.askedSeePanel"));
    expect(wire.asked).toEqual([]);
    expect(events.proposed).toEqual([]);
    // ⚠ Kept: in the conversation as NOT sent, and back in the input.
    expect(askThread(drawing).lines).toEqual([{ question: "how do I hatch", sent: false }]);
    expect(askThread(drawing).draft).toBe("how do I hatch");
    // ⚠ The panel still opened, so the drafter sees where it went.
    expect(events.shown).toEqual(["assistant"]);
    expect(inputs()).toEqual(["`how do I hatch"]);
  });
});

describe("⚠⚠ inside a running command the line is THAT command's", () => {
  /**
   * HELP's first prompt is free text — a command name — so a backtick there is
   * a character it is entitled to. It must arrive as typed.
   */
  it("a backtick at HELP's name prompt goes to HELP, not to the Assistant", async () => {
    const wire = stubProvider(true);
    const { drawing, session } = harness();
    submitLine(session, "HELP");
    expect(session.pendingPrompt?.kind, "HELP did not ask for a name").toBe("string");
    submitLine(session, "`hatch");
    await untilIdle(session);
    expect(events.shown).toEqual([]);
    expect(wire.asked).toEqual([]);
    expect(askThread(drawing).lines).toEqual([]);
    // ⚠ HELP received it, and answered for the name it was given.
    expect(texts().some((s) => s.includes("`hatch"))).toBe(true);
  });

  it("⚠ and at a point prompt it is refused by the command, not asked", async () => {
    const wire = stubProvider(true);
    const { session } = harness();
    submitLine(session, "LINE");
    expect(session.pendingPrompt?.kind).toBe("point");
    submitLine(session, "`where");
    expect(events.shown).toEqual([]);
    expect(wire.asked).toEqual([]);
    expect(session.pendingPrompt?.command).toBe("draw.line");
    session.cancel();
  });
});

/* ── the two React surfaces ──────────────────────────────────────────── */

let root: Root | null = null;
let host: HTMLDivElement | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const mount = (node: React.ReactNode) => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
};

describe("⚠ the command line", () => {
  function commandLine(session: CommandSession) {
    const submitted: string[] = [];
    const inputRef = createRef<HTMLInputElement>();
    const render = () =>
      root!.render(
        <CommandLine
          session={session}
          log={logLines() as LogLine[]}
          prompt={session.prompt}
          busy={session.isBusy}
          onSubmit={(s) => {
            submitted.push(s);
            submitLine(session, s);
          }}
          onCancel={() => {}}
          inputRef={inputRef}
        />,
      );
    mount(null);
    act(render);
    const input = () => host!.querySelector("input")!;
    const typeValue = (value: string) => {
      const el = input();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const key = (k: string) =>
      input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    return { submitted, typeValue, key, input, render };
  }

  /**
   * ⚠⚠ **NO GUARD IN `CommandLine` IS NEEDED, AND THIS PINS WHY.** Enter swaps
   * idle text for the top suggestion (`enterChoice`) and autocomplete draws one
   * under it — but the fuzzy search matches nothing for text that starts with a
   * backtick, so both pass a question through untouched. A guard for it was
   * written first and its teeth check SURVIVED: nothing could reach it. If the
   * search ever starts matching (say it learns to skip punctuation), the
   * premise below fails first and says where the guard belongs.
   */
  it("⚠⚠ Enter submits the backtick line AS TYPED — the search finds no command to swap in", async () => {
    stubProvider(true);
    const { session } = harness();
    for (const q of ["`hatch", "`line", "`l", "`how do I hatch"]) {
      expect(registry.search(q), `the premise: "${q}" matches no command`).toEqual([]);
    }
    // ⚠ And the control: without the backtick the same word DOES match, so the
    // premise is about the prefix and not about an empty registry.
    expect(registry.search("hatch").length).toBeGreaterThan(0);
    const cl = commandLine(session);
    act(() => cl.typeValue("`hatch"));
    await settle();
    act(() => cl.key("Enter"));
    await settle();
    expect(cl.submitted).toEqual(["`hatch"]);
    await untilIdle(session);
  });

  it("⚠⚠ Up recalls the backtick line", async () => {
    stubProvider(false);
    const { session } = harness();
    const cl = commandLine(session);
    act(() => cl.typeValue("`how do I hatch"));
    await settle();
    act(() => cl.key("Enter"));
    await untilIdle(session);
    // ⚠ The log prop is read at render; give it the log as it now stands.
    act(cl.render);
    act(() => cl.key("ArrowUp"));
    await settle();
    expect(cl.input().value).toBe("`how do I hatch");
  });
});

describe("⚠ the panel", () => {
  it("⚠⚠ a bare backtick puts the caret in the panel's input", async () => {
    stubProvider(true);
    const { session } = harness();
    mount(<AssistantPanel session={session} promptSeq={0} />);
    // ⚠ The probe has to answer before the field is enabled.
    for (let i = 0; i < 20; i++) await settle();
    const field = host!.querySelector<HTMLInputElement>("input.field")!;
    expect(field.disabled, "the panel never saw a ready provider").toBe(false);
    expect(document.activeElement).not.toBe(field);
    act(() => submitLine(session, "`"));
    await settle();
    expect(document.activeElement).toBe(field);
  });

  it("⚠ an unsent question appears in the panel and in its input", async () => {
    stubProvider(false);
    const { session } = harness();
    mount(<AssistantPanel session={session} promptSeq={0} />);
    for (let i = 0; i < 20; i++) await settle();
    act(() => submitLine(session, "`how do I hatch"));
    await act(async () => untilIdle(session));
    const field = host!.querySelector<HTMLInputElement>("input.field")!;
    expect(field.value).toBe("how do I hatch");
    expect(host!.textContent).toContain(t("assistant.thread.notSent", { question: "how do I hatch" }));
  });

  it("⚠⚠ the panel's own field asks through the same path, and the question is not lost", async () => {
    /**
     * ⛔ The panel used to answer `ASSISTANT`'s prompt on a `setTimeout(…, 0)`.
     * Here the probe answers on a LATER macrotask, as a real network round trip
     * does — the timer would have fired first and the question would never
     * have reached the model.
     */
    const wire = stubProvider(true);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: unknown) =>
      new Promise((r) => setTimeout(() => r(real(url, init as never)), 5)),
    );
    const { session } = harness();
    mount(<AssistantPanel session={session} promptSeq={0} />);
    for (let i = 0; i < 20 && !host!.querySelector<HTMLInputElement>("input.field:not(:disabled)"); i++) {
      await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    }
    const field = host!.querySelector<HTMLInputElement>("input.field")!;
    expect(field.disabled).toBe(false);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "how do I hatch");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    for (let i = 0; i < 50 && (session.isBusy || !wire.asked.length); i++) {
      await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    }
    expect(wire.asked).toEqual(["how do I hatch"]);
    // ⚠ The same transcript as typing it with a backtick.
    expect(inputs()).toEqual(["`how do I hatch"]);
    expect(host!.textContent).toContain(t("assistant.thread.asked", { question: "how do I hatch" }));
  });
});
