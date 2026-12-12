import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../../engine/scene/entity";
import { MODEL_SPACE, PAPER_SIZES, makeViewportFields } from "../../engine/scene/layout";
import { viewportViewOf } from "../../engine/render/viewportProjection";
import { activatableViewports } from "../availability";
import { mspaceCommand, pspaceCommand } from "./layoutCommands";

/**
 * MSPACE and PSPACE — §9's space activation reached by TYPING it.
 *
 * §9 specifies a double-click; §11.1 is why there is a command too, and the
 * point of these is that the two do the same thing rather than two similar
 * things. The refusals are gated with every other predicated command in
 * `availability.test.ts`; what is here is the choosing.
 */
const P = (x: number, y: number) => ({ x, y });
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

function addViewport(
  drawing: Drawing,
  centre: { x: number; y: number },
  scale: number,
  extra: Partial<ViewportEntity> = {},
): ViewportEntity {
  const v: ViewportEntity = {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(centre, 10, 6, { target: P(0, 0), scale }),
    ...extra,
  };
  drawing.add(v);
  return v;
}

/** A sheet, made current. */
function onASheet() {
  const h = harness();
  const layout = h.drawing.addLayout("Plan", PAPER_SIZES["ARCH-D"].size);
  h.drawing.setActiveSpace(layout.id);
  return { ...h, layout };
}

describe("MSPACE chooses without asking when it can", () => {
  it("activates the only viewport there is", async () => {
    const { drawing, session, echoes } = onASheet();
    const only = addViewport(drawing, P(10, 8), 1 / 48);

    await session.run(mspaceCommand);
    await settle();

    expect(drawing.activeViewport).toBe(only.id);
    // The scale is in the message because it is the one thing about a window a
    // drafter needs before drawing through it.
    expect(echoes.join("\n")).toContain("1:48");
    expect(echoes.join("\n")).toContain("MODEL");
  });

  it("re-runs as a no-op on the one already active, rather than prompting", async () => {
    const { drawing, session } = onASheet();
    const a = addViewport(drawing, P(10, 8), 1 / 48);
    addViewport(drawing, P(30, 8), 1 / 96);
    drawing.activateViewport(a.id);

    await session.run(mspaceCommand);
    await settle();

    // ⚠ Two viewports, so "the only one" cannot be what chose it. Safe to bind
    // to a key is the property: a second press must not park on a prompt.
    expect(drawing.activeViewport).toBe(a.id);
    expect(session.pendingPrompt).toBeNull();
  });

  it("ASKS when there are two and neither is active", async () => {
    const { drawing, session } = onASheet();
    addViewport(drawing, P(10, 8), 1 / 48);
    const second = addViewport(drawing, P(30, 8), 1 / 96);

    const running = session.run(mspaceCommand);
    await settle();
    expect(session.pendingPrompt?.prompt).toBe("Select viewport");

    drawing.setSelection([second.id]);
    session.pointerPickMany([second.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(drawing.activeViewport).toBe(second.id);
  });

  it("refuses a DIRECTED window that was picked at the prompt", async () => {
    const { drawing, session, echoes } = onASheet();
    // ⚠ TWO plan windows, so the command actually reaches its prompt. With one,
    // "the only one there is" answers first and the directed window is never
    // considered — which is a pass that tests nothing.
    addViewport(drawing, P(10, 8), 1 / 48);
    addViewport(drawing, P(50, 8), 1 / 24);
    const directed = addViewport(drawing, P(30, 8), 1 / 96, {
      view: viewportViewOf(0, 0),
    });

    const running = session.run(mspaceCommand);
    await settle();
    session.pointerPickMany([directed.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(drawing.activeViewport).toBeNull();
    expect(echoes.join("\n")).toContain("plan viewport");
  });
});

describe("what MSPACE can be pointed at", () => {
  it("counts the plan windows on THIS sheet and nothing else", () => {
    const { drawing, layout } = onASheet();
    const plan = addViewport(drawing, P(10, 8), 1 / 48);
    addViewport(drawing, P(30, 8), 1 / 96, { view: viewportViewOf(0, 0) });
    addViewport(drawing, P(50, 8), 1 / 96, { on: false });

    expect(activatableViewports(drawing).map((v) => v.id)).toEqual([plan.id]);

    // A second sheet's windows are not this sheet's, and model space has none.
    const other = drawing.addLayout("Detail", PAPER_SIZES["ARCH-B"].size);
    drawing.setActiveSpace(other.id);
    expect(activatableViewports(drawing)).toEqual([]);
    drawing.setActiveSpace(MODEL_SPACE);
    expect(activatableViewports(drawing)).toEqual([]);
    expect(layout.space.get(plan.id)).toBeDefined();
  });
});

describe("PSPACE is the way back", () => {
  it("deactivates, and says which space you are in", async () => {
    const { drawing, session, echoes } = onASheet();
    const v = addViewport(drawing, P(10, 8), 1 / 48);
    drawing.activateViewport(v.id);

    await session.run(pspaceCommand);
    await settle();

    expect(drawing.activeViewport).toBeNull();
    expect(echoes.join("\n")).toContain("PAPER");
    // And the sheet is editable again, which is the whole of what it undoes.
    expect(drawing.activeSpace).toBe(drawing.layouts()[0].id);
  });
});
