import { bus } from "../../ipc/bus";
import { amdrRead, pickFileToRead, readFileBytes } from "../../ipc/commands";
import { deserialize } from "../../io/amdr";
import { Drawing } from "../../engine/scene/drawing";
import { isBinaryDxf, decodeTextDxf } from "../../io/dxfBinary";
import {
  DESIGN_CENTER_KINDS,
  importDesignCenterItem,
  listDesignCenterItems,
  type DesignCenterKind,
} from "../../io/designCenter";
import { documents, documentLabel } from "../../state/documents";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

const KIND_KEYWORDS = [
  "Blocks",
  "Layers",
  "TextStyles",
  "DimStyles",
  "TableStyles",
  "Materials",
  "Layouts",
] as const;

const KEYWORD_TO_KIND: Readonly<Record<(typeof KIND_KEYWORDS)[number], DesignCenterKind>> = {
  Blocks: "blocks",
  Layers: "layers",
  TextStyles: "textStyles",
  DimStyles: "dimStyles",
  TableStyles: "tableStyles",
  Materials: "materials",
  Layouts: "layouts",
};

/**
 * Load a `.amdr` or `.dxf` file into an offscreen temporary Drawing for
 * DesignCenter browsing and import.
 */
export async function loadDesignCenterDrawingFromFile(path: string): Promise<Drawing | null> {
  const lower = path.toLowerCase();
  if (lower.endsWith(".dxf")) {
    const bytes = await readFileBytes(path);
    if (isBinaryDxf(bytes)) return null;
    const decoded = decodeTextDxf(bytes);
    if ("refused" in decoded) return null;
    const temp = new Drawing(`dc-file-${Date.now()}`, path);
    const { importDxf } = await import("../../io/dxfImport");
    const res = importDxf(decoded.text, () => temp.nextId());
    for (const l of res.layers) temp.addLayer(l);
    for (const ts of res.textStyles) temp.addTextStyle(ts);
    for (const ds of res.dimStyles) temp.addDimStyle(ds);
    for (const m of res.materials) temp.setMaterial(m);
    for (const b of res.blocks) temp.setBlock(b);
    for (const e of res.entities) temp.add(e);
    return temp;
  }

  let json: string | null = null;
  try {
    json = await amdrRead(path);
  } catch {
    json = null;
  }
  if (!json) {
    try {
      const bytes = await readFileBytes(path);
      const raw = new TextDecoder().decode(bytes).trimStart();
      if (raw.startsWith("{")) json = raw;
    } catch {
      return null;
    }
  }
  if (!json) return null;
  const { drawing } = deserialize(JSON.parse(json), `dc-file-${Date.now()}`);
  return drawing;
}

/**
 * DESIGNCENTER — browse and import blocks, layers, styles, materials, and
 * layouts from open drawings or external `.amdr`/`.dxf` files.
 */
export const designCenterCommand: CommandDef = {
  id: "block.designcenter",
  title: "DesignCenter",
  aliases: ["designcenter", "adcenter", "adc"],

  async run(ctx) {
    if (bus.hasListeners("designcenter:open")) {
      bus.emit("designcenter:open", { targetDrawingId: ctx.drawing.id });
      return;
    }

    // Command-line fallback when UI shell is absent (tests / headless).
    const others = documents()
      .map((d) => d.drawing)
      .filter((d) => d.id !== ctx.drawing.id);

    let source: Drawing | null = null;
    if (others.length > 0) {
      const pick = await ctx.getString({
        prompt: t("dc.prompt.sourceOpenOrFile", {
          names: others.map((d) => documentLabel(d)).join(", "),
        }),
        defaultValue: "",
      });
      if (pick.kind === "cancelled") return;
      const trimmed = (pick.kind === "string" ? pick.value : pick.keyword).trim();
      if (trimmed !== "") {
        source =
          others.find((d) => documentLabel(d).toLowerCase() === trimmed.toLowerCase()) ?? null;
      }
    }

    if (!source) {
      const path = await pickFileToRead(
        t("dc.use.pickSource"),
        "Drawings",
        ["amdr", "amsys", "dxf"],
      );
      if (!path) return;
      source = await loadDesignCenterDrawingFromFile(path);
      if (!source) {
        ctx.echo(t("dc.refuse.unreadableFile", { path }), "error");
        return;
      }
    }

    const cat = await ctx.getValue({
      prompt: t("dc.prompt.category"),
      keywords: [...KIND_KEYWORDS],
    });
    if (cat.kind === "cancelled") return;
    const kw =
      cat.kind === "keyword"
        ? (cat.keyword as (typeof KIND_KEYWORDS)[number])
        : KIND_KEYWORDS[cat.value - 1];
    if (!kw) return;
    const kind: DesignCenterKind = KEYWORD_TO_KIND[kw] ?? DESIGN_CENTER_KINDS[0];

    const items = listDesignCenterItems(source, kind);
    if (items.length === 0) {
      ctx.echo(t("dc.echo.emptyCategory", { category: kw }), "info");
      return;
    }

    ctx.echo(
      t("dc.echo.available", {
        category: kw,
        names: items.map((i) => i.name).join(", "),
      }),
      "info",
    );

    const chosen = await ctx.getString({
      prompt: t("dc.prompt.itemName"),
    });
    if (chosen.kind === "cancelled") return;
    const rawChosen = chosen.kind === "string" ? chosen.value : chosen.keyword;
    const targetName = rawChosen.trim().toLowerCase();
    const match = items.find((i) => i.name.toLowerCase() === targetName);
    if (!match) {
      ctx.echo(t("dc.refuse.itemNotFound", { name: rawChosen.trim() }), "error");
      return;
    }

    const res = importDesignCenterItem(ctx.drawing, source, kind, match.id, {
      history: ctx.history,
    });
    if (res.imported) {
      ctx.echo(t("dc.echo.imported", { name: res.name, category: kw }), "info");
    } else {
      ctx.echo(
        t("dc.echo.skipped", { name: res.name, reason: res.reason ?? t("dc.reason.alreadyExists") }),
        "info",
      );
    }
  },
};
