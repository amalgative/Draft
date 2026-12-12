import { t } from "../../i18n/t";
import { ASSISTANT_PROVIDERS, providerById, type ProviderId } from "../../assistant/providers";
import { hasKey } from "../../assistant/keyStore";
import { askIoFor } from "../../assistant/askIo";
import { detectLocalRunner, type LocalDetection } from "../../assistant/localRunner";
import { bus } from "../../ipc/bus";
import { assistantStatus, defaultProvider, type AssistantStatus } from "../../assistant/panelState";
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
  /**
   * ⚠ Unused TODAY and kept deliberately: §7.3's consent is a field in the
   * `.amdr`, so the moment it lands this is the drawing whose field is read.
   * **Dropping the parameter would make its return a signature change rather
   * than a body change**, and the call sites would have to be found again.
   */
  _drawingId: string,
  detect: () => Promise<LocalDetection> = () => detectLocalRunner(browserFetch),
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
    /**
     * ⚠⚠ **ALWAYS FALSE, BECAUSE THE ASSISTANT'S CONSENT IS NOT BUILT.**
     * §7.3 puts it INSIDE the `.amdr` — the confidentiality belongs to the
     * drawing rather than to the machine — which is a different store from
     * the bridge's per-connection one and from the plugins' per-hash one.
     *
     * ⚠ **Reading the bridge's store here would be a plausible lie**: it would
     * answer for a *connection*, and a drafter who approved an AI client would
     * silently have approved the assistant too. **`not-built` short-circuits
     * before this can matter, so today it is unreachable rather than wrong —
     * and it becomes right the day the field lands.**
     */
    drawingConsented: false,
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
    for (const p of ASSISTANT_PROVIDERS) {
      const s = await assistantReport(p.id, ctx.drawing.id);
      /**
       * ⚠⚠ **De-duplicated on the STATUS, not on the rendered sentence** — and
       * that is better as well as necessary. Two statuses render the same
       * sentence only when they are the same fact (`needs-consent` carries no
       * fields, so all three cloud rows produce it identically), and **keying on
       * the fact survives a translation where two sentences happened to
       * coincide.**
       *
       * ⚠ It is also what lets the echo call the `…Message` helper directly:
       * `echoInventory` reads a call's first token, so `ctx.echo(line, …)` — a
       * plain variable — keeps this file on the unkeyed list however keyed the
       * string is. **The documented escape is the helper AT the call site**, and
       * holding the sentence in a variable to de-duplicate it defeated it.
       */
      const fact = JSON.stringify(s);
      if (said.has(fact)) continue;
      said.add(fact);
      ctx.echo(statusMessage(s), echoKindOf(s));
    }

    /**
     * ⚠ The default provider, and only if it is READY. Every other state has
     * just been echoed with what to do about it — **asking a question of a
     * provider that cannot answer would put a second, vaguer refusal on top of
     * a specific one.**
     */
    const chosen = defaultProvider();
    const local = await detectLocalRunner(browserFetch);
    const status = await assistantReport(chosen, ctx.drawing.id, async () => local);
    if (status.kind !== "ready") return;

    const asked = await ctx.getString({ prompt: t("assistant.prompt.question"), defaultValue: "" });
    if (asked.kind !== "string" || !asked.value.trim()) return;
    /**
     * ⚠ Into the panel's conversation, HERE rather than at each door: typed at
     * this prompt, typed after a backtick, or typed into the panel, every
     * question that is actually asked passes this line (`askThread.ts`).
     */
    recordQuestion(ctx.drawing, asked.value.trim(), true);

    ctx.echo(t("assistant.echo.asking", { provider: chosen }));
    const provider = providerById(chosen);
    // ⚠ `isBuilt` already held for `ready`, so this is a type narrowing rather
    // than a second check — but an unbuilt row reaching here would be a silent
    // no-op, and silence is the one answer this command must not give.
    if (!provider?.ask) return;

    /**
     * ⛔⛔ **THIS CALL USED TO WRITE `key: null` UNCONDITIONALLY**, and it was
     * the only place in the app that built an `AskIo`. `AIKEY` stored a key,
     * `hasKey` reported it, the panel said so — **and the value reached no
     * request.** *A producer is not a consumer.* It was invisible because no row
     * that wanted a key was built; the day one was, it would have failed as
     * `bad-key` against a key the drafter had entered correctly.
     *
     * ⚠ The fix is `askIoFor`, which reads the store on the far side of
     * `keyStore.test.ts`'s gate — this file must not import `keyFor`, and it
     * does not. **There is no `key:` in this file at all now**, which is what
     * `assistant.test.ts` asserts rather than asserting the call is right.
     */
    const answer = await provider.ask(
      asked.value.trim(),
      askIoFor(chosen, { runner: local, model: status.model, fetch: browserFetch }),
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
