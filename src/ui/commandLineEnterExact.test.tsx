// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandLine } from "./CommandLine";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { registry } from "../commands/registry";
import { effectiveAliases } from "../commands/aliases";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import type { LogLine } from "../state/commandLog";

/**
 * ⛔⛔ **Typing `UNDO` and pressing Return ran UNDERLAY** (DRIVE nd1, AppImage of
 * main 40570735, WebKitGTK): keys 30 ms apart and Return at once, about two
 * tries in ten.
 *
 * The cause: Enter submitted `suggestions[highlight]`, and the suggestions were
 * STATE written by a `useEffect` on `text`. A state update made inside a passive
 * effect is not a discrete update — it renders on a later scheduler task — so a
 * Return arriving between the `O` and that render read the list computed for
 * `UND`, where UNDERLAY ranks first ("Underlay" sorts before "Undo"; both are
 * prefix matches there).
 *
 * The rule these hold: **text that exactly names a command or alias runs THAT,**
 * and what Enter chooses from is derived from the text being submitted, never
 * from a list computed for an earlier one.
 *
 * ⚠ The race is reproduced the way it fails: the last key and Enter are
 * dispatched in ONE synchronous tick, outside `act`, so nothing React schedules
 * runs between them.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
  resetLanguageSource();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function harness() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const log: LogLine[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  const submitted: string[] = [];
  const inputRef = createRef<HTMLInputElement>();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CommandLine
        session={session}
        log={log}
        prompt={session.prompt}
        busy={false}
        onSubmit={(s) => submitted.push(s)}
        onCancel={() => {}}
        inputRef={inputRef}
      />,
    ),
  );
  const input = () => host!.querySelector("input")!;
  /** What a keystroke does to a React-controlled input: the native setter, then `input`. */
  const typeValue = (value: string) => {
    const el = input();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (k: string) =>
    input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  return { submitted, typeValue, key };
}

describe("Enter at the command line runs what was typed", () => {
  it("⛔ UNDO with Enter in the same tick as the O runs UNDO, not UNDERLAY", async () => {
    const { submitted, typeValue, key } = harness();
    // U, N, D — each settled, so the list for "UND" is what is on screen.
    for (const v of ["U", "UN", "UND"]) {
      act(() => typeValue(v));
      await settle();
    }
    expect(registry.search("UND")[0]?.id, "the premise: UNDERLAY ranks first for UND").toBe(
      "underlay.attach",
    );
    // O and Return together, nothing flushed between them.
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    typeValue("UNDO");
    key("Enter");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await settle();
    expect(submitted).toHaveLength(1);
    expect(registry.resolve(submitted[0]!)?.id).toBe("edit.undo");
  });

  it("⚠ a PREFIX with Enter in the same tick runs the top suggestion for THAT prefix", async () => {
    // `plo` is no command's name; §10.3 runs the first suggestion — PLOT — and
    // it must be the first suggestion for "plo", not for "pl" (PLINE).
    const { submitted, typeValue, key } = harness();
    for (const v of ["p", "pl"]) {
      act(() => typeValue(v));
      await settle();
    }
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    typeValue("plo");
    key("Enter");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await settle();
    expect(submitted).toHaveLength(1);
    expect(registry.resolve(submitted[0]!)?.id).toBe(registry.search("plo")[0]!.id);
    expect(registry.resolve(submitted[0]!)?.id).toBe("layout.plot");
  });

  it("an arrowed-to suggestion is still the drafter's choice", async () => {
    // `pl` names PLINE exactly; a drafter who arrows DOWN to another row and
    // presses Enter asked for that row.
    const { submitted, typeValue, key } = harness();
    act(() => typeValue("pl"));
    await settle();
    const second = registry.search("pl")[1]!;
    act(() => void key("ArrowDown"));
    await settle();
    act(() => void key("Enter"));
    await settle();
    expect(registry.resolve(submitted[0]!)?.id).toBe(second.id);
  });
});

/**
 * ⚠⚠ **The census: every name typed exactly is itself.** Every alias of every
 * registered command, typed and submitted, runs the command that alias resolves
 * to — and the autocomplete's first row for it is that same command, so what
 * the list highlights and what Enter runs cannot disagree.
 */
describe("census: every alias typed exactly resolves to its own command", () => {
  const overrides = registry.aliasOverrides();
  const pairs = registry
    .all()
    .flatMap((def) => effectiveAliases(def, overrides).map((a) => [a, def.id, def] as const));

  const withContext = <T,>(def: (typeof pairs)[number][2], fn: () => T): T => {
    registry.setActiveContext({
      docKind: def.docKinds?.[0] ?? "amdr",
      mode: def.workspaceModes?.[0] ?? (def.docKinds?.includes("ambd") ? "bim" : "drafting"),
    });
    return fn();
  };

  it("the census is not empty", () => {
    expect(pairs.length).toBeGreaterThan(300);
  });

  it("resolve(alias) is the command that declares it", () => {
    const wrong = pairs.filter(([a, id, def]) => withContext(def, () => registry.resolve(a)?.id !== id));
    expect(
      wrong.map(([a, id, def]) => `${a} -> ${withContext(def, () => registry.resolve(a)?.id)} (declared by ${id})`),
    ).toEqual([]);
  });

  it("the first suggestion for an exact alias is the command it resolves to", () => {
    const wrong = pairs.filter(([a, , def]) =>
      withContext(def, () => registry.search(a)[0]?.id !== registry.resolve(a)?.id),
    );
    expect(
      wrong.map(([a, , def]) =>
        withContext(def, () => `${a}: first ${registry.search(a)[0]?.id}, resolves ${registry.resolve(a)?.id}`),
      ),
    ).toEqual([]);
  });

  it("each alias typed and submitted through the command line runs its own command", async () => {
    const { submitted, typeValue, key } = harness();
    const wrong: string[] = [];
    for (const [a, id, def] of pairs) {
      withContext(def, () => {});
      submitted.length = 0;
      // The alias less its last letter is on screen first, as it is for a
      // drafter typing it; the last letter and Enter then arrive together.
      if (a.length > 1) {
        act(() => typeValue(a.slice(0, -1).toUpperCase()));
        await settle();
      }
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
      typeValue(a.toUpperCase());
      key("Enter");
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      await settle();
      const ran = registry.resolve(submitted[0] ?? "")?.id;
      if (ran !== id) wrong.push(`${a} ran ${ran}`);
    }
    expect(wrong).toEqual([]);
  });
});
