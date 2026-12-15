import { History } from "../../engine/commands/history";
import { Drawing } from "../../engine/scene/drawing";
import { xrefPrefix } from "../../engine/scene/xref";
import { failureText } from "../../failureText";
import { t } from "../../i18n/t";
import type { LoadExternalDrawing } from "../../io/xrefLoad";
import { importFormatFor } from "../file/importFormats";
import { pathExtension } from "../file/openFormats";
import type { CommandContext } from "../types";

/**
 * Resolve a non-`.amdr` drawing/model file (`dwg`, `dxf`, `3dm`, `ai`, `svg`,
 * `ifc`, `step`/`stp`, `stl`, `obj`) into a temporary `Drawing` via the
 * standard `IMPORT_FORMATS` importers so `loadXref` can attach, overlay, and
 * reload external formats uniformly.
 */
export const loadExternalXrefDrawing: LoadExternalDrawing = async (path: string) => {
  const ext = pathExtension(path);
  const fmt = importFormatFor(ext);
  if (!fmt) {
    return { failed: t("xref.refuse.unsupportedFormat", { path }) };
  }

  const drawing = new Drawing("xref", xrefPrefix(path));
  const history = new History();
  const errors: string[] = [];

  const ctx = {
    drawing,
    history,
    nextId: () => drawing.nextId(),
    echo: (text: string, kind: "info" | "error" = "info") => {
      if (kind === "error") errors.push(text);
    },
  } as unknown as CommandContext;

  try {
    const ok = await fmt.importFrom(ctx, path);
    if (!ok) {
      return { failed: errors.join(" ") || t("xrefLoad.problem.noFile", { path }) };
    }
    return { drawing, notes: [] };
  } catch (err) {
    return { failed: failureText(err) };
  }
};
