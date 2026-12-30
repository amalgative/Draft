import { parseSiteContextInput } from "../../io/siteContextImport";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLayer } from "../../engine/scene/layer";
import { pickFileToRead, readTextFile } from "../../ipc/commands";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

const SITE_LAYERS: readonly (readonly [string, string])[] = [
  ["SITE_BUILDINGS", "#94a3b8"],
  ["SITE_ROADS", "#fbbf24"],
  ["SITE_PARCELS", "#4ade80"],
  ["SITE_TERRAIN", "#38bdf8"],
];

export const siteImportCommand: CommandDef = {
  id: "file.siteImport",
  title: "Import Site Context (GeoJSON / XYZ)",
  aliases: ["siteimport", "geojsonin", "osmin"],
  async run(ctx) {
    const picked = await pickFileToRead(
      t("cmd.file.siteImport.title"),
      "GeoJSON / XYZ",
      ["geojson", "json", "xyz", "csv", "txt"],
    ).catch(() => null);

    let raw = "";
    if (picked) {
      raw = await readTextFile(picked).catch(() => "");
    } else {
      const pasted = await ctx.getString({
        prompt: t("siteImport.prompt.input"),
      });
      if (pasted.kind !== "string" || !pasted.value.trim()) return;
      raw = pasted.value;
    }

    if (!raw.trim()) {
      ctx.refuse(t("siteImport.refuse.empty"));
      return;
    }

    let parsed: ReturnType<typeof parseSiteContextInput>;
    try {
      parsed = parseSiteContextInput(raw, () => ctx.drawing.nextId());
    } catch {
      ctx.refuse(t("siteImport.refuse.invalid"));
      return;
    }

    if (parsed.entities.length === 0) {
      ctx.refuse(t("siteImport.refuse.empty"));
      return;
    }

    for (const [id, color] of SITE_LAYERS) {
      if (!ctx.drawing.layer(id)) {
        ctx.drawing.addLayer(makeLayer(id, color));
      }
    }

    historyFor(ctx.drawing).execute(
      new AddEntitiesCommand(ctx.drawing, [...parsed.entities]),
    );

    ctx.echo(
      t("siteImport.echo.imported", {
        buildings: String(parsed.buildings),
        roads: String(parsed.roads),
        points: String(parsed.surveyPoints),
        count: String(parsed.entities.length),
      }),
    );
  },
};
