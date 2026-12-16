import { describe, expect, it } from "vitest";
import { zipStore } from "./zipStore";
import { readDwf } from "./dwfImport";

const makeId = () => {
  let n = 0;
  return () => `e${++n}`;
};

describe("readDwf", () => {
  it("reads a .dwfx XPS FixedPage package with Canvas transforms, Paths, and Glyphs", async () => {
    const fpage = [
      `<FixedPage Width="960" Height="960" xmlns="http://schemas.microsoft.com/xps/2005/06">`,
      `  <Canvas RenderTransform="matrix(1,0,0,1,96,0)">`,
      `    <Path Data="F1 M 0 96 L 192 96" Stroke="#FF0000FF" />`,
      `    <Path Data="M 0 0 L 96 0 L 96 96 Z" Stroke="#FF008000" />`,
      `    <Glyphs OriginX="0" OriginY="192" FontRenderingEmSize="24" UnicodeString="PLAN VIEW" Fill="#FF112233" />`,
      `  </Canvas>`,
      `</FixedPage>`,
    ].join("\n");

    const dwfx = zipStore([
      { name: "Documents/1/Pages/1.fpage", bytes: new TextEncoder().encode(fpage) },
    ]);

    const res = await readDwf(dwfx, makeId(), "0");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.pages).toBe(1);
    expect(res.value.entities).toHaveLength(3);

    const line = res.value.entities[0]!;
    expect(line.type).toBe("line");
    if (line.type === "line") {
      expect(line.a.x).toBeCloseTo(1, 5);
      expect(line.b.x).toBeCloseTo(3, 5);
      expect(line.a.y).toBeCloseTo(9, 5);
      expect(line.color).toBe("#0000ff");
    }

    const poly = res.value.entities[1]!;
    expect(poly.type).toBe("polyline");
    if (poly.type === "polyline") {
      expect(poly.closed).toBe(true);
      expect(poly.color).toBe("#008000");
    }

    const txt = res.value.entities[2]!;
    expect(txt.type).toBe("text");
    if (txt.type === "text") {
      expect(txt.content).toBe("PLAN VIEW");
      expect(txt.height).toBeCloseTo(0.25, 5);
      expect(txt.color).toBe("#112233");
    }
  });

  it("reads a .dwf v6 ZIP containing a .w2d sheet and raw W2D streams", async () => {
    const w2d = [
      "(DWF V06.00)",
      "(Units 1.0)",
      "(Color 255,0,0)",
      "L 0,0 10,5",
      "R 5,5 2.5",
      "A 0,0 3 0,90",
      "P 3 0,0 2,0 2,2",
      `(Text 1,1 0.5 "NOTE")`,
      "(EndOfDWF)",
    ].join("\n");

    const zipDwf = zipStore([{ name: "sheet.w2d", bytes: new TextEncoder().encode(w2d) }]);
    const resZip = await readDwf(zipDwf, makeId(), "0");
    expect(resZip.ok).toBe(true);
    if (!resZip.ok) return;
    expect(resZip.value.pages).toBe(1);
    expect(resZip.value.entities.map((e) => e.type)).toEqual(["line", "circle", "arc", "polyline", "text"]);

    const resRaw = await readDwf(new TextEncoder().encode(w2d), makeId(), "0");
    expect(resRaw.ok).toBe(true);
    if (!resRaw.ok) return;
    expect(resRaw.value.entities).toHaveLength(5);
  });

  it("refuses empty or non-DWF payloads cleanly", async () => {
    expect(await readDwf(new Uint8Array(), makeId(), "0")).toEqual({ ok: false, refusal: "empty" });
    expect(await readDwf(new TextEncoder().encode("garbage bytes"), makeId(), "0")).toEqual({
      ok: false,
      refusal: "notDwf",
    });
  });
});
