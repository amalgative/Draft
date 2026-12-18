import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import {
  activeWorkspaceMode,
  addDocument,
  modeOf,
  newDocument,
  resetDocuments,
  serveDocuments,
  setActiveDocument,
  setActiveWorkspaceMode,
  setPendingNewMode,
  subscribeWorkspaceMode,
} from "./documents";

const makeDoc = (id: string, name: string) => {
  const drawing = new Drawing(id, name);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
};

afterEach(() => {
  resetDocuments();
  registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
});

describe("per-document workflow modes", () => {
  it("tracks independent modes per open document and syncs registry activeContext", () => {
    const d1 = makeDoc("doc-1", "Plan");
    const d2 = makeDoc("doc-2", "Bracket");
    addDocument(d1);
    expect(activeWorkspaceMode()).toBe("drafting");
    expect(registry.activeContextState()).toEqual({ docKind: "amdr", mode: "drafting" });

    expect(setActiveWorkspaceMode("modeling3d")).toBe(true);
    expect(modeOf(d1.drawing)).toBe("modeling3d");
    expect(registry.activeContextState()).toEqual({ docKind: "amdr", mode: "modeling3d" });

    addDocument(d2);
    expect(activeWorkspaceMode()).toBe("drafting");
    expect(setActiveWorkspaceMode("cam")).toBe(true);
    expect(registry.activeContextState()).toEqual({ docKind: "amdr", mode: "cam" });

    setActiveDocument("doc-1");
    expect(activeWorkspaceMode()).toBe("modeling3d");
    expect(registry.activeContextState()).toEqual({ docKind: "amdr", mode: "modeling3d" });
  });

  it("consumes pendingNewMode on newDocument() and notifies subscribers", () => {
    let seq = 0;
    const unserve = serveDocuments(() => makeDoc(`n-${++seq}`, `Doc${seq}`));
    let events = 0;
    const unsub = subscribeWorkspaceMode(() => {
      events++;
    });

    setPendingNewMode("render");
    const created = newDocument()!;
    expect(modeOf(created.drawing)).toBe("render");
    expect(activeWorkspaceMode()).toBe("render");
    expect(events).toBeGreaterThan(0);

    // Subsequent newDocument resets back to drafting when no pending mode is set.
    const second = newDocument()!;
    expect(modeOf(second.drawing)).toBe("drafting");

    // Unavailable BIM mode is refused cleanly.
    expect(setActiveWorkspaceMode("bim")).toBe(false);

    unsub();
    unserve();
  });
});
