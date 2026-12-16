import { t } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/scene/solid";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import {
  draftSolidFaces,
  selectDraftSideFaces,
  selectShellFaces,
  shellSolidMesh,
} from "../../engine/scene/shellDraft";
import { resolveSelectedSubobject } from "./subobjectEdit";

const SHELL_TOPOLOGY_TOL = 0.05;

function parseOpenMode(raw: string): "top" | "bottom" | "none" {
  const norm = raw.trim().toLowerCase();
  if (norm === "bottom" || norm === "b") return "bottom";
  if (norm === "none" || norm === "n") return "none";
  return "top";
}

function parsePullAxis(raw: string): Point3 {
  const norm = raw.trim().toUpperCase();
  if (norm.startsWith("X")) return { x: 1, y: 0, z: 0 };
  if (norm.startsWith("Y")) return { x: 0, y: 1, z: 0 };
  return { x: 0, y: 0, z: 1 };
}

/** SHELL — hollow a 3D solid to a specified wall thickness, optionally removing faces. */
export const shellCommand: CommandDef = {
  id: "draw3d.shell",
  title: "Shell",
  aliases: ["shell", "solidshell"],

  async run(ctx) {
    const sub = resolveSelectedSubobject(ctx.drawing);
    const hasFaceSub = sub !== null && sub.ref.kind === "face";

    let solid: SolidEntity | undefined = hasFaceSub ? sub.solid : undefined;
    if (!solid) {
      const sel = await ctx.getSelection({
        prompt: t("shell.prompt.selectSolid"),
        useExisting: true,
      });
      if (sel.kind !== "selection") return;
      for (const id of sel.ids) {
        const e = ctx.drawing.get(id);
        if (e && e.type === "solid") {
          solid = e;
          break;
        }
      }
      if (!solid) {
        ctx.refuse(t("shell.refuse.needSolid"));
        return;
      }
    }

    const thickRes = await ctx.getValue({
      prompt: t("shell.prompt.thickness"),
      defaultValue: 1,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (thickRes.kind !== "value") return;

    let openIndices: number[];
    if (hasFaceSub && sub) {
      openIndices = [sub.ref.index];
    } else {
      const openRes = await ctx.getString({
        prompt: t("shell.prompt.openFace"),
        keywords: ["Top", "Bottom", "None"],
        defaultValue: "Top",
      });
      if (openRes.kind === "cancelled") return;
      const raw = openRes.kind === "keyword" ? openRes.keyword : openRes.value;
      const topo = solidTopology(solid, SHELL_TOPOLOGY_TOL);
      openIndices = selectShellFaces(topo, parseOpenMode(raw));
    }

    const res = shellSolidMesh(solid, thickRes.value, openIndices, SHELL_TOPOLOGY_TOL);
    if (!res.ok) {
      ctx.refuse(t("shell.refuse.failed", { why: res.reason }));
      return;
    }

    if (ctx.modify([solid], [res.solid], "Shell")) {
      if (hasFaceSub) setSubobjectSelection(null);
      ctx.echo(t("shell.echo.created", { thickness: fmtLen(thickRes.value) }));
    }
  },
};

/** DRAFTFACE — taper side or selected faces of a solid by a draft angle along a pull axis. */
export const draftFaceCommand: CommandDef = {
  id: "draw3d.draftface",
  title: "Draft Face",
  aliases: ["draftface", "taperface"],

  async run(ctx) {
    const sub = resolveSelectedSubobject(ctx.drawing);
    const hasFaceSub = sub !== null && sub.ref.kind === "face";

    let solid: SolidEntity | undefined = hasFaceSub ? sub.solid : undefined;
    if (!solid) {
      const sel = await ctx.getSelection({
        prompt: t("draftFace.prompt.selectSolid"),
        useExisting: true,
      });
      if (sel.kind !== "selection") return;
      for (const id of sel.ids) {
        const e = ctx.drawing.get(id);
        if (e && e.type === "solid") {
          solid = e;
          break;
        }
      }
      if (!solid) {
        ctx.refuse(t("draftFace.refuse.needSolid"));
        return;
      }
    }

    const axisRes = await ctx.getString({
      prompt: t("draftFace.prompt.pullAxis"),
      keywords: ["Z", "X", "Y"],
      defaultValue: "Z",
    });
    if (axisRes.kind === "cancelled") return;
    const rawAxis = axisRes.kind === "keyword" ? axisRes.keyword : axisRes.value;
    const pullDir = parsePullAxis(rawAxis);

    const angRes = await ctx.getValue({
      prompt: t("draftFace.prompt.angle"),
      defaultValue: 5,
      validate: (v) =>
        Number.isFinite(v) && v !== 0 && Math.abs(v) < 85
          ? null
          : t("draftFace.validate.angle"),
    });
    if (angRes.kind !== "value") return;

    const topo = solidTopology(solid, SHELL_TOPOLOGY_TOL);
    const faceIndices =
      hasFaceSub && sub ? [sub.ref.index] : selectDraftSideFaces(topo, pullDir);

    const angleRad = (angRes.value * Math.PI) / 180;
    const res = draftSolidFaces(solid, faceIndices, angleRad, pullDir, undefined, SHELL_TOPOLOGY_TOL);
    if (!res.ok) {
      ctx.refuse(t("draftFace.refuse.failed", { why: res.reason }));
      return;
    }

    if (ctx.modify([solid], [res.solid], "Draft face")) {
      if (hasFaceSub) setSubobjectSelection(null);
      ctx.echo(t("draftFace.echo.applied", { angle: String(angRes.value) }));
    }
  },
};
