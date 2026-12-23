import { AddEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { viewportViewOf } from "../../engine/render/viewportProjection";
import { PRESET_VIEWS, presetLabel } from "../../engine/render3d/views";
import type { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../../engine/scene/entity";
import { makeViewportFields } from "../../engine/scene/layout";
import { sheetMargins } from "../../engine/scene/plotPresets";
import { printableArea, type PaperRect } from "../../engine/scene/viewportArrangement";
import { t, tPlural } from "../../i18n/t";
import { unitsOf } from "../../state/documents";

export interface PaperSpace3dResult {
  readonly changed: boolean;
  readonly message: string;
  readonly outcome:
    | { readonly kind: "gone" }
    | { readonly kind: "noRoom"; readonly name: string }
    | { readonly kind: "added" }
    | { readonly kind: "toPlan"; readonly count: number }
    | { readonly kind: "to3d"; readonly count: number };
}

const SW_VIEW = () => viewportViewOf(PRESET_VIEWS.sw.azimuth, PRESET_VIEWS.sw.elevation);

function makeFitted3dViewport(drawing: Drawing, rect: PaperRect): ViewportEntity {
  const width = rect.maxX - rect.minX;
  const height = rect.maxY - rect.minY;
  const extents = drawing.modelSpace().extents({
    selectable: () => true,
    visible: () => true,
    hits: () => false,
    touches: () => false,
  });
  const target = extents
    ? { x: (extents.minX + extents.maxX) / 2, y: (extents.minY + extents.maxY) / 2 }
    : { x: 0, y: 0 };
  const modelWidth = extents ? extents.maxX - extents.minX : width;
  const modelHeight = extents ? extents.maxY - extents.minY : height;
  const fit =
    modelWidth > 0 && modelHeight > 0
      ? Math.min(width / modelWidth, height / modelHeight) * 0.9
      : 1;
  return {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(
      { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 },
      width,
      height,
      { target, scale: fit },
    ),
    view: { ...SW_VIEW() },
  };
}

/**
 * Toggle 3D on a Paper Space viewport (or add a 3D isometric viewport on the sheet)
 * instead of replacing the entire Paper Space sheet panel with a full-pane View3D.
 */
export function togglePaperSpaceViewport3d(drawing: Drawing): PaperSpace3dResult {
  const layout = drawing.layout(drawing.activeSpace);
  if (!layout) {
    return { changed: false, message: t("layout.refuse.spaceGone"), outcome: { kind: "gone" } };
  }

  const activeVp = drawing.activeViewportEntity();
  if (activeVp) {
    drawing.deactivateViewport();
  }

  let targets: ViewportEntity[];
  if (activeVp) {
    targets = [activeVp];
  } else {
    const selectedVps = [...drawing.selected]
      .map((id) => layout.space.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (selectedVps.length > 0) {
      targets = selectedVps;
    } else {
      const allVps = [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
      if (allVps.length === 1) {
        targets = allVps;
      } else {
        const printable = printableArea(
          layout,
          sheetMargins(drawing, layout),
          unitsOf(drawing).baseUnit,
        );
        if (!printable) {
          return {
            changed: false,
            message: t("layout.refuse.marginsLeaveNothing", { name: layout.name }),
            outcome: { kind: "noRoom", name: layout.name },
          };
        }
        const rect: PaperRect =
          allVps.length === 0
            ? printable
            : (() => {
                const w = (printable.maxX - printable.minX) * 0.44;
                const h = (printable.maxY - printable.minY) * 0.44;
                return {
                  minX: printable.maxX - w,
                  maxX: printable.maxX,
                  minY: printable.maxY - h,
                  maxY: printable.maxY,
                };
              })();
        const vp = makeFitted3dViewport(drawing, rect);
        historyFor(drawing).execute(new AddEntitiesCommand(drawing, [vp], "3D Viewport", layout.id));
        drawing.setSelection([vp.id]);
        return {
          changed: true,
          message: t("layout.echo.viewport3dAdded", { vpview: "VPVIEW" }),
          outcome: { kind: "added" },
        };
      }
    }
  }

  const allDirected = targets.every((v) => v.view !== undefined);
  if (allDirected) {
    const next = targets.map(({ view: _dropped, ...rest }) => ({ ...rest }));
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, targets, next, "Viewport view"));
    drawing.setSelection(targets.map((v) => v.id));
    return {
      changed: true,
      message: tPlural("layout.echo.viewportsPlanAgain", targets.length),
      outcome: { kind: "toPlan", count: targets.length },
    };
  }

  const sw = SW_VIEW();
  const next = targets.map((v) => ({ ...v, view: { ...sw } }));
  historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, targets, next, "Viewport view"));
  drawing.setSelection(targets.map((v) => v.id));
  return {
    changed: true,
    message: tPlural("layout.echo.viewportsShow", targets.length, { view: presetLabel("sw") }),
    outcome: { kind: "to3d", count: targets.length },
  };
}
