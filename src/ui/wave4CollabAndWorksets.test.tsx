// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { runsWithoutADrawing } from "../commands/withoutADrawing";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { resetDocuments, serveDocuments } from "../state/documents";
import { StartScreen } from "./StartScreen";
import { CollabPanel } from "./panels/CollabPanel";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { toDocument, fromDocument } from "../bim/io/ambd";
import {
  canEditElementInWorksets,
  elementMatchesWorkset,
  worksetElementIds,
  type BimWorkset,
} from "../bim/element/workset";
import { setBimState } from "../bim/state/bimDocumentStore";
import { BimWorksetsPanel } from "../bim/ui/BimWorksetsPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetDocuments();
});

describe("Wave 4 Collaboration & BIM Worksets", () => {
  it("allows server auth and collab panel without a drawing open", () => {
    expect(runsWithoutADrawing("version.auth")).toBe(true);
    expect(runsWithoutADrawing("panel.collab")).toBe(true);
  });

  it("opens standalone Collaboration modal from StartScreen without a drawing", async () => {
    const unserve = serveDocuments(() => {
      const drawing = new Drawing("w4-shell", "Shell");
      const session = new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      return { drawing, session };
    });

    const el = mount(<StartScreen />);
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="start-collab-btn"]')!;
    expect(btn).not.toBeNull();
    await act(async () => {
      btn.click();
      await Promise.resolve();
    });
    const modal = el.querySelector('[data-testid="start-collab-modal"]');
    expect(modal).not.toBeNull();
    for (let i = 0; i < 100 && !modal!.querySelector('[data-testid="collab-create-space-form"]'); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }
    expect(modal!.querySelector('[data-testid="collab-create-space-form"]')).not.toBeNull();
    expect(modal!.querySelector('[data-testid="collab-otp-form"]')).not.toBeNull();
    unserve();
  });

  it("renders CollabPanel in standalone mode without drawing-local sections", () => {
    const drawing = new Drawing("w4-cp", "Shell");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const el = mount(<CollabPanel drawing={drawing} session={session} standalone />);
    expect(el.querySelector('[data-testid="collab-create-space-form"]')).not.toBeNull();
    expect(el.textContent).not.toContain("Live sharing");
  });

  it("enforces BIM workset spatial zone matching, checkout locks, snapshot undo, and .ambd round-trip", () => {
    const model = new ElementModel(new IdMinter("test"));
    model.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    model.addType({ id: "t1", category: "wall", name: "Ext200", parameters: [], values: { thickness: 200 } });
    model.addElement({
      id: "W1",
      category: "wall",
      typeId: "t1",
      host: { kind: "level", id: "L1" },
      level: "L1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: "W2",
      category: "wall",
      typeId: "t1",
      host: { kind: "level", id: "L1" },
      level: "L1",
      location: { kind: "line", start: { x: 50, y: 50 }, end: { x: 60, y: 50 } },
      parameters: {},
    });

    const ws: BimWorkset = {
      id: "ws-east",
      name: "East Wing",
      discipline: "architecture",
      owner: "alex",
      color: "#4c8bf5",
      levelIds: ["L1"],
      zone: { minX: -5, minY: -5, maxX: 20, maxY: 20 },
      elementIds: [],
      lockedBy: "alex",
    };

    const snapBefore = model.snapshot();
    model.addWorkset(ws);
    expect(model.worksets()).toHaveLength(1);
    const [w1, w2] = model.elements();
    expect(elementMatchesWorkset(w1!, ws)).toBe(true);
    expect(elementMatchesWorkset(w2!, ws)).toBe(false);
    expect(worksetElementIds(ws, model.elements())).toEqual(["W1"]);
    expect(canEditElementInWorksets(w1!, model.worksets(), "alex").allowed).toBe(true);
    expect(canEditElementInWorksets(w1!, model.worksets(), "bob").allowed).toBe(false);

    // .ambd round-trip
    const dto = toDocument(model, "Test");
    const { model: reopened } = fromDocument(dto);
    expect(reopened.worksets()).toHaveLength(1);
    expect(reopened.worksets()[0]!.name).toBe("East Wing");
    expect(reopened.worksets()[0]!.lockedBy).toBe("alex");

    // snapshot/restore undo parity
    model.restore(snapBefore);
    expect(model.worksets()).toHaveLength(0);
  });

  it("creates and locks/releases a workset in BimWorksetsPanel", () => {
    const drawing = new Drawing("w4-bim", "BIM");
    const model = new ElementModel(new IdMinter("test"));
    model.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    setBimState(drawing, model);

    const el = mount(<BimWorksetsPanel drawing={drawing} />);
    const createBtn = el.querySelector<HTMLButtonElement>('[data-testid="bim-workset-create"]')!;
    act(() => createBtn.click());
    expect(model.worksets()).toHaveLength(1);
    expect(el.querySelectorAll('[data-testid="bim-workset-card"]').length).toBe(1);

    const lockBtn = el.querySelector<HTMLButtonElement>('[data-testid="bim-workset-lock-btn"]')!;
    act(() => lockBtn.click());
    expect(model.worksets()[0]!.lockedBy).toBeTruthy();
    act(() => lockBtn.click());
    expect(model.worksets()[0]!.lockedBy).toBeUndefined();
  });
});
