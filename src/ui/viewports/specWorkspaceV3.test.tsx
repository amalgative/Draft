// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { SpecWorkspaceViewport } from "./SpecWorkspaceViewport";

function mount(drawing: Drawing) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const session = {} as unknown as CommandSession;
  act(() => {
    root.render(<SpecWorkspaceViewport drawing={drawing} session={session} />);
  });
  return {
    host,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function click(el: Element | null) {
  expect(el).not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("SpecWorkspaceViewport v3 workflow", () => {
  it("shows guided empty state, adds custom section, steps prev/next, filters materials, and opens Export menu", () => {
    const drawing = new Drawing("spec-v3-a", "Spec V3 A");
    drawing.setMaterial(makePresetMaterial("Concrete", "mat-c"));
    drawing.setMaterial(makePresetMaterial("BrushedSteel", "mat-s"));
    const view = mount(drawing);

    // Guided empty state shown initially
    expect(view.host.querySelector('[data-testid="spec-studio-empty-state"]')).not.toBeNull();

    // Add a custom blank section + seed preset
    click(view.host.querySelector('[data-testid="spec-studio-add-custom"]'));
    expect(view.host.querySelectorAll('[data-testid^="spec-studio-item-"]').length).toBe(1);
    click(view.host.querySelector('[data-testid="spec-studio-add-preset"]'));
    expect(view.host.querySelectorAll('[data-testid^="spec-studio-item-"]').length).toBe(2);

    // Armed banner & Prev/Next stepping
    expect(view.host.querySelector('[data-testid="spec-studio-armed-banner"]')).not.toBeNull();
    click(view.host.querySelector('[data-testid="spec-studio-prev"]'));
    click(view.host.querySelector('[data-testid="spec-studio-next"]'));

    // Assign first material, then check Linked (1) tab & Unassigned filter
    click(view.host.querySelector('[data-testid="spec-studio-assign-mat-mat-c"]'));
    const linkedTab = view.host.querySelector('[data-testid="spec-studio-tab-linked"]');
    expect(linkedTab?.textContent).toContain("1");
    click(linkedTab);
    expect(view.host.querySelector('[data-testid="spec-studio-linked-panel"]')?.textContent).toContain("Concrete");

    click(view.host.querySelector('[data-testid="spec-studio-mat-filter-unassigned"]'));
    expect(view.host.querySelector('[data-testid="spec-studio-assign-mat-mat-c"]')).toBeNull();
    expect(view.host.querySelector('[data-testid="spec-studio-assign-mat-mat-s"]')).not.toBeNull();

    click(view.host.querySelector('[data-testid="spec-studio-mat-filter-linked"]'));
    expect(view.host.querySelector('[data-testid="spec-studio-assign-mat-mat-c"]')).not.toBeNull();
    expect(view.host.querySelector('[data-testid="spec-studio-assign-mat-mat-s"]')).toBeNull();

    // Export menu opens cleanly
    click(view.host.querySelector('[data-testid="spec-studio-export-menu"]'));
    expect(view.host.querySelector('[data-testid="spec-studio-export-popover"]')).not.toBeNull();
    expect(view.host.querySelector('[data-testid="spec-studio-export-xlsx"]')).not.toBeNull();

    view.cleanup();
  });

  it("supports drag-and-drop spec assignment onto a drawing material", () => {
    const drawing = new Drawing("spec-v3-b", "Spec V3 B");
    drawing.setMaterial(makePresetMaterial("Concrete", "mat-dnd"));
    const view = mount(drawing);

    click(view.host.querySelector('[data-testid="spec-studio-add-preset"]'));
    const sectionBtn = view.host.querySelector('[data-testid^="spec-studio-item-"]');
    const matCard = view.host.querySelector('[data-testid="spec-studio-card-mat-mat-dnd"]');
    expect(sectionBtn).not.toBeNull();
    expect(matCard).not.toBeNull();

    act(() => {
      sectionBtn!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    });
    act(() => {
      matCard!.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
      matCard!.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    });

    expect(view.host.querySelector('[data-testid="spec-studio-clear-mat-mat-dnd"]')).not.toBeNull();
    view.cleanup();
  });
});
