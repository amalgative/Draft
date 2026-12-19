import { describe, expect, it, vi } from "vitest";
import { panelsForMode } from "../../commands/panels";
import type { WorkspaceModeId } from "../../engine/workspaceModes";
import { syncModePanels } from "./modePanels";

function fakeApi(initialIds: string[]) {
  const panels = new Map<string, { id: string; setActive: ReturnType<typeof vi.fn>; close: () => void }>();
  let activeId: string | null = initialIds[0] ?? null;

  const add = (id: string) => {
    if (panels.has(id)) return;
    panels.set(id, {
      id,
      setActive: vi.fn(() => {
        activeId = id;
      }),
      close: () => {
        panels.delete(id);
      },
    });
  };

  for (const id of initialIds) add(id);

  return {
    api: {
      get panels() {
        return [...panels.values()].map((p) => ({
          id: p.id,
          api: { isActive: activeId === p.id, setActive: p.setActive, close: p.close },
        }));
      },
      getPanel(id: string) {
        const p = panels.get(id);
        if (!p) return undefined;
        return {
          id: p.id,
          api: { isActive: activeId === p.id, setActive: p.setActive, close: p.close },
        };
      },
    } as never,
    add,
    currentIds: () => [...panels.keys()],
    active: () => activeId,
  };
}

describe("panelsForMode & syncModePanels", () => {
  it("filters Activity Bar panels by workspace mode and honors showAll", () => {
    const drafting = panelsForMode("drafting", false).map((p) => p.id);
    expect(drafting).toContain("layers");
    expect(drafting).toContain("properties");
    expect(drafting).not.toContain("bim");
    expect(drafting).not.toContain("cam");
    expect(drafting).not.toContain("render");

    const bim = panelsForMode("bim", false).map((p) => p.id);
    expect(bim).toContain("bim");
    expect(bim).not.toContain("cam");
    expect(bim).not.toContain("nodegraph");

    const cam = panelsForMode("cam", false).map((p) => p.id);
    expect(cam).toContain("cam");
    expect(cam).not.toContain("bim");
    expect(cam).not.toContain("render");

    const render = panelsForMode("render", false).map((p) => p.id);
    expect(render).toContain("render");
    expect(render).toContain("materials");
    expect(render).not.toContain("cam");

    const all = panelsForMode("bim", true).map((p) => p.id);
    expect(all).toContain("bim");
    expect(all).toContain("cam");
    expect(all).toContain("render");
    expect(all).toContain("coordination");
    expect(all).toContain("millwork");
    expect(all).toContain("site");
    expect(all).toContain("mep");
    expect(all).toContain("nodegraph");

    expect(panelsForMode("coordination", false).map((p) => p.id)).toContain("coordination");
    expect(panelsForMode("millwork", false).map((p) => p.id)).toContain("millwork");
    expect(panelsForMode("site", false).map((p) => p.id)).toContain("site");
    expect(panelsForMode("mep", false).map((p) => p.id)).toContain("mep");
  });

  it("switches docked panels across modes while keeping document tabs & per-mode memory", () => {
    const fake = fakeApi(["doc-1", "layers", "properties"]);
    const memory = new Map<WorkspaceModeId, string[]>();

    // Switch drafting -> bim
    syncModePanels(fake.api, "drafting", "bim", memory, (id) => fake.add(id));
    expect(fake.currentIds()).toEqual(["doc-1", "properties", "bim"]);
    expect(fake.active()).toBe("bim");
    expect(memory.get("drafting")).toEqual(["layers", "properties"]);

    // User opens "issues" inside BIM mode via "materials" panel customization
    fake.add("materials");

    // Switch bim -> cam (non-CAM panels closed; CAM defaults opened)
    syncModePanels(fake.api, "bim", "cam", memory, (id) => fake.add(id));
    expect(fake.currentIds()).toEqual(["doc-1", "properties", "cam", "layers"]);
    expect(fake.active()).toBe("cam");
    expect(memory.get("bim")).toEqual(["properties", "bim", "materials"]);

    // Switch cam -> bim restores customized BIM panels
    syncModePanels(fake.api, "cam", "bim", memory, (id) => fake.add(id));
    expect(fake.currentIds()).toEqual(["doc-1", "properties", "bim", "materials"]);
  });
});
