import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import {
  activeDocumentOnly,
  isActiveDocumentPane,
  paneViewAnswer,
  paneViewGate,
} from "./paneViewGate";

/**
 * `paneViewGate.ts`'s rule, and the guard that `DrawingView` actually uses it.
 *
 * ⚠⚠ The rule alone is the ingredient. Its wiring is tested by mounting two real
 * panes (`ui/hiddenTabViews.test.tsx`), and the guard at the foot of this file
 * holds the one thing a mount test cannot: that a `view:` event ADDED later goes
 * through the gate too, rather than being the one listener a hidden tab hears.
 */

describe("paneViewAnswer — which pane a view command is for", () => {
  it("a pane of a drawing that is not active ignores it, whatever its size", () => {
    expect(paneViewAnswer("b", "a", 800, 600)).toBe("ignore");
    expect(paneViewAnswer("b", "a", 0, 0)).toBe("ignore");
    expect(paneViewAnswer("b", null, 800, 600)).toBe("ignore");
  });

  it("the active drawing's pane acts when it has pixels, and holds when it has none", () => {
    expect(paneViewAnswer("a", "a", 800, 600)).toBe("act");
    expect(paneViewAnswer("a", "a", 0, 0)).toBe("hold");
    expect(paneViewAnswer("a", "a", 800, 1)).toBe("hold");
    expect(paneViewAnswer("a", "a", 1, 600)).toBe("hold");
    expect(paneViewAnswer("a", "a", 2, 2)).toBe("act");
  });
});

describe("activeDocumentOnly — the 3D pane's gate, on the same rule", () => {
  it("runs for a pane of the active drawing, whatever its size, and never otherwise", () => {
    let active: string | null = "a";
    const seen: string[] = [];
    const a = activeDocumentOnly("a", () => active)((x: string) => seen.push(`a${x}`));
    const b = activeDocumentOnly("b", () => active)((x: string) => seen.push(`b${x}`));
    a("1");
    b("1");
    active = "b";
    a("2");
    b("2");
    active = null;
    a("3");
    b("3");
    // ⚠ Nothing held: "b1" never arrives when b becomes active.
    expect(seen).toEqual(["a1", "b2"]);
  });

  it("is the 2D gate's rule — one definition of the active document's pane", () => {
    for (const [pane, active] of [
      ["a", "a"],
      ["a", "b"],
      ["a", null],
    ] as const) {
      const ran: boolean[] = [];
      activeDocumentOnly(pane, () => active)(() => ran.push(true))(undefined);
      expect(ran.length === 1, `${pane}/${active}`).toBe(isActiveDocumentPane(pane, active));
      expect(paneViewAnswer(pane, active, 800, 600) === "act").toBe(isActiveDocumentPane(pane, active));
    }
  });
});

describe("paneViewGate — the wrapper every view listener goes through", () => {
  const rig = (id: string) => {
    const state = { active: "a" as string | null, w: 800, h: 600 };
    const gate = paneViewGate(id, () => ({ w: state.w, h: state.h }), () => state.active);
    const seen: number[] = [];
    const listener = gate.gated((n: number) => seen.push(n));
    return { state, gate, seen, listener };
  };

  it("runs for the active pane, and never for another drawing's", () => {
    const a = rig("a");
    const b = rig("b");
    a.listener(1);
    b.listener(1);
    expect(a.seen).toEqual([1]);
    expect(b.seen).toEqual([]);
    // ⚠ And nothing was HELD for b: a held view lands on the wrong drawing.
    b.state.active = "b";
    b.gate.flush();
    expect(b.seen).toEqual([]);
  });

  it("holds the active pane's views while it has no size, then runs them in order", () => {
    const a = rig("a");
    a.state.w = 0;
    a.listener(1);
    a.listener(2);
    a.gate.flush();
    expect(a.seen, "flushed with no size").toEqual([]);
    a.state.w = 800;
    a.gate.flush();
    expect(a.seen).toEqual([1, 2]);
    a.gate.flush();
    expect(a.seen, "ran twice").toEqual([1, 2]);
  });

  it("drop forgets what was held — new contents were not what it was asked of", () => {
    const a = rig("a");
    a.state.h = 0;
    a.listener(1);
    a.gate.drop();
    a.state.h = 600;
    a.gate.flush();
    expect(a.seen).toEqual([]);
  });

  it("publishes the camera only from the active pane with a size", () => {
    const a = rig("a");
    expect(a.gate.publishes()).toBe(true);
    a.state.w = 0;
    expect(a.gate.publishes()).toBe(false);
    a.state.w = 800;
    a.state.active = "b";
    expect(a.gate.publishes()).toBe(false);
  });
});

// ── the source guard ───────────────────────────────────────────────────────

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8") as string;

/**
 * Comments removed, strings KEPT — the event names are strings. A docblock that
 * says *"`bus.on("view:x", gated(`"* must not satisfy the guard, and this file
 * has many that quote listener code.
 */
function stripComments(src: string): string {
  const out: string[] = [];
  let state: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    const n = src[i + 1] ?? "";
    if (state === null) {
      if (c === "/" && n === "/") { state = "//"; i++; continue; }
      if (c === "/" && n === "*") { state = "/*"; i++; continue; }
      if (c === '"' || c === "'" || c === "`") { state = c; out.push(c); continue; }
      out.push(c);
      continue;
    }
    if (state === "//") { if (c === "\n") { state = null; out.push("\n"); } continue; }
    if (state === "/*") { if (c === "*" && n === "/") { state = null; i++; } else if (c === "\n") out.push("\n"); continue; }
    out.push(c);
    if (c === "\\") { out.push(src[i + 1] ?? ""); i++; continue; }
    if (c === state) state = null;
  }
  return out.join("");
}

/**
 * Every `view:` string literal in the source, with whether it sits in the ONE
 * permitted position: the first argument of `bus.on(`, whose second is
 * `gated(`. Whitespace and newlines between the tokens are allowed, so a
 * reformatted call still passes; anything else in that position does not.
 *
 * ⚠⚠ **Judged by the LITERAL's position, not by finding `bus.on` calls.** A
 * guard that searched for `bus.on("view:` would be blind to an alias
 * (`const on = bus.on`) or a name held in a constant — both put the literal
 * somewhere else, and that is what fails here.
 */
function viewListeners(src: string): { event: string; gated: boolean }[] {
  const out: { event: string; gated: boolean }[] = [];
  for (const m of src.matchAll(/(["'`])(view:[A-Za-z0-9]+)\1/g)) {
    const before = src.slice(0, m.index).trimEnd();
    const after = src.slice(m.index! + m[0].length);
    out.push({
      event: m[2]!,
      gated: /\bbus\s*\.\s*on\s*\($/.test(before) && /^\s*,\s*gated\s*\(/.test(after),
    });
  }
  return out;
}

/** The `view:` events the bus declares — the set the 2D pane must gate. */
const busViewEvents = (): string[] =>
  [...stripComments(read("../../ipc/bus.ts")).matchAll(/^\s*"(view:[A-Za-z0-9]+)"\s*:/gm)].map(
    (m) => m[1]!,
  );

describe("DrawingView: every view listener goes through the gate", () => {
  const src = stripComments(read("../../ui/DrawingView.tsx"));
  const found = viewListeners(src);

  it("the scanner sees the listeners it is guarding (a blind scan passes everything)", () => {
    const events = busViewEvents();
    // ⚠ Ten on 2026-10-03; a floor rather than the number, so ADDING one is
    // not a failure here — the next test is what judges it.
    expect(events.length).toBeGreaterThanOrEqual(10);
    expect(new Set(found.map((f) => f.event))).toEqual(new Set(events));
  });

  it("each is `bus.on(\"view:…\", gated(…))` and nothing else", () => {
    const ungated = found.filter((f) => !f.gated).map((f) => f.event);
    expect(
      ungated,
      "a view listener that bypasses `gated` is applied by EVERY open tab's pane — " +
        "see paneViewGate.ts",
    ).toEqual([]);
  });

  it("`gated` is the pane's gate, not some other function by that name", () => {
    expect(src).toMatch(/const\s+gate\s*=\s*paneViewGate\s*\(\s*drawing\.id\s*,/);
    expect(src).toMatch(/const\s+gated\s*=\s*gate\.gated\s*;/);
  });

  it("the scanner fails an ungated, an aliased and a constant-named listener", () => {
    const probe = [
      'bus.on("view:a", gated((x) => {}));',
      'bus.on(\n  "view:b",\n  gated((x) => {}),\n);',
      'bus.on("view:c", (x) => {});',
      'const on = bus.on; on("view:d", gated(() => {}));',
      'const E = "view:e"; bus.on(E, gated(() => {}));',
    ].join("\n");
    expect(viewListeners(probe)).toEqual([
      { event: "view:a", gated: true },
      { event: "view:b", gated: true },
      { event: "view:c", gated: false },
      { event: "view:d", gated: false },
      { event: "view:e", gated: false },
    ]);
  });
});

// ── the guard over EVERY pane component, 2D and 3D ─────────────────────────

/**
 * The view events that carry NO drawing: `view:*`, `view3d:*` and `pane:*`
 * declared on the bus without a REQUIRED `paneId` or `documentId`. Each means
 * "the drawing the drafter is looking at", so a pane listening to one must be
 * gated on the active document. `view3d:style` (a required `paneId`) and
 * `pane:mode` (a required `documentId`) are ADDRESSED — their listeners filter
 * by the id, and a gate would only drop a style set on a pane by name.
 *
 * ⚠ Parsed from the declared TYPE, not from a list here (`matchByDeclaredType`):
 * an event whose `paneId` becomes optional joins the set without anyone
 * remembering to add it, and one that gains a required id leaves it.
 */
function documentlessViewEvents(): string[] {
  const src = stripComments(read("../../ipc/bus.ts"));
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*"((?:view|view3d|pane):[A-Za-z0-9]+)"\s*:/gm)) {
    // The payload runs to the `;` at depth zero — a payload may span lines.
    let depth = 0;
    let payload = "";
    for (let i = m.index! + m[0].length; i < src.length; i++) {
      const c = src[i]!;
      if ("{([<".includes(c)) depth++;
      else if ("})]>".includes(c)) depth--;
      else if (c === ";" && depth === 0) break;
      payload += c;
    }
    if (!/\b(?:paneId|documentId)\s*:/.test(payload)) out.push(m[1]!);
  }
  return out;
}

type Site = { event: string; at: "gated" | "ungated" | "emit" | "other" };

/**
 * Every literal naming one of `events` in `src`, and the position it is in:
 * `gated` — the first argument of `bus.on(` whose second is `gated(`;
 * `ungated` — the first argument of `bus.on(` with anything else after it;
 * `emit` — the first argument of `bus.emit(`, which is a pane ASKING, not
 * hearing; `other` — anywhere else (an alias, a constant), which fails.
 */
function eventSites(src: string, events: ReadonlySet<string>): Site[] {
  const out: Site[] = [];
  for (const m of src.matchAll(/(["'`])((?:view|view3d|pane):[A-Za-z0-9]+)\1/g)) {
    if (!events.has(m[2]!)) continue;
    const before = src.slice(0, m.index).trimEnd();
    const after = src.slice(m.index! + m[0].length);
    const at: Site["at"] = /\bbus\s*\.\s*on\s*\($/.test(before)
      ? /^\s*,\s*gated\s*\(/.test(after)
        ? "gated"
        : "ungated"
      : /\bbus\s*\.\s*emit\s*\($/.test(before)
        ? "emit"
        : "other";
    out.push({ event: m[2]!, at });
  }
  return out;
}

/** Every non-test source file under `src/ui`, by its path from there. */
function uiSources(): { path: string; src: string }[] {
  const out: { path: string; src: string }[] = [];
  const walk = (dir: URL, rel: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }) as {
      name: string;
      isDirectory(): boolean;
    }[]) {
      if (e.isDirectory()) walk(new URL(`${e.name}/`, dir), `${rel}${e.name}/`);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        out.push({
          path: `${rel}${e.name}`,
          src: stripComments(readFileSync(new URL(e.name, dir), "utf8") as string),
        });
      }
    }
  };
  walk(new URL("../../ui/", import.meta.url), "");
  return out;
}

/**
 * Listeners that are NOT a pane, and so are rightly ungated — each with why.
 * ⚠ By file AND event: a new listener in the same file is not excused.
 */
const NOT_A_PANE: Record<string, string[]> = {
  // The shell retitles the four-up's dockview tabs, which always show the
  // ACTIVE drawing (`useActiveDocument`), and writes their params to the layout.
  "App.tsx": ["view3d:preset"],
};

describe("every pane's document-less view listener goes through the gate (2D and 3D)", () => {
  const events = new Set(documentlessViewEvents());
  const files = uiSources();

  it("the bus parse finds the events it is guarding, and leaves the addressed ones out", () => {
    for (const e of [
      "view:command",
      "view:restore",
      "view3d:preset",
      "view3d:glide",
      "view3d:orbit",
      "pane:open3d",
    ]) {
      expect(events.has(e), e).toBe(true);
    }
    expect(events.has("view3d:style"), "a required paneId is addressed").toBe(false);
    expect(events.has("pane:mode"), "a required documentId is addressed").toBe(false);
  });

  it("the scan sees the listeners it is guarding (a blind scan passes everything)", () => {
    const heard = (file: string) => {
      const f = files.find((x) => x.path === file);
      expect(f, `${file} not found — the walk is blind`).toBeDefined();
      return new Set(
        eventSites(f!.src, events)
          .filter((s) => s.at === "gated")
          .map((s) => s.event),
      );
    };
    // ⚠ A FLOOR as of 2026-10-03, not the whole set: adding a listener is not a
    // failure here — the next test is what judges it.
    for (const e of ["view3d:preset", "view:restore", "view3d:glide", "view3d:orbit"]) {
      expect(heard("View3D.tsx").has(e), `View3D ${e}`).toBe(true);
    }
    expect(heard("Corner3D.tsx").has("pane:open3d")).toBe(true);
    expect(heard("DrawingView.tsx").has("view:command")).toBe(true);
  });

  it("each listener is `bus.on(\"…\", gated(…))`, and nothing names one any other way", () => {
    const bad: string[] = [];
    for (const { path, src } of files) {
      for (const s of eventSites(src, events)) {
        if (s.at === "gated" || s.at === "emit") continue;
        if (s.at === "ungated" && NOT_A_PANE[path]?.includes(s.event)) continue;
        bad.push(`${path}: ${s.event} (${s.at})`);
      }
    }
    expect(
      bad,
      "a pane listener that bypasses `gated` is applied by EVERY open drawing's pane, " +
        "hidden tabs included — see paneViewGate.ts",
    ).toEqual([]);
  });

  it("`gated` is bound to the active-document gate wherever it is used", () => {
    const binders = [
      /const\s+gated\s*=\s*activeDocumentOnly\s*\(\s*drawing\.id\s*,\s*activeDocumentId\s*\)/,
      /const\s+gated\s*=\s*gate\.gated\s*;/,
    ];
    for (const { path, src } of files) {
      if (!eventSites(src, events).some((s) => s.at === "gated")) continue;
      expect(
        binders.some((b) => b.test(src)),
        `${path} calls \`gated\` without binding it to the gate`,
      ).toBe(true);
    }
  });

  it("the scan fails an ungated, an aliased and a constant-named listener, and passes an emit", () => {
    const probe = [
      'bus.on("view3d:preset", gated(apply));',
      'bus.on(\n  "view:restore",\n  gated((v) => {}),\n);',
      'bus.on("view3d:glide", (g) => {});',
      'const on = bus.on; on("view3d:orbit", gated(() => {}));',
      'const E = "pane:open3d"; bus.on(E, gated(() => {}));',
      'bus.emit("view3d:preset", { view: v, paneId });',
      'bus.on("view3d:style", (e) => {});',
    ].join("\n");
    expect(eventSites(probe, events)).toEqual([
      { event: "view3d:preset", at: "gated" },
      { event: "view:restore", at: "gated" },
      { event: "view3d:glide", at: "ungated" },
      { event: "view3d:orbit", at: "other" },
      { event: "pane:open3d", at: "other" },
      { event: "view3d:preset", at: "emit" },
    ]);
  });
});
