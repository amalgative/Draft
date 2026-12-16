import { describe, expect, it } from "vitest";
import { DEFAULT_PRECISION, DEFAULT_UNITS } from "../units/units";
import { formatDynamicInputHud } from "./dynamicInputHud";

const decimalUnits = { ...DEFAULT_UNITS, precision: { ...DEFAULT_PRECISION } };

describe("formatDynamicInputHud", () => {
  it("formats absolute X, Y when there is no base point", () => {
    const text = formatDynamicInputHud({
      pointUcs: { x: 12.5, y: -3 },
      basePointUcs: null,
      units: decimalUnits,
    });
    expect(text).toContain("12");
    expect(text).toContain("-3");
    expect(text).toContain(", ");
  });

  it("formats distance and angle when a base point is active", () => {
    const text = formatDynamicInputHud({
      pointUcs: { x: 10, y: 10 },
      basePointUcs: { x: 0, y: 0 },
      units: decimalUnits,
    });
    expect(text).toContain("45.0°");
  });
});
