import { t, tPlural } from "../../i18n/t";
import {
  accessRecord,
  approveDrawing,
  drawingApproved,
  revokeDrawing,
} from "../../bridge/geometry";
import { liveConnectionId } from "../../bridge/socket";
import {
  pluginApprovals,
  revokePlugin,
  type PluginApproval,
} from "../../plugins/pluginConsent";
import { consentPersistFailed } from "../../plugins/pluginConsentStore";
import type { CommandDef } from "../types";

/**
 * AIACCESS — may this client read this drawing, and what has it read.
 *
 * ⚠⚠ **ONE command for both, because they are one question asked at two
 * moments.** A drafter who granted access is the person who will later want to
 * know what was taken, and they will look where they granted it. **A record
 * behind a second name they have to know about is how an observability promise
 * stays unread.**
 *
 * ⚠⚠ **AND THIS WAS THE MISSING HALF OF A BARGAIN.** `PHASE6_GEOMETRY_PAYLOAD.md` (removed 2026-10-27; in git history)
 * argued that a bridge's reach need not be restricted BECAUSE the drafter would
 * be able to see what was read. Until this command existed, `approveDrawing`,
 * `revokeDrawing` and `accessRecord` had **no caller anywhere in the app**: the
 * consent gate refused every read, nothing could ever approve one, and the
 * record that justified the reach was unreachable. **An argument used to justify
 * a design, whose own precondition was never built.**
 */

/**
 * ⚠ A `…Message` helper: the echo inventory cannot see into a ternary.
 *
 * ⚠⚠ **Three states, not two.** With no client connected, *"not allowed"*
 * describes a client that is not there — which reads as the gate refusing
 * something rather than as an absent client, and would have looked like a bug.
 */
const stateMessage = (client: string | null, allowed: boolean): string => {
  if (!client) return t("aiAccess.state.noClient");
  return allowed ? t("aiAccess.state.allowed") : t("aiAccess.state.notAllowed");
};

/**
 * One line of the record.
 *
 * ⚠ `…Message` for the echo inventory, which reads a call's first token: a
 * `recordLine(` would have been unkeyed to it even though every branch is a
 * `t()`. The suffix is the documented way to say the helper resolves the
 * catalogue itself.
 *
 * ⚠ `summary` gets its own sentence because it returns no objects — a count of
 * nothing beside "0 of 0" would describe the one call that read the whole
 * drawing as the emptiest thing in the list.
 */
export function recordLineMessage(a: {
  at: number;
  call: string;
  returned: number;
  requested: number;
}): string {
  const when = new Date(a.at).toLocaleTimeString();
  return a.call === "summary"
    ? t("aiAccess.record.summaryLine", { when })
    : t("aiAccess.record.line", {
        when,
        call: a.call,
        returned: a.returned,
        requested: a.requested,
      });
}

/**
 * One source line for a plugin.
 *
 * ⚠⚠ **A `…Message` helper rather than a ternary inside `ctx.echo(...)`.**
 * `echoInventory` reads a CALL FORM — `t(`, `tPlural(` or a `…Message(` helper
 * immediately inside the parenthesis — so an echo whose argument is a ternary
 * reads as unkeyed however keyed both branches are. **The recorded ruling is to
 * fix it at the source rather than widen the detector**, and this is the third
 * time this shape has been written in this repo.
 *
 * ⚠ An approval whose file is gone is still listed, and says so: an approval
 * nobody can see is one nobody can revoke.
 */
export const sourceLineMessage = (p: PluginApproval): string =>
  p.loaded
    ? t("aiAccess.source.plugin", { plugin: p.pluginId })
    : t("aiAccess.plugin.missing", { plugin: p.pluginId });

export const aiAccessCommand: CommandDef = {
  id: "settings.aiaccess",
  title: "AI Access",
  aliases: ["aiaccess", "bridgeaccess"],

  async run(ctx) {
    /**
     * ⚠ The CONNECTED endpoint, never the configured one. Granting access to an
     * endpoint that is set but not connected would record consent for a client
     * that is not there, and the drafter would have approved nothing they could
     * see.
     */
    const client = liveConnectionId();
    /**
     * ⚠⚠ **PLUGINS OPEN THIS COMMAND TOO, and until they did it refused
     * outright whenever no client was connected.** A drafter with approvals on
     * disk and no bridge running could not reach the one surface that answers
     * *"what has read this drawing"* — **their only route to withdraw a plugin
     * was a socket they were not using.** The record is unreachable exactly when
     * it is the only thing that matters.
     */
    const plugins = pluginApprovals();
    const drawing = ctx.drawing;
    if (!drawing) {
      // ⚠ Per DRAWING, not once for Draft — the thing a drafter will assume
      // wrong, corrected in the refusal rather than in documentation.
      ctx.echo(t("aiAccess.refuse.noDrawing"), "error");
      return;
    }
    if (!client && plugins.length === 0) {
      // ⚠ NOT `refuse.noBridge`, which tells them to set an endpoint — wrong
      // advice for someone who only wanted to withdraw a plugin. That string
      // stays correct for a caller that genuinely needs a bridge.
      ctx.echo(t("aiAccess.refuse.nothing"), "error");
      return;
    }

    /**
     * ⚠⚠ **FIRST, because it changes what everything below means.** A save that
     * failed after a REVOKE leaves the old approval on disk: the plugin the
     * drafter just cut off returns at the next launch. **A list they are about
     * to act on must not be read as durable when it is not.**
     */
    if (consentPersistFailed()) ctx.echo(t("aiAccess.persist.failed"), "error");

    /**
     * ⚠ A client and a plugin are DIFFERENT FACTS about where a drawing went,
     * and the list says which. "Read by an AI client" and "read by a plugin you
     * installed" are not the same sentence and must not share one.
     */
    if (client) ctx.echo(t("aiAccess.source.client", { url: client }));
    for (const p of plugins) ctx.echo(sourceLineMessage(p));

    const allowed = client !== null && drawingApproved(client, drawing.id);
    const keywords = [
      ...(client ? ["Allow", "Revoke", "Record"] : []),
      ...(plugins.length ? ["Withdraw"] : []),
    ];
    const res = await ctx.getString({
      prompt: t("aiAccess.prompt.action", { state: stateMessage(client, allowed) }),
      keywords,
      defaultValue: "",
    });
    if (res.kind === "cancelled") return;
    const choice = res.kind === "keyword" ? res.keyword : res.value.trim();

    if (choice === "Withdraw") {
      const pick = await ctx.getString({
        prompt: t("aiAccess.prompt.withdraw"),
        // ⚠ The ids themselves, so the usual prefix matching picks one and a
        // drafter never has to type a name they cannot see.
        keywords: plugins.map((p) => p.pluginId),
        defaultValue: "",
      });
      if (pick.kind === "cancelled") return;
      const wanted = pick.kind === "keyword" ? pick.keyword : pick.value.trim();
      if (!plugins.some((p) => p.pluginId === wanted)) {
        // ⚠ Named rather than ignored. A withdrawal that silently did nothing is
        // the worst possible answer to this particular question.
        ctx.echo(t("aiAccess.refuse.noSuchPlugin", { plugin: wanted }), "error");
        return;
      }
      revokePlugin(wanted);
      // ⚠ And that revoking is not RECALL, here as for a client.
      ctx.echo(t("plugins.consent.echo.revoked", { plugin: wanted }));
      return;
    }

    // ⚠ Everything below is the CLIENT's, and unreachable without one because
    // its keywords are not offered. Guarded anyway: a typed word reaches here.
    if (!client) return;

    if (choice === "Allow") {
      approveDrawing(client, drawing.id);
      // ⚠ "It can read ALL of it" — the tiers control cost, not reach, and the
      // moment of approving is the only place that can say so honestly.
      ctx.echo(t("aiAccess.echo.allowed", { client }));
      return;
    }
    if (choice === "Revoke") {
      revokeDrawing(client, drawing.id);
      // ⚠ And that revoking is not RECALL. A drafter who revokes believing
      // otherwise has decided on a false premise.
      ctx.echo(t("aiAccess.echo.revoked", { client }));
      return;
    }

    const mine = accessRecord().filter(
      (a) => a.connectionId === client && a.drawingId === drawing.id,
    );
    if (!mine.length) {
      ctx.echo(t("aiAccess.record.none", { client }));
      return;
    }
    for (const a of mine) ctx.echo(recordLineMessage(a));
    ctx.echo(tPlural("aiAccess.record.total", mine.length));
  },
};
