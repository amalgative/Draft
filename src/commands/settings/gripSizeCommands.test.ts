import { afterEach, describe, expect, it } from "vitest";
import { registry } from "../registry";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext, StringRequest, StringResult, ValueRequest, ValueResult } from "../types";
import { gripSizeCommand, gripStyleCommand, gripWidthCommand, snapSizeCommand } from "./gripSizeCommands";

function makeCtx(value: number, kw?: string): {
  ctx: CommandContext;
  echoes: string[];
  requests: ValueRequest[];
} {
  const echoes: string[] = [];
  const requests: ValueRequest[] = [];
  const ctx = {
    getValue: async (req: ValueRequest): Promise<ValueResult> => {
      requests.push(req);
      return { kind: "value", value };
    },
    getString: async (_req: StringRequest): Promise<StringResult> =>
      kw ? { kind: "keyword", keyword: kw } : { kind: "cancelled" },
    echo: (text: string) => {
      echoes.push(text);
    },
  } as unknown as CommandContext;
  return { ctx, echoes, requests };
}

afterEach(() => {
  useSettingsStore.getState().setDrafting({
    gripSizePx: 8,
    gripStyle: "hollow",
    gripLineWidthPx: 1.5,
    snapMarkerSizePx: 9,
  });
});

describe("GRIPSIZE and SNAPSIZE settings commands", () => {
  it("registers both commands and resolves aliases", () => {
    expect(registry.resolve("gripsize")?.id).toBe(gripSizeCommand.id);
    expect(registry.resolve("gripstyle")?.id).toBe(gripStyleCommand.id);
    expect(registry.resolve("gripwidth")?.id).toBe(gripWidthCommand.id);
    expect(registry.resolve("griplinewidth")?.id).toBe(gripWidthCommand.id);
    expect(registry.resolve("snapsize")?.id).toBe(snapSizeCommand.id);
    expect(registry.resolve("autosnapsize")?.id).toBe(snapSizeCommand.id);
  });

  it("updates gripSizePx and validates range 4..24", async () => {
    const { ctx, echoes, requests } = makeCtx(14);
    await gripSizeCommand.run(ctx);
    expect(useSettingsStore.getState().drafting.gripSizePx).toBe(14);
    expect(echoes[0]).toContain("14");
    expect(requests[0].validate?.(2)).toBeTruthy();
    expect(requests[0].validate?.(30)).toBeTruthy();
    expect(requests[0].validate?.(12)).toBeNull();
  });

  it("updates snapMarkerSizePx and validates range 5..28", async () => {
    const { ctx, echoes, requests } = makeCtx(18);
    await snapSizeCommand.run(ctx);
    expect(useSettingsStore.getState().drafting.snapMarkerSizePx).toBe(18);
    expect(echoes[0]).toContain("18");
    expect(requests[0].validate?.(3)).toBeTruthy();
    expect(requests[0].validate?.(35)).toBeTruthy();
    expect(requests[0].validate?.(15)).toBeNull();
  });

  it("toggles gripStyle via GRIPSTYLE", async () => {
    expect(useSettingsStore.getState().drafting.gripStyle).toBe("hollow");
    const filled = makeCtx(0, "Filled");
    await gripStyleCommand.run(filled.ctx);
    expect(useSettingsStore.getState().drafting.gripStyle).toBe("filled");
    const hollow = makeCtx(0, "Hollow");
    await gripStyleCommand.run(hollow.ctx);
    expect(useSettingsStore.getState().drafting.gripStyle).toBe("hollow");
  });

  it("updates gripLineWidthPx and validates range 1..4 via GRIPWIDTH", async () => {
    const { ctx, echoes, requests } = makeCtx(2.5);
    await gripWidthCommand.run(ctx);
    expect(useSettingsStore.getState().drafting.gripLineWidthPx).toBe(2.5);
    expect(echoes[0]).toContain("2.5");
    expect(requests[0].validate?.(0.5)).toBeTruthy();
    expect(requests[0].validate?.(5)).toBeTruthy();
    expect(requests[0].validate?.(2)).toBeNull();
  });
});
