import { auditDrawing, type AuditReport } from "../../engine/scene/auditDrawing";
import { t, tPlural } from "../../i18n/t";
import { AmdrFormatError, describeDropped, deserialize } from "../../io/amdr";
import type { ConvertHost } from "../../io/convert/convert";
import { convertHost } from "../../io/convert/host";
import { sniff } from "../../io/convert/sniff";
import { amdrRead, pickFileToRead, readFileBytes } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import {
  closeDocument,
  fileLabel,
  newDocument,
} from "../../state/documents";
import type { CommandDef } from "../types";
import { errorText } from "../errorText";
import { historyFor } from "../../engine/commands/historyFor";
import { allowDiscard } from "./closeGuard";
import type { Ctx } from "./mergeImport";
import { readDwgInto } from "./readDwg";

export interface RecoverOutcome {
  readonly ok: boolean;
  readonly skipped: number;
  readonly audit: AuditReport;
  readonly droppedNote: string | null;
}

function isJsonText(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return null;
  // SQLite containers start with "SQLite format 3\0" — caller reads JSON via amdrRead.
  if (bytes.length >= 15 && bytes[0] === 0x53 && bytes[1] === 0x51 && bytes[2] === 0x4c) {
    return null;
  }
  const text = new TextDecoder().decode(bytes).trimStart();
  return text.startsWith("{") ? text : null;
}

/**
 * Recover a damaged or external drawing payload into `target.drawing` and run
 * `auditDrawing(..., true)`. Leaves `target.drawing.filePath = null` so SAVE
 * always writes a new copy instead of overwriting the damaged source.
 */
export async function recoverBytes(
  bytes: Uint8Array,
  path: string,
  target: Ctx,
  opts?: {
    amdrJsonText?: string | null;
    convertHost?: ConvertHost;
    updateUnits?: boolean;
  },
): Promise<RecoverOutcome> {
  const emptyAudit: AuditReport = {
    errorsFound: 0,
    errorsFixed: 0,
    entitiesChecked: 0,
    blocksChecked: 0,
    constraintsChecked: 0,
    findings: [],
  };

  let skipped = 0;
  let droppedNote: string | null = null;
  const found = sniff(bytes, path);

  if (found.format === "dxf") {
    const { mergeDxf } = await import("./mergeImport");
    const text = new TextDecoder().decode(bytes);
    const landed = mergeDxf(target, text, "DXF", { summary: false });
    if (!landed) return { ok: false, skipped: 0, audit: emptyAudit, droppedNote: null };
  } else if (found.format === "dxf-binary") {
    const { mergeDxfBytes } = await import("./mergeImport");
    const landed = mergeDxfBytes(target, bytes, "DXF", path, { summary: false });
    if (!landed) return { ok: false, skipped: 0, audit: emptyAudit, droppedNote: null };
  } else if (found.format === "dwg") {
    const landed = await readDwgInto(target, path, opts?.convertHost ?? convertHost(), {
      summary: false,
    });
    if (!landed) return { ok: false, skipped: 0, audit: emptyAudit, droppedNote: null };
  } else {
    const jsonText = opts?.amdrJsonText ?? isJsonText(bytes);
    if (!jsonText) {
      target.echo(t("recover.refuse.unreadable", { path }), "error");
      return { ok: false, skipped: 0, audit: emptyAudit, droppedNote: null };
    }
    try {
      const {
        drawing: loaded,
        skipped: s,
        dropped,
        units,
      } = deserialize(JSON.parse(jsonText), target.drawing.id);
      skipped = s;
      const lost = describeDropped(dropped);
      droppedNote = lost || null;
      target.drawing.adoptFrom(loaded);
      if (opts?.updateUnits !== false) {
        useSettingsStore.getState().setUnits(units);
      }
    } catch (err) {
      target.echo(
        t("recover.refuse.readFailed", {
          path,
          error: err instanceof AmdrFormatError ? err.message : errorText(err),
        }),
        "error",
      );
      return { ok: false, skipped: 0, audit: emptyAudit, droppedNote: null };
    }
  }

  const audit = auditDrawing(target.drawing, true);
  target.drawing.filePath = null;
  target.drawing.displayName = fileLabel(path);
  return { ok: true, skipped, audit, droppedNote };
}

/**
 * RECOVER — open a damaged `.amdr`, `.bak`, `.dxf`, or `.dwg` file into a new
 * unsaved tab, running lenient deserialization followed by `AUDIT` repair.
 */
export const recoverCommand: CommandDef = {
  id: "file.recover",
  title: "Recover",
  aliases: ["recover"],

  async run(ctx) {
    const path = await pickFileToRead(
      t("recover.use.pickLabel"),
      "Drawings",
      ["amdr", "amsys", "bak", "dxf", "dwg"],
    );
    if (!path) return;

    const doc = newDocument(fileLabel(path));
    const target: Ctx = doc
      ? {
          drawing: doc.drawing,
          history: historyFor(doc.drawing),
          echo: doc.session.echo.bind(doc.session),
          nextId: () => doc.drawing.nextId(),
        }
      : {
          drawing: ctx.drawing,
          history: ctx.history,
          echo: ctx.echo,
          nextId: ctx.nextId,
        };

    let bytes: Uint8Array;
    try {
      bytes = await readFileBytes(path);
    } catch (err) {
      if (doc) {
        allowDiscard(doc.drawing.id);
        closeDocument(doc.drawing.id);
      }
      ctx.echo(t("recover.refuse.readFailed", { path, error: errorText(err) }), "error");
      return;
    }

    let amdrJsonText: string | null = null;
    const found = sniff(bytes, path);
    if (found.format === "amdr" || found.format === "unknown") {
      try {
        amdrJsonText = await amdrRead(path);
      } catch {
        amdrJsonText = null;
      }
    }

    const outcome = await recoverBytes(bytes, path, target, { amdrJsonText });
    if (!outcome.ok) {
      if (doc) {
        allowDiscard(doc.drawing.id);
        closeDocument(doc.drawing.id);
      }
      return;
    }

    if (doc) {
      historyFor(doc.drawing).clear();
    }
    if (outcome.droppedNote) {
      target.echo(
        t("file.echo.someDamaged", { path, lost: outcome.droppedNote }),
        "error",
      );
    }
    target.echo(
      t("recover.echo.done", {
        path,
        objects: tPlural("count.objects", target.drawing.totalCount),
        errors: outcome.audit.errorsFound,
        fixed: outcome.audit.errorsFixed,
        skipped: outcome.skipped,
      }),
      "info",
    );
  },
};
