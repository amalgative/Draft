// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TitleblockEditorModal } from "./TitleblockEditorModal";

function pickSelectOption(ariaLabel: string, optionText: string) {
  const trigger = document.body.querySelector<HTMLButtonElement>(`button[aria-label="${ariaLabel}"]`);
  expect(trigger).not.toBeNull();
  act(() => {
    trigger!.click();
  });
  const opts = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
  const match = opts.find((o) => o.textContent?.includes(optionText));
  expect(match).toBeDefined();
  act(() => {
    match!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

describe("TitleblockEditorModal (.amtb presets & CAD block mode)", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("applies built-in .amtb preset, toggles revision schedule, and supports CAD block selection", () => {
    const onApply = vi.fn();
    const onApplyBlock = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() =>
      root.render(
        <TitleblockEditorModal
          open
          initial={{
            layout: "right",
            paperWidth: 841,
            paperHeight: 594,
            projectName: "Demo",
            projectNumber: "P1",
            sheetNumber: "A101",
            sheetTitle: "Plan",
            clientName: "Client",
            scale: "1:100",
            drawnBy: "LR",
            issueDate: "2026-12-18",
            showRevisionSchedule: true,
          }}
          blockDefinitions={[{ id: "blk-tb", name: "OfficeTB" }]}
          onCancel={() => {}}
          onApply={onApply}
          onApplyBlock={onApplyBlock}
        />,
      ),
    );

    expect(document.body.textContent).toContain("REV");
    pickSelectOption("Preset", "ISO-A3 Minimal");
    expect(document.body.textContent).not.toContain("DESCRIPTION");

    pickSelectOption("Source", "CAD block");
    const applyBtn = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Apply to Sheet")!;
    act(() => applyBtn.click());
    expect(onApplyBlock).toHaveBeenCalledWith("blk-tb");
  });
});
