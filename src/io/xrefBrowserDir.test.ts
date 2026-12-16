import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { serialize } from "./amdr";
import { loadXref } from "./xrefLoad";

describe("loadXref relative paths inside a browser fsadir: folder", () => {
  it("resolves relative child and nested paths against fsadir: host paths", async () => {
    const child = new Drawing("child", "Column");
    child.add(makeLine(child.nextId(), pt(0, 0), pt(5, 5), child.activeLayer));
    const childJson = JSON.stringify(serialize(child));

    const seenPaths: string[] = [];
    const res = await loadXref({
      path: "details/column.amdr",
      mode: "attach",
      hostPath: "fsadir:root1/Project/sheets/main.amdr",
      read: async (p) => {
        seenPaths.push(p);
        return p === "fsadir:root1/Project/sheets/details/column.amdr" ? childJson : null;
      },
    });

    expect(seenPaths).toEqual(["fsadir:root1/Project/sheets/details/column.amdr"]);
    expect(res.definition.source?.status).toBe("loaded");
    expect(res.definition.source?.path).toBe("details/column.amdr");
    expect(res.definition.entities).toHaveLength(1);
  });
});
