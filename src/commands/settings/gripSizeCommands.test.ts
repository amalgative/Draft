import { afterEach, describe, expect, it } from "vitest";
import { registry } from "../registry";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext, ValueRequest, ValueResult } from "../types";
import { gripSizeCommand, snapSizeCommand } from "./gripSizeCommands";

function makeCtx(value: number): {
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
    echo: (text: string) => {
      echoes.push(text);
    },
  } as unknown as CommandContext;
  return { ctx, echoes, requests };
}

afterEach(() => {
  useSettingsStore.getState().setDrafting({ gripSizePx: 8, snapMarkerSizePx: 9 });
});

describe("GRIPSIZE and SNAPSIZE settings commands", () => {
  it("registers both commands and resolves aliases", () => {
    expect(registry.resolve("gripsize")?.id).toBe(gripSizeCommand.id);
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
});
