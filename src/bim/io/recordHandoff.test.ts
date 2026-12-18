import { describe, expect, it } from "vitest";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { assignSpecToType } from "../element/specLink";
import { serializeSpecDocument } from "./amspec";
import { createStarterSpecDocument } from "./csiStarter";
import { buildRecordHandoffZip, reconcileIncomingRecordSpec } from "./recordHandoff";

const decode = new TextDecoder();

describe("recordHandoff", () => {
  it("builds a deterministic store-only ZIP with spec, manifest, quantities, and README", () => {
    const minter = new IdMinter("rec");
    const model = new ElementModel(minter);
    model.project = { ...model.project, name: "Harbor Clinic", number: "2026-HC" };
    const lvl = minter.next();
    model.addLevel({ id: lvl, name: "L0", elevation: 0, story: true, generatesPlan: true });
    const ty = minter.next();
    model.addType({ id: ty, category: "wall", name: "200 Partition", parameters: [], values: { thickness: 200 } });
    model.addElement({
      id: minter.next(),
      category: "wall",
      typeId: ty,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: {},
    });

    const spec = createStarterSpecDocument("Harbor Clinic", "2026-HC");
    model.setSpec(spec);
    assignSpecToType(model, ty, spec.items[0].id);

    const zip1 = buildRecordHandoffZip(model, spec);
    const zip2 = buildRecordHandoffZip(model, spec);

    expect(zip1[0]).toBe(0x50); // 'P'
    expect(zip1[1]).toBe(0x4b); // 'K'
    expect(zip1).toEqual(zip2);

    const text = decode.decode(zip1);
    expect(text).toContain("spec.amspec.json");
    expect(text).toContain("manifest.json");
    expect(text).toContain("quantities.amqty.json");
    expect(text).toContain("README.txt");
    expect(text).toContain("Harbor Clinic");
    expect(text).toContain(spec.items[0].code);
  });

  it("reconciles incoming Record .amspec non-destructively while protecting model-referenced items", () => {
    const base = createStarterSpecDocument("Clinic", "2026-01");
    const first = base.items[0];
    const second = base.items[1];
    const usedIds = new Set([first.id]);

    const modifiedFirst = { ...first, title: "Modified Title By Record", keynote: "GWB-2" };
    const excludedFirst = { ...modifiedFirst, status: "excluded" as const };
    const brandNew = {
      ...first,
      id: "spec-new-1",
      code: "09 65 00",
      title: "Resilient Flooring",
      keynote: "RF-1",
    };

    const incoming = {
      ...base,
      items: [
        excludedFirst,
        { ...second, status: "superseded" as const },
        brandNew,
      ],
    };

    const res = reconcileIncomingRecordSpec(base, serializeSpecDocument(incoming), usedIds);
    expect(res.error).toBeNull();
    expect(res.merged).not.toBeNull();
    expect(res.summary?.added).toBe(1);
    expect(res.summary?.superseded).toBe(1);
    expect(res.summary?.protectedIds).toContain(first.id);
    // Excluded item in incoming stays active because it is assigned in the BIM model.
    const reconciledFirst = res.merged?.items.find((i) => i.id === first.id);
    expect(reconciledFirst?.status).toBe("active");
    // Unmentioned starter clauses remain preserved rather than silently deleted.
    expect(res.summary?.preserved).toBe(base.items.length - 2);
  });

  it("returns an error when incoming JSON is invalid", () => {
    const base = createStarterSpecDocument();
    const res = reconcileIncomingRecordSpec(base, "{bad json");
    expect(res.error).toBeTruthy();
    expect(res.merged).toBe(base);
  });
});
