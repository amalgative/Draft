import { describe, expect, it } from "vitest";
import { encodeAnimatedGif } from "../../io/gifEncoder";
import {
  createQueueItem,
  enqueueRenderItem,
  enqueueRenderMatrix,
  removeRenderQueueItem,
  reorderRenderQueueItem,
  resetRenderQueueStatuses,
  updateRenderQueueItem,
} from "./renderQueue";
import {
  BEAM_PROFILE_IDS,
  BEAM_PROFILES,
  generateProceduralHdri,
  PROCEDURAL_HDRI_IDS,
} from "./proceduralHdri";
import { buildHdriImportanceTable } from "./pathTracer/sceneSnapshot";
import { ElementModel } from "../../bim/element/model";
import { IdMinter } from "../../bim/element/ids";
import { effectiveSheetSize, makeSheet, TITLEBLOCK_FIELDS } from "../../bim/views/sheet";
import { makeView } from "../../bim/views/view";
import {
  alignSheetViewports,
  distributeSheetViewports,
  matchSheetViewportScales,
} from "../../bim/views/sheetAlign";

describe("GIF89a encoder", () => {
  it("produces a valid looping GIF89a binary with multiple frames", () => {
    const f1 = new Uint8Array(8 * 8 * 4).fill(255);
    const f2 = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < 64; i++) {
      f2[i * 4] = 220;
      f2[i * 4 + 1] = 60;
      f2[i * 4 + 2] = 40;
      f2[i * 4 + 3] = 255;
    }
    const gif = encodeAnimatedGif(8, 8, [{ rgba: f1, delayCs: 8 }, { rgba: f2, delayCs: 10 }]);
    const header = String.fromCharCode(...gif.subarray(0, 6));
    expect(header).toBe("GIF89a");
    expect(gif[gif.length - 1]).toBe(0x3b);
    expect(gif.byteLength).toBeGreaterThan(800);
  });
});

describe("render queue state helpers", () => {
  it("enqueues, updates, resets, and removes items deterministically", () => {
    const a = createQueueItem("Hero", "clay", "fhd", 1920, 1080, "q1");
    const b = createQueueItem("Aerial", "silkscreen", "4k", 3840, 2160, "q2");
    let q = enqueueRenderItem([], a);
    q = enqueueRenderItem(q, b);
    expect(q.map((x) => x.id)).toEqual(["q1", "q2"]);

    q = updateRenderQueueItem(q, "q1", { status: "done" });
    q = updateRenderQueueItem(q, "q2", { status: "error", error: "cancelled" });
    expect(q[0]!.status).toBe("done");
    expect(q[1]!.error).toBe("cancelled");

    q = resetRenderQueueStatuses(q);
    expect(q.every((x) => x.status === "queued" && x.error === undefined)).toBe(true);

    q = removeRenderQueueItem(q, "q1");
    expect(q.map((x) => x.id)).toEqual(["q2"]);

    const m = enqueueRenderMatrix([], ["Hero", "Courtyard"], ["clay", "noirInk"], "fhd", 1920, 1080);
    expect(m.length).toBe(4);
    const reordered = reorderRenderQueueItem(m, m[3]!.id, m[0]!.id);
    expect(reordered[0]!.id).toBe(m[3]!.id);
  });
});

describe("procedural HDRI library & beam profiles", () => {
  it("generates finite linear HDRIs compatible with HDRI CDF MIS", () => {
    for (const id of PROCEDURAL_HDRI_IDS) {
      const env = generateProceduralHdri(id, 32, 16);
      expect(env.data.length).toBe(32 * 16 * 4);
      let maxVal = 0;
      for (let i = 0; i < env.data.length; i += 4) {
        expect(Number.isFinite(env.data[i]!)).toBe(true);
        if (env.data[i]! > maxVal) maxVal = env.data[i]!;
      }
      expect(maxVal).toBeGreaterThan(0.5);
      const cdf = buildHdriImportanceTable(env, 16, 8);
      expect(cdf).not.toBeNull();
    }
    for (const bpId of BEAM_PROFILE_IDS) {
      const bp = BEAM_PROFILES[bpId];
      expect(bp.angleDeg).toBeGreaterThan(5);
      expect(bp.angleDeg).toBeLessThan(90);
    }
  });
});

describe("BIM sheet viewport alignment helpers", () => {
  it("aligns, distributes, and matches scales across sheet viewports", () => {
    const model = new ElementModel(new IdMinter("tst"));
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const sh = makeSheet(model.mint(), "A101", "Plans");
    sh.titleblockId = tb.id;

    const v1 = makeView(model.mint(), "Plan 1", "plan");
    v1.scale = 50;
    const v2 = makeView(model.mint(), "Plan 2", "plan");
    v2.scale = 100;
    const v3 = makeView(model.mint(), "Plan 3", "plan");
    v3.scale = 200;
    model.addView(v1);
    model.addView(v2);
    model.addView(v3);

    const vp1 = { id: model.mint(), viewId: v1.id, at: { x: 100, y: 200 }, widthMm: 100, heightMm: 80, showTitle: true };
    const vp2 = { id: model.mint(), viewId: v2.id, at: { x: 260, y: 310 }, widthMm: 100, heightMm: 80, showTitle: true };
    const vp3 = { id: model.mint(), viewId: v3.id, at: { x: 500, y: 250 }, widthMm: 100, heightMm: 80, showTitle: true };
    sh.viewports.push(vp1, vp2, vp3);
    model.addSheet(sh);

    expect(alignSheetViewports(model, sh, [vp1.id, vp2.id, vp3.id], "top")).toBe(3);
    expect(vp1.at.y).toBeCloseTo(vp2.at.y, 1);
    expect(vp2.at.y).toBeCloseTo(vp3.at.y, 1);

    expect(distributeSheetViewports(model, sh, [vp1.id, vp2.id, vp3.id], "horizontal")).toBe(3);
    expect(vp2.at.x).toBeCloseTo((vp1.at.x + vp3.at.x) / 2, 1);

    expect(matchSheetViewportScales(model, sh, vp1.id, [vp1.id, vp2.id, vp3.id])).toBe(2);
    expect(v2.scale).toBe(50);
    expect(v3.scale).toBe(50);

    const a1 = { width: 841, height: 594 };
    expect(effectiveSheetSize(a1, "landscape")).toEqual({ width: 841, height: 594 });
    expect(effectiveSheetSize(a1, "portrait")).toEqual({ width: 594, height: 841 });
  });
});
