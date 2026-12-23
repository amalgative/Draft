// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "../element/model";
import { IdMinter, graphKey } from "../element/ids";
import { setBimState } from "./bimDocumentStore";
import {
  guardBimWorksetEdit,
  mergeWorksetLocksWithPeers,
  parseWorksetsPayload,
  pullWorksetsFromDraftSpace,
  pushWorksetsToDraftSpace,
  serializeWorksetsPayload,
  WORKSETS_ASSET_NAME,
} from "./worksetSync";
import { parsePresenceMembers, type PeerMember } from "../../net/presenceState";
import { BimElementInspector } from "../ui/BimElementInspector";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import type { DraftSpaceAsset } from "../../net/draftSpacesClient";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function makeModel() {
  const minter = new IdMinter("tws");
  const model = new ElementModel(minter);
  const lvlId = minter.next();
  model.addLevel({ id: lvlId, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  model.addType({
    id: "wt-1",
    category: "wall",
    name: "Basic Wall",
    parameters: [],
    values: { thickness: 200 },
  });
  const wallId = minter.next();
  const refusal = model.addElement({
    id: wallId,
    category: "wall",
    typeId: "wt-1",
    host: { kind: "level", id: lvlId },
    level: lvlId,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
    parameters: { height: 3000 },
  });
  if (refusal) throw new Error(refusal);
  const ws = {
    id: "ws-arch",
    name: "Core Shell",
    discipline: "architecture" as const,
    owner: "Alice",
    color: "#4c8bf5",
    levelIds: [lvlId],
    elementIds: [wallId],
  };
  model.addWorkset(ws);
  return { model, wallId, ws };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("Track 2 live multiplayer & server-enforced BIM worksets", () => {
  it("parses 3D peer cursor z and active worksetId in presence payloads", () => {
    const members = parsePresenceMembers([
      {
        clientId: "p1",
        presence: {
          name: "Alice",
          color: "#10b981",
          cursor: { x: 10, y: 20, z: 3.5 },
          selection: ["e1", "e2"],
          worksetId: "ws-arch",
        },
      },
    ]);
    expect(members).toEqual([
      {
        clientId: "p1",
        presence: {
          name: "Alice",
          color: "#10b981",
          cursor: { x: 10, y: 20, z: 3.5 },
          selection: ["e1", "e2"],
          worksetId: "ws-arch",
        },
      },
    ]);
  });

  it("overlays remote peer workset locks and blocks non-owner edits", () => {
    const drawing = new Drawing("ws-guard", "Guard");
    const { model, wallId, ws } = makeModel();
    setBimState(drawing, model);

    const peers: PeerMember[] = [
      {
        clientId: "peer-1",
        presence: { name: "Alice", color: "#10b981", worksetId: ws.id },
      },
    ];
    const merged = mergeWorksetLocksWithPeers(model.worksets(), peers);
    expect(merged[0]?.lockedBy).toBe("Alice");

    const denied = guardBimWorksetEdit(drawing, wallId, "Bob", peers);
    expect(denied.allowed).toBe(false);
    expect(denied.lockedBy).toBe("Alice");
    expect(denied.worksetName).toBe("Core Shell");

    const allowed = guardBimWorksetEdit(drawing, wallId, "Alice", peers);
    expect(allowed.allowed).toBe(true);
  });

  it("round-trips workset payloads and rejects malformed JSON envelopes", () => {
    const { model } = makeModel();
    const bytes = serializeWorksetsPayload(model.worksets());
    const parsed = parseWorksetsPayload(bytes);
    expect(parsed.length).toBe(1);
    expect(parsed[0]?.name).toBe("Core Shell");

    expect(() => parseWorksetsPayload(new TextEncoder().encode('{"format":"wrong"}'))).toThrow();
  });

  it("pushes and pulls worksets assets against Draft Space HTTP endpoints", async () => {
    const { model } = makeModel();
    model.checkoutWorkset("ws-arch", "Alice");
    let storedBytes: Uint8Array | null = null;
    const fakeAsset: DraftSpaceAsset = {
      spaceId: "sp-1",
      assetId: "as-1",
      name: WORKSETS_ASSET_NAME,
      contentType: "application/json",
      sha256: "abc",
      bytes: 0,
      uploadedBy: "Alice",
      uploadedAt: 1000,
    };
    const fetchFn: typeof fetch = async (_input, init) => {
      if (init?.method === "PUT") {
        storedBytes = new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer());
        return new Response(JSON.stringify({ ...fakeAsset, bytes: storedBytes.byteLength }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      const copy = new Uint8Array(storedBytes?.byteLength ?? 0);
      if (storedBytes) copy.set(storedBytes);
      return new Response(copy, {
        status: 200,
        headers: { "content-type": "application/json", etag: '"abc"' },
      });
    };

    const uploaded = await pushWorksetsToDraftSpace(
      model,
      { baseUrl: "http://example.test", spaceId: "sp-1", ticket: "tk" },
      { fetchFn },
    );
    expect(uploaded.name).toBe(WORKSETS_ASSET_NAME);

    const { model: target } = makeModel();
    target.removeWorkset("ws-arch");
    expect(target.worksets().length).toBe(0);
    const mergedCount = await pullWorksetsFromDraftSpace(
      target,
      { baseUrl: "http://example.test", spaceId: "sp-1", ticket: "tk" },
      [uploaded],
      undefined,
      { fetchFn },
    );
    expect(mergedCount).toBe(1);
    expect(target.workset("ws-arch")?.lockedBy).toBe("Alice");
  });

  it("renders lock banner and disables editing controls in BimElementInspector when locked by another user", () => {
    const drawing = new Drawing("ws-insp", "Insp");
    const { model, wallId } = makeModel();
    model.checkoutWorkset("ws-arch", "OtherDrafter");
    setBimState(drawing, model);

    drawing.add({
      id: "ent-w1",
      type: "line",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      a: { x: 0, y: 0 },
      b: { x: 4000, y: 0 },
      generatedBy: graphKey("element", wallId),
    } as never);
    drawing.setSelection(["ent-w1"]);
    useSettingsStore.getState().setDrafting({ collabDisplayName: "Me" });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(BimElementInspector, { drawing })));

    expect(host.querySelector('[data-testid="bim-workset-lock-banner"]')).not.toBeNull();
    expect(host.querySelector("fieldset")?.hasAttribute("disabled")).toBe(true);
  });
});
