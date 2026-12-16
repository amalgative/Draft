import { t, tPlural } from "../../i18n/t";
import type { Entity, TextEntity } from "../../engine/scene/entity";
import { fontFor } from "../../ipc/commands";
import type { CommandContext, CommandDef } from "../types";

export const textOutlineCommand: CommandDef = {
  id: "cam.textoutline",
  title: "Text to Outlines",
  aliases: ["txtoutline", "textoutline", "txtexp"],

  async run(ctx: CommandContext) {
    const sel = await ctx.getSelection({ prompt: t("cam.textOutline.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const texts = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is TextEntity => e !== undefined && e.type === "text");

    if (texts.length === 0) {
      ctx.refuse(t("cam.textOutline.refuse.needText"));
      return;
    }

    const { textEntityToOutlines } = await import("../../engine/cam/textOutlines");
    const fontCache = new Map<string, Uint8Array | null>();
    const outlines: Entity[] = [];

    for (const txt of texts) {
      const style = ctx.drawing.textStyle(txt.styleId);
      const family = style?.font || "Arial";
      const bold = !!style?.bold;
      const italic = !!style?.italic;
      const cacheKey = [family, bold ? 1 : 0, italic ? 1 : 0].join("|");
      let fontBytes = fontCache.get(cacheKey);
      if (fontBytes === undefined) {
        try {
          const match = await fontFor(family, bold, italic);
          fontBytes = match?.bytes ?? null;
        } catch {
          fontBytes = null;
        }
        fontCache.set(cacheKey, fontBytes);
      }

      const res = textEntityToOutlines(txt, {
        nextId: () => ctx.nextId(),
        fontBytes,
        widthFactor: style?.widthFactor ?? 1,
        obliqueDeg: style?.obliqueAngle ?? 0,
      });
      outlines.push(...res.polylines);
    }

    if (outlines.length > 0) {
      ctx.commit(outlines, "TXTOUTLINE", "placed");
    }
    ctx.erase(texts.map((e) => e.id));
    ctx.echo(
      tPlural("cam.textOutline.echo.converted", texts.length, {
        paths: tPlural("count.outlinePolylines", outlines.length),
      }),
    );
  },
};
