import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { t } from "../../i18n/t";
import { bridgeAvailable } from "../../bridge/availability";

/**
 * MCPBRIDGE — the switch that lets an AI client drive Draft (`plan.md` Phase 6).
 *
 * ⚠⚠ **ONE FIELD, AND EMPTY MEANS OFF BY CONSTRUCTION.** A toggle beside a URL
 * would be two places holding one fact, and the two can disagree — the shape
 * this project keeps finding, and the one that matters most where the fact is
 * "may something outside drive this drawing". **Nothing dials anywhere until a
 * drafter types an endpoint**, and clearing it is how they stop it.
 *
 * ⚠ The bridge is started and stopped by the shell watching this setting, not
 * here: a command stays headless (`plan.md` Phase 6(b)) and a socket is not
 * something a command should own.
 */

/**
 * ⚠⚠ **LOOPBACK ONLY, AND THIS IS A DECISION RATHER THAN A VALIDATION.**
 *
 * Redline's bridge accepts any URL. Draft refuses anything but `127.0.0.1`,
 * `[::1]` or `localhost`, because the endpoint is where the drafter's GEOMETRY
 * goes once they approve a connection — and a remote host is `plan.md` 7.3's
 * question, not this one. **7.3 requires per-drawing consent for geometry
 * leaving the machine and defaults it to off; a bridge that could point at
 * `wss://example.com` would route around that ruling through a settings field.**
 *
 * ⚠ It is not a security boundary — see `connection.ts`'s threat model, which
 * says plainly that anything local can answer on the port. It is a refusal to
 * make the obvious mistake easy.
 */
export function bridgeUrlRefusal(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null; // empty is OFF, and off is always allowed
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return t("mcpBridge.validate.url");
  }
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    return t("mcpBridge.validate.url");
  }
  // ⚠ The HOSTNAME, not the href: `ws://127.0.0.1.example.com/` contains the
  // loopback address as a substring and is a remote host.
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]") {
    return t("mcpBridge.refuse.notLocal");
  }
  return null;
}

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: **a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself.** `ctx.echo(cond ? t(a) : t(b))` does NOT — that detector reads the
 * call's first token and cannot see into a ternary, which is deliberate
 * over-inclusiveness. I wrote the ternary and the inventory caught it.
 */
const bridgeMessage = (url: string): string =>
  url ? t("mcpBridge.echo.on", { url }) : t("mcpBridge.echo.off");

export const mcpBridgeCommand: CommandDef = {
  id: "settings.mcpbridge",
  title: "AI Bridge",
  aliases: ["mcpbridge", "aibridge", "bridge"],

  async run(ctx) {
    /**
     * ⛔ OFF on the web (decided 2026-09-23 — `bridge/availability.ts`). Refused
     * BEFORE the prompt, so a drafter is not asked for an endpoint that would be
     * stored and never dialled — a switch that reports success and turns nothing
     * on is the defect `useMcpBridge.ts` opens with.
     */
    if (!bridgeAvailable()) {
      ctx.echo(t("mcpBridge.refuse.web"), "error");
      return;
    }
    const store = useSettingsStore.getState();
    const current = store.drafting.mcpBridgeUrl;
    const res = await ctx.getString({
      prompt: t("mcpBridge.prompt.url", { current: current || t("mcpBridge.prompt.off") }),
      /**
       * ⚠⚠ **`Off` IS THE ONLY WAY TO TURN IT OFF, AND WITHOUT IT THERE WAS
       * NONE.** `defaultValue` is the current endpoint, and `submitText` TRIMS
       * before anything else — so a blank answer and a bare Enter both take the
       * default and re-set the endpoint that is already there. **"Empty means
       * off" was true of the stored field and unreachable from the prompt.**
       * Found by a test asserting a drafter could switch it off; the command
       * quietly could not.
       *
       * ⚠ A KEYWORD rather than a magic word, so it is typed vocabulary the
       * surface census can see and `[Off]` is rendered by the prompt line.
       * `snapColorCommand`'s `Reset` is the same shape.
       */
      keywords: ["Off"],
      defaultValue: current,
      validate: bridgeUrlRefusal,
    });
    if (res.kind === "cancelled") return;
    const url =
      res.kind === "keyword" ? (res.keyword === "Off" ? "" : res.keyword.trim()) : res.value.trim();
    useSettingsStore.getState().setDrafting({ mcpBridgeUrl: url });
    ctx.echo(bridgeMessage(url));
  },
};
