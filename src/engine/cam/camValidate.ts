import type { Drawing } from "../scene/drawing";
import type { CamSetupState } from "../../state/camSetupStore";
import type { CamToolPreset } from "./toolLibrary";

export type CamIssueSeverity = "error" | "warning";

export type CamValidationCode =
  | "no_ops"
  | "no_geometry"
  | "cut_exceeds_stock"
  | "missing_tool"
  | "plunge_gt_feed"
  | "stepdown_gt_diameter"
  | "tool_wider_than_stock";

export interface CamValidationIssue {
  readonly id: string;
  readonly severity: CamIssueSeverity;
  readonly code: CamValidationCode;
  readonly opId?: string;
  readonly opName?: string;
}

const CUTTABLE_TYPES = new Set([
  "line",
  "arc",
  "circle",
  "polyline",
  "ellipse",
  "spline",
  "point",
]);

/** Run live pre-flight checks over a drawing's CAM stock, tools, and operation stack. */
export function validateCamSetup(
  drawing: Drawing | null | undefined,
  setup: CamSetupState,
  tools: readonly CamToolPreset[],
): CamValidationIssue[] {
  const issues: CamValidationIssue[] = [];
  const ents = drawing ? [...drawing.modelSpace().all()] : [];
  const cuttableCount = ents.filter((e) => CUTTABLE_TYPES.has(e.type)).length;
  if (cuttableCount === 0) {
    issues.push({
      id: "geo:none",
      severity: "error",
      code: "no_geometry",
    });
  }

  const enabledOps = setup.operations.filter((o) => o.enabled);
  if (enabledOps.length === 0) {
    issues.push({
      id: "ops:none",
      severity: "warning",
      code: "no_ops",
    });
    return issues;
  }

  const minStockDim = Math.min(setup.stock.width, setup.stock.height);
  for (const op of enabledOps) {
    const tool = tools.find((tl) => tl.id === op.toolId);
    if (!tool) {
      issues.push({
        id: [op.id, "missing_tool"].join(":"),
        severity: "error",
        code: "missing_tool",
        opId: op.id,
        opName: op.name,
      });
    }
    if (op.cutDepth > setup.stock.thickness + 1e-6) {
      issues.push({
        id: [op.id, "cut_exceeds_stock"].join(":"),
        severity: "warning",
        code: "cut_exceeds_stock",
        opId: op.id,
        opName: op.name,
      });
    }
    if (tool) {
      if (tool.plungeFeed > tool.feedRate) {
        issues.push({
          id: [op.id, "plunge_gt_feed"].join(":"),
          severity: "warning",
          code: "plunge_gt_feed",
          opId: op.id,
          opName: op.name,
        });
      }
      if (tool.stepDown > tool.diameter * 1.5) {
        issues.push({
          id: [op.id, "stepdown_gt_diameter"].join(":"),
          severity: "warning",
          code: "stepdown_gt_diameter",
          opId: op.id,
          opName: op.name,
        });
      }
      if (tool.diameter >= minStockDim) {
        issues.push({
          id: [op.id, "tool_wider_than_stock"].join(":"),
          severity: "error",
          code: "tool_wider_than_stock",
          opId: op.id,
          opName: op.name,
        });
      }
    }
  }

  return issues;
}
