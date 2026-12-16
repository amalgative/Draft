import { t } from "../../i18n/t";
import { ASSISTANT_PROVIDERS, providerById, type ProviderId } from "../../assistant/providers";
import { hasKey } from "../../assistant/keyStore";
import { askIoFor } from "../../assistant/askIo";
import { detectLocalRunner, type LocalDetection } from "../../assistant/localRunner";
import { bus } from "../../ipc/bus";
import { assistantStatus, type AssistantStatus } from "../../assistant/panelState";
import { getChosenProvider } from "../../assistant/providerChoice";
import { summarizeDrawingContext } from "../../assistant/drawingContext";
import { recordQuestion } from "../../assistant/askThread";
import type { CommandDef } from "../types";

/**
 * ASSISTANT — what §7.3 can and cannot do for this drawing, right now.
 *
 * ⚠⚠ **THIS IS NOT THE PANEL, AND SAYING SO IS THE POINT.** `plan.md` 7.3 wants
 * a panel that PROPOSES. **Nothing can propose yet — every provider row is
 * `built: false`** — and a panel whose only content is *"not built"* is the
 * shape this project keeps paying for: **a surface that reports a feature.**
 *
 * ⚠ What IS true today is worth a drafter's time: *is a local model running, do
 * I have a key, has this drawing been approved.* **The ruling was that the
 * assistant EXPLAINS rather than fails when it cannot answer** — this is that
 * explanation, on the surface that already exists, and it is honest about being
 * the smaller thing.
 */

/**
 * ⚠ A `…Message` helper per branch: `echoInventory` reads a call's first token,
 * so a `switch` returning `t(...)` is fine and a ternary inside `ctx.echo` is
 * not. Every arm is a distinct key, including the two READY ones — a single
 * string with an optional `{model}` is the same defect wearing a parameter.
 */
export function statusMessage(s: AssistantStatus): string {
  switch (s.kind) {
    case "not-built":
      return t("assistant.status.notBuilt", { provider: s.provider });
    case "no-local-runner":
      return t("providers.local.refuse.notRunning");
    case "local-empty":
      return t("providers.local.refuse.noModel", { url: s.url });
    case "needs-key":
      return t("assistant.status.needsKey", { provider: s.provider });
    case "needs-consent":
      /**
       * ⚠⚠ **NO `{provider}`, and `placeholdersAgree` caught me passing one.**
       * §7.3's consent is per DRAWING — one approval covers the file whatever
       * provider asks — so the sentence is about the drawing and naming a
       * provider would imply an approval narrower than the one being given.
       */
      return t("assistant.status.needsConsent");
    case "ready":
      return s.model === null
        ? t("assistant.status.ready", { provider: s.provider })
        : t("assistant.status.readyModel", { provider: s.provider, model: s.model });
  }
}

/**
 * ⚠⚠ **The real `fetch`, and the only outbound call this command makes — to
 * `127.0.0.1`.** `localRunner` gates every endpoint as loopback, so this cannot
 * reach off the machine even though nothing has consented to anything.
 */
const browserFetch = (url: string, init?: { signal?: AbortSignal }) =>
  fetch(url, init) as unknown as Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** What the command reports, separated from HOW it is reported. ⚠ Testable without a session. */
export async function assistantReport(
  provider: ProviderId,
  _drawingId: string,
  detect: () => Promise<LocalDetection> = () => detectLocalRunner(browserFetch),
  drawingConsented = false,
): Promise<AssistantStatus> {
  const p = providerById(provider);
  /**
   * ⚠ The probe runs ONLY for a provider that stays on the machine. Probing
   * three localhost ports to describe a cloud provider is work nobody asked for,
   * and it would make an unrelated status take a second to appear.
   */
  const local = p && !p.leavesTheMachine ? await detect() : null;
  return assistantStatus({
    provider,
    local,
    hasKey: hasKey(provider),
    drawingConsented,
  });
}

/**
 * ⚠ `"error"` for anything a drafter must act on, `"info"` for ready.
 *
 * ⚠⚠ Extracted rather than written as a ternary inside `ctx.echo(...)`: that
 * call's first argument is already a `…Message` helper, and putting a second
 * expression in the same call is how the next reader learns the wrong pattern.
 */
const echoKindOf = (s: AssistantStatus): "info" | "error" =>
  s.kind === "ready" ? "info" : "error";

export const assistantCommand: CommandDef = {
  id: "settings.assistant",
  title: "Assistant",
  aliases: ["assistant", "ai"],

  async run(ctx) {
    // ⚠ Every provider is reported, not just the chosen one: a drafter asking
    // "can Draft help me" wants to know which of the four could, and a single
    // line about the default answers a narrower question than they asked.
    /**
     * ⚠⚠ **IDENTICAL SENTENCES ARE SAID ONCE.** The consent line is about the
     * DRAWING, so three cloud providers produce the same sentence three times —
     * **and a drafter reading it three times learns nothing the first did not
     * tell them, while the repetition suggests three separate problems.**
     * Anything naming its provider differs and is not collapsed.
     */
    const said = new Set<string>();
    const consented = ctx.drawing.aiCloudConsent;
    for (const p of ASSISTANT_PROVIDERS) {
      const s = await assistantReport(p.id, ctx.drawing.id, undefined, consented);
      const fact = JSON.stringify(s);
      if (said.has(fact)) continue;
      said.add(fact);
      ctx.echo(statusMessage(s), echoKindOf(s));
    }

    const chosen = getChosenProvider();
    const chosenDef = providerById(chosen);
    const local = chosenDef && !chosenDef.leavesTheMachine
      ? await detectLocalRunner(browserFetch)
      : null;
    const status = await assistantReport(chosen, ctx.drawing.id, async () => local, consented);
    if (status.kind !== "ready") return;

    const asked = await ctx.getString({ prompt: t("assistant.prompt.question"), defaultValue: "" });
    if (asked.kind !== "string" || !asked.value.trim()) return;
    recordQuestion(ctx.drawing, asked.value.trim(), true);

    ctx.echo(t("assistant.echo.asking", { provider: chosen }));
    if (!chosenDef?.ask) return;

    const answer = await chosenDef.ask(
      asked.value.trim(),
      askIoFor(chosen, {
        runner: local,
        model: status.model,
        fetch: browserFetch,
        drawingContext: summarizeDrawingContext(ctx.drawing),
      }),
    );
    if (!answer.ok) {
      ctx.echo(t("assistant.refuse.ask", { provider: chosen, reason: answer.refusal }), "error");
      return;
    }

    /**
     * ⚠⚠ **THE MODEL'S OWN WORDS, FRAMED AS THE MODEL'S.** This is text Draft
     * did not write, in whatever language the model chose — **an unframed line
     * would read as Draft speaking**, and the census's exemption for the system
     * prompt holds only because nothing the model emits reaches a drafter's eye.
     * This is the first thing that does, so it says whose it is.
     */
    if (answer.proposal.note) {
      ctx.echo(t("assistant.echo.note", { provider: chosen, note: answer.proposal.note }));
    }

    /**
     * ⚠⚠ **HANDED OFF, NOT RUN HERE.** `ASSISTANT` is itself a running command
     * and holds the session — feeding the proposal's first step now would answer
     * this command's own prompt with it. `macroReplay.ts` records the same
     * finding, and `CommandContext` hands out no session precisely so that this
     * has to be deliberate.
     */
    bus.emit("assistant:propose", { provider: chosen, proposal: answer.proposal });
  },
};
