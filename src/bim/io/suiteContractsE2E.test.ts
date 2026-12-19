import { afterEach, describe, expect, it, vi } from "vitest";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { assignSpecToType, auditModelSpecs } from "../element/specLink";
import { BIM_MATERIAL_IDS } from "../element/materials";
import { createStarterSpecDocument } from "./csiStarter";
import { buildRecordHandoffZip, reconcileIncomingRecordSpec } from "./recordHandoff";
import { parseSpecDocument, serializeSpecDocument } from "./amspec";
import { exportLinks, serializeLinks } from "./quantityLink";
import {
  readScheduleStatusDocument,
  SCHEDULE_STATUS_SCHEMA_VERSION,
  statusAt,
} from "./scheduleStatus";
import {
  buildRedlineHandoffUrls,
  createPlanroomShare,
  joinPlanroom,
  publishPdfToPlanroom,
  sha256Hex,
  uploadPdfToHuddle,
} from "../../net/redlineClient";

afterEach(() => {
  vi.restoreAllMocks();
});

function buildSuiteModel(): { model: ElementModel; wallTypeId: string; floorTypeId: string; wallId: string } {
  const minter = new IdMinter("e2e");
  const model = new ElementModel(minter);
  model.project = { ...model.project, name: "Suite E2E", number: "2026-E2E" };
  model.addLevel({ id: "l1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: "l2", name: "Level 2", elevation: 3200, story: true, generatesPlan: true });

  const wallTypeId = "wt-ext";
  const floorTypeId = "ft-slab";
  model.addType({
    id: wallTypeId,
    category: "wall",
    name: "Exterior Wall 200",
    parameters: [],
    values: {
      thickness: 200,
      layers: JSON.stringify([
        { material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" },
      ]),
    },
  });
  model.addType({
    id: floorTypeId,
    category: "floor",
    name: "Concrete Slab 200",
    parameters: [],
    values: {
      layers: JSON.stringify([
        { material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" },
      ]),
    },
  });

  const wallId = "w1";
  model.addElement({
    id: wallId,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: "l1" },
    level: "l1",
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } },
    parameters: { height: 3000 },
  });
  model.addElement({
    id: "fl1",
    category: "floor",
    typeId: floorTypeId,
    host: { kind: "level", id: "l1" },
    level: "l1",
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 8000, y: 0 },
        { x: 8000, y: 6000 },
        { x: 0, y: 6000 },
      ],
    },
    parameters: {},
  });

  return { model, wallTypeId, floorTypeId, wallId };
}

describe("Cross-Suite E2E Contract Verification", () => {
  it("round-trips Draft .amspec ↔ Record handoff ZIP and non-destructive reconciliation", () => {
    const { model, wallTypeId } = buildSuiteModel();
    const spec = createStarterSpecDocument("Suite E2E", "2026-E2E");
    model.setSpec(spec);
    assignSpecToType(model, wallTypeId, spec.items[0]!.id);

    const audit = auditModelSpecs(model);
    expect(audit.manifest.assigned.length).toBeGreaterThanOrEqual(1);
    expect(audit.manifest.unusedSpecIds.length).toBe(spec.items.length - 1);

    const zipBytes = buildRecordHandoffZip(model, spec);
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);

    const serialized = serializeSpecDocument(spec);
    const parsed = parseSpecDocument(serialized);
    expect(parsed.doc).not.toBeNull();
    expect(parsed.doc!.items[0]!.id).toBe(spec.items[0]!.id);

    // Non-destructive reconciliation: incoming marks a model-used item excluded -> protected
    const incoming = {
      ...spec,
      items: [
        { ...spec.items[0]!, status: "excluded" as const, title: "Updated by Record" },
        { ...spec.items[1]!, id: "rec-added-1", code: "09 91 00", title: "Painting", keynote: "PT-1" },
      ],
    };
    const rec = reconcileIncomingRecordSpec(spec, incoming, new Set([spec.items[0]!.id]));
    expect(rec.error).toBeNull();
    expect(rec.summary!.added).toBe(1);
    expect(rec.summary!.protectedIds).toContain(spec.items[0]!.id);
    expect(rec.merged!.items.some((i) => i.id === "rec-added-1")).toBe(true);
  });

  it("round-trips Draft .amqty export and Sequence .amsts 4D schedule scrub", () => {
    const { model, wallId } = buildSuiteModel();
    const links = [
      {
        id: "lnk-walls",
        name: "Structural Walls",
        elementIds: [wallId],
        measure: "length" as const,
      },
    ];

    const exported = exportLinks(model, links);
    const json1 = serializeLinks(exported);
    const json2 = serializeLinks(exportLinks(model, links));
    // Invariant 11: byte-identical deterministic exports (no timestamps)
    expect(json1).toBe(json2);
    expect(exported.links).toHaveLength(1);
    expect(exported.links[0]!.value).toBeCloseTo(8);
    expect(exported.links[0]!.basisText.length).toBeGreaterThan(0);

    const dataDate = "2026-06-15";
    const statusPayload = JSON.stringify({
      schemaVersion: SCHEDULE_STATUS_SCHEMA_VERSION,
      project: { name: "Suite E2E", number: "2026-E2E" },
      dataDate,
      entries: [
        {
          kind: "link",
          key: "lnk-walls",
          start: "2026-06-01",
          finish: "2026-06-30",
          actualStart: "2026-06-02",
          actualFinish: null,
          percentComplete: 50,
          status: "inProgress",
        },
      ],
    });
    const read = readScheduleStatusDocument(statusPayload);
    expect("document" in read).toBe(true);
    if (!("document" in read)) return;
    const entry = read.document.entries[0]!;
    expect(statusAt(entry, "2026-05-15", dataDate)).toBe("notStarted");
    expect(statusAt(entry, "2026-06-15", dataDate)).toBe("inProgress");
    expect(statusAt({ ...entry, actualFinish: "2026-06-28" }, "2026-07-01", dataDate)).toBe("complete");
  });

  it("verifies Redline Planroom/Huddle contract payloads and deterministic PDF SHA-256 digest", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const digest1 = await sha256Hex(pdfBytes);
    const digest2 = await sha256Hex(pdfBytes);
    expect(digest1).toBe(digest2);
    expect(digest1).toMatch(/^[0-9a-f]{64}$/);

    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (url.endsWith("/planrooms/join")) {
        return new Response(
          JSON.stringify({ planroomId: "pr-1", ticket: "t-1", role: "editor", title: "Set A", state: "open" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/planrooms/pr-1")) {
        return new Response(
          JSON.stringify({ planroomId: "pr-1", folders: ["Sheets"], files: [] }),
          { status: 200 },
        );
      }
      if (url.includes("/planrooms/pr-1/files")) {
        return new Response(
          JSON.stringify({ fileId: "f-1", folder: "Sheets", name: "A101.pdf", version: 1, unchanged: false }),
          { status: 200 },
        );
      }
      if (url.endsWith("/planrooms/pr-1/shares")) {
        return new Response(
          JSON.stringify({ token: "shr-1", url: "https://redline.amalgative.com/s/shr-1" }),
          { status: 200 },
        );
      }
      if (url.includes("/huddles/h-1/documents/")) {
        return new Response(
          JSON.stringify({ docId: "doc-1", name: "A101.pdf", pdfHash: digest1, bytes: pdfBytes.length }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 200 });
    });

    const joined = await joinPlanroom("https://srv.test", { code: "ABC", identity: "Architect" });
    expect(joined.planroomId).toBe("pr-1");
    const pub = await publishPdfToPlanroom("https://srv.test", {
      planroomId: joined.planroomId,
      ticket: joined.ticket,
      folder: "Sheets",
      name: "A101.pdf",
      pdfBytes,
      note: "Architect issue",
    });
    expect(pub.fileId).toBe("f-1");
    const share = await createPlanroomShare("https://srv.test", joined.planroomId, joined.ticket, {
      fileId: pub.fileId,
    });
    expect(share.shareUrl).toContain("shr-1");
    const hud = await uploadPdfToHuddle("https://srv.test", {
      huddleId: "h-1",
      ticket: "ht-1",
      docId: "A101",
      name: "A101.pdf",
      pdfBytes,
    });
    expect(hud.pdfHash).toBe(digest1);
    const urls = buildRedlineHandoffUrls("https://srv.test", {
      kind: "planroom",
      code: "ABC",
      fileId: pub.fileId,
    });
    expect(urls.desktopUrl).toContain("amalgative-redline://planroom?");
    expect(urls.webUrl).toContain("https://srv.test/planroom?");
    expect(calls.length).toBeGreaterThanOrEqual(4);
  });
});
