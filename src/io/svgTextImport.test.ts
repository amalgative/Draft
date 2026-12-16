import { describe, expect, it } from "vitest";
import { importSvg } from "./svgImport";
import type { TextEntity } from "../engine/scene/entity";

let seq = 0;
const nextId = () => `t-${++seq}`;
const resolveStyle = (family: string) => (family ? `style:${family}` : "Standard");

describe("SVG <text> import with style resolver (§13.2)", () => {
  it("imports <text> and <tspan> children as real TextEntity without unsupported loss", () => {
    const svg = `<svg width="200" height="100" viewBox="0 0 200 100">
      <text x="10" y="20" font-size="12" text-anchor="middle" dominant-baseline="middle" font-family="Arial"><tspan>A</tspan><tspan>-</tspan><tspan>101</tspan></text>
    </svg>`;
    const res = importSvg(svg, nextId, resolveStyle)!;
    expect(res).not.toBeNull();
    expect(res.unsupported.size).toBe(0);
    expect(res.entities).toHaveLength(1);
    const ent = res.entities[0] as TextEntity;
    expect(ent.type).toBe("text");
    expect(ent.content).toBe("A-101");
    expect(ent.hAlign).toBe("center");
    expect(ent.vAlign).toBe("middle");
    expect(ent.styleId).toBe("style:Arial");
    expect(ent.height).toBeCloseTo(12);
    expect(ent.rotation).toBe(0);
  });

  it("maps hanging dominant-baseline to top and bottom baselines", () => {
    const svg = `<svg width="200" height="100" viewBox="0 0 200 100">
      <text x="0" y="10" font-size="10" dominant-baseline="hanging">Top</text>
      <text x="0" y="30" font-size="10" dominant-baseline="text-after-edge">Bottom</text>
    </svg>`;
    const res = importSvg(svg, nextId, resolveStyle)!;
    expect((res.entities[0] as TextEntity).vAlign).toBe("top");
    expect((res.entities[1] as TextEntity).vAlign).toBe("bottom");
  });

  it("preserves text rotation from SVG transforms and scales height under uniform group scale", () => {
    const svg = `<svg width="200" height="200" viewBox="0 0 200 200">
      <g transform="scale(2)">
        <text x="10" y="20" font-size="5" transform="rotate(-90 10 20)">Vertical</text>
        <text x="10" y="20" font-size="6" transform="rotate(30)">Angled</text>
      </g>
    </svg>`;
    const res = importSvg(svg, nextId, resolveStyle)!;
    expect(res.entities).toHaveLength(2);
    const t0 = res.entities[0] as TextEntity;
    const t1 = res.entities[1] as TextEntity;
    expect(t0.height).toBeCloseTo(10);
    expect(t0.rotation).toBeCloseTo(Math.PI / 2, 5);
    expect(t1.height).toBeCloseTo(12);
    expect(t1.rotation).toBeCloseTo(-Math.PI / 6, 5);
  });
});
