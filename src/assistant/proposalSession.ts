import { t } from "../i18n/t";
import { BridgeDriver } from "../bridge/driver";
import type { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import type { ProviderId } from "./providers";
import type { Proposal } from "./proposal";
import { runProposal } from "./runProposal";

/**
 * The join: a proposal arrives, runs, and the drafter keeps or discards it.
 *
 * ⚠⚠ **THIS CANNOT LIVE INSIDE THE `ASSISTANT` COMMAND, and the reason is
 * `macroReplay.ts`'s.** *"The command doing the replaying is ITSELF a running
 * command"* — `ASSISTANT` holds the session while it asks its question, so
 * running a proposal from inside it would answer its own prompt with the first
 * command. **It is handed off through the bus and lands on an idle session**,
 * exactly as `MACRO Run` does.
 *
 * ⚠ `CommandContext` is deliberately narrow and hands out no session, which is
 * why the handoff exists at all rather than being a convenience.
 */

/**
 * What to say once the rejection has been attempted.
 *
 * ⚠ A `…Message` helper rather than a ternary inside `session.echo(...)`:
 * `echoInventory` reads a call's first token, so a ternary argument is unkeyed
 * however keyed both branches are. The ruling is to fix it at the source.
 *
 * ⚠⚠ **The parameter is the RESULT of `reject()`, so the value cannot be
 * dropped.** A drafter told *"discarded"* over a drawing that was not is the
 * failure this whole slice exists to prevent, and the alarm's own wording tells
 * them not to save.
 */
const rejectionMessage = (restored: boolean): string =>
  restored ? t("assistant.echo.rejected") : t("assistant.refuse.notRestored");

/**
 * The id `acceptAsk` runs under, and the ONE place it is spelled.
 *
 * ⚠⚠ **A second reader appeared the moment §7.3 got a panel**, and this is the
 * shape that goes wrong when it does: the panel has to recognise *"the accept
 * prompt is up"* to know whether its buttons may do anything, and recognising
 * it by a string written out a second time is how the two come to disagree
 * silently — the panel's buttons would simply stop appearing, with no failure
 * anywhere.
 */
const acceptId = (provider: ProviderId): string => `assistant.${provider}.__accept`;

/**
 * The keywords the accept prompt ACCEPTS — canonical, and never translated.
 *
 * ⚠⚠ **These are typed, so they are the API** — the same split `commandTitle.ts`
 * holds for a command's name against its title, arriving one level down. **A
 * panel BUTTON is labelled `assistant.button.keep`, which translates, and
 * submits `ACCEPT_KEYWORD`, which does not.** Labelling a button "Yes" would put
 * an untranslated word on a control; submitting "Keep" would send the parser a
 * word it does not know.
 *
 * ⚠ Exported so the panel submits the string this prompt actually offers rather
 * than a copy of it. `proposalSession.test.ts` asserts the two still agree, by
 * reading the keywords off the pending prompt at the moment it is up.
 */
export const ACCEPT_KEYWORD = "Yes";
export const REJECT_KEYWORD = "No";

/**
 * Whether the session is parked on an assistant's accept prompt right now.
 *
 * ⚠⚠ **THE PANEL'S BUTTONS ARE GATED ON THIS, and the hazard is `acceptAsk`'s
 * own, arriving through the mouse.** That function refuses to REGISTER its def
 * because *"a drafter could type it out of nowhere and accept a proposal that
 * was never made"*. **A button that is always live is the same door**: it would
 * submit `Yes` into whatever prompt happened to be up — a point prompt mid-LINE
 * takes it as text and the drafter never asked for either thing.
 *
 * ⚠ It reads `pendingPrompt`, whose own comment names Phase 7.3 as the reason it
 * exists: *"a DRIVER — a keybinding resolver, a bridge, the in-app assistant"*
 * has to be able to ask what is being waited on rather than assume.
 */
export function isAwaitingAccept(pending: { command: string | null } | null): boolean {
  const id = pending?.command;
  return id !== null && id !== undefined && /^assistant\..+\.__accept$/.test(id);
}

/**
 * Answer the accept prompt on the drafter's behalf — what a panel BUTTON does.
 *
 * ⚠⚠ **THE GATE IS HERE RATHER THAN IN THE BUTTON, and that is the point.** A
 * component can only be trusted to check something a test can watch it check,
 * and this app has no DOM in its suite; a guard living inside `AssistantPanel`
 * would be unreachable and would be asserted about by reading its source.
 * **Here it is an ordinary function against a real session.**
 *
 * ⚠ It is not a resolve. It submits the keyword into the prompt `startProposal`
 * is already parked on, exactly as typing it does — so `run.ran.reject()` still
 * runs, `assistant.refuse.notRestored` still fires when the drawing does not
 * come back, and `submitText` echoes the answer as `"input"` so a click leaves
 * the same transcript a keystroke does.
 *
 * ⚠⚠ **Refuses when the session is not on an accept prompt**, which is
 * `acceptAsk`'s own reasoning arriving through the mouse: it declines to
 * register its def because *"a drafter could type it out of nowhere and accept a
 * proposal that was never made"*. **Submitting blind would type `Yes` into
 * whatever question was up — a point prompt mid-LINE takes it as text and draws
 * to a place nobody chose.**
 *
 * @returns whether the answer was delivered.
 */
export function answerAccept(session: CommandSession, keyword: string): boolean {
  if (!isAwaitingAccept(session.pendingPrompt)) return false;
  session.submitText(keyword);
  return true;
}

/**
 * Ask the drafter to keep or discard what just ran.
 *
 * ⚠⚠ **An UNREGISTERED `CommandDef`, for `pluginConsentAsk`'s reason**: it needs
 * the prompt machinery — the command line, the keywords, Escape — and reaching
 * it any other way would be a second prompt surface. **Registered, a drafter
 * could type it out of nowhere and accept a proposal that was never made.**
 */
function acceptAsk(
  provider: ProviderId,
  steps: number,
  onAnswer: (keep: boolean) => void,
): CommandDef {
  return {
    id: acceptId(provider),
    title: t("assistant.accept.title"),
    aliases: [],
    async run(ctx) {
      const res = await ctx.getValue({
        prompt: t("assistant.prompt.accept", { steps }),
        keywords: [ACCEPT_KEYWORD, REJECT_KEYWORD],
      });
      /**
       * ⚠⚠ **CANCELLED IS REJECT, not accept.** Escape must never keep an edit
       * the drafter did not ask for — **and this is the opposite default from
       * the consent prompt only in appearance: both resolve to "no change from
       * what the drafter chose", which for an applied proposal means undoing
       * it.**
       */
      onAnswer(res.kind === "keyword" && res.keyword === ACCEPT_KEYWORD);
    },
  };
}

/**
 * Run a proposal on an idle session and settle it.
 *
 * ⚠ Never throws: every outcome is an echo. A model's suggestion failing is an
 * ordinary Tuesday and must not take a command line down.
 */
export async function startProposal(
  session: CommandSession,
  provider: ProviderId,
  proposal: Proposal,
): Promise<void> {
  /**
   * ⛔⛔ **SETTLE FIRST — the hand-off arrived while `ASSISTANT` still held the
   * session, and every proposal was refused.** `assistant:propose` is emitted
   * from the command's last line and the bus is synchronous, so this ran BEFORE
   * the command returned: `BridgeDriver.run` found the session not idle, refused
   * the first step as `busy`, and the drafter read *"Draft would not run that
   * (command-refused)"* for a proposal nothing had looked at. Every test of this
   * file starts it on an idle session, which is why none saw it; found
   * 2026-10-31 by the first test that went through the real command
   * (`commands/askPrefix.test.tsx`).
   *
   * ⚠ One macrotask, `macroReplay.ts`'s `settle` for `macroReplay.ts`'s reason:
   * the command that emitted this has not returned yet.
   */
  await new Promise((r) => setTimeout(r, 0));
  const driver = new BridgeDriver(session);
  const run = await runProposal(session, driver, proposal);
  if (!run.ok) {
    // ⚠ The code, not a sentence — the drafter is told WHICH refusal, because
    // "too long" and "a command refused" want different things from them.
    session.echo(t("assistant.refuse.proposal", { reason: run.refusal }), "error");
    return;
  }

  let keep = false;
  await session.run(acceptAsk(provider, run.ran.steps, (k) => (keep = k)));
  if (keep) {
    run.ran.accept();
    session.echo(t("assistant.echo.accepted"));
    return;
  }
  /**
   * ⚠⚠ **The rejection is REPORTED, including when it does not fully restore.**
   * `reject()` answers whether the drawing came back — and a drafter told
   * "discarded" over a drawing that did not is the failure this whole slice was
   * built to prevent.
   */
  session.echo(rejectionMessage(run.ran.reject()), "error");
}
