import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { BY_LAYER } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import { serialize } from "../../io/amdr";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { recoverBytes } from "./recoverCommand";
import type { Ctx } from "./mergeImport";

function headlessTarget(): { target: Ctx; echoes: string[] } {
  const drawing = new Drawing("rec-1", "rec-1");
  const history = new History();
  const echoes: string[] = [];
  let seq = 0;
  return {
    target: {
      drawing,
      history,
      echo: (msg) => echoes.push(msg),
      nextId: () => `rec-${++seq}`,
    },
    echoes,
  };
}

describe("recoverBytes", () => {
  it("recovers a damaged AMDR JSON payload, drops bad records leniently, and repairs audit errors", async () => {
    const src = new Drawing("src", "Damaged");
    src.add({
      id: "good1",
      layerId: "missing-layer",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 10, y: 0 },
    });
    const raw = JSON.parse(JSON.stringify(serialize(src, DEFAULT_UNITS))) as Record<string, unknown>;
    (raw.entities as unknown[]).push({
      id: "corrupt-entity",
      type: "line",
      layerId: "0",
      data: "{corrupt-json",
    });
    const bytes = new TextEncoder().encode(JSON.stringify(raw));

    const { target, echoes } = headlessTarget();
    target.drawing.filePath = "/tmp/should-clear.amdr";
    const outcome = await recoverBytes(bytes, "/tmp/damaged.amdr", target, {
      updateUnits: false,
    });

    expect(outcome.ok, echoes.join("\n")).toBe(true);
    expect(outcome.skipped).toBe(1);
    expect(outcome.audit.errorsFound).toBeGreaterThanOrEqual(1);
    expect(outcome.audit.errorsFixed).toBeGreaterThanOrEqual(1);
    expect(target.drawing.get("good1")?.layerId).toBe("0");
    // Recovery must never keep the original path as SAVE target.
    expect(target.drawing.filePath).toBeNull();
    expect(target.drawing.displayName).toBe("damaged");
  });

  it("recovers DXF bytes and cleans degenerate geometry", async () => {
    const dxf = [
      "0", "SECTION",
      "2", "ENTITIES",
      "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "8", "21", "0",
      "0", "LINE", "8", "0", "10", "5", "20", "5", "11", "5", "21", "5",
      "0", "ENDSEC",
      "0", "EOF",
    ].join("\n");
    const bytes = new TextEncoder().encode(dxf);
    const { target } = headlessTarget();
    const outcome = await recoverBytes(bytes, "/tmp/broken.dxf", target, {
      updateUnits: false,
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.audit.errorsFound).toBe(1);
    expect(outcome.audit.errorsFixed).toBe(1);
    expect(target.drawing.totalCount).toBe(1);
    expect(target.drawing.filePath).toBeNull();
  });
});
