import { registry } from "../commands/registryCore";

/**
 * What the assistant may propose, and what it may not.
 *
 * ⚠⚠ **A model chooses these command ids, so this file's job is REFUSAL.**
 * `plan.md` 7.3 makes the registry the vocabulary — *"whatever the assistant can
 * do, it does by running commands"* — and the corollary nobody wrote down is
 * that a model can name any of the 307.
 *
 * ⚠ **Everything here is pure.** No session, no fetch, no history: given a blob
 * a model produced, decide what may run.
 */

/** One step of a proposal: a command, and the answers to its prompts in order. */
export interface ProposedCommand {
  readonly id: string;
  readonly answers: readonly string[];
}

export interface Proposal {
  readonly commands: readonly ProposedCommand[];
  /**
   * What the model said about what it did.
   *
   * ⚠⚠ **MODEL-AUTHORED TEXT, in whatever language the model chose** — the same
   * seam a plugin's reply was refused at. **The difference is that a drafter
   * ASKED**, so showing the answer is the point rather than a leak; but it must
   * never be mistaken for one of Draft's own sentences, and it is not keyed,
   * counted, or translated.
   */
  readonly note: string | null;
}

export type ProposalRefusal =
  | "not-an-object"
  | "no-commands"
  | "too-many"
  | "unknown-command"
  | "not-proposable"
  | "bad-answers";

export type ParsedProposal =
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly refusal: ProposalRefusal; readonly detail: string | null };

/**
 * ⚠⚠ **A CEILING WELL BELOW THE HISTORY'S DEPTH, and that is a safety property
 * rather than a performance one.** `History`'s default `maxDepth` is 100, and a
 * proposal longer than the stack cannot be grouped — `group()` answers
 * `"beyond-depth"` **after the earliest entries are already gone**, so `undo`
 * cannot get them back and REJECT becomes a promise the machinery cannot keep.
 *
 * ⚠ Twenty rather than ninety-nine, because the other bound is a person: a
 * proposal a drafter is asked to accept or reject has to be reviewable, and
 * twenty commands is already a lot to take on trust.
 */
export const MAX_PROPOSAL_COMMANDS = 20;

/**
 * The command families a proposal may run.
 *
 * ⚠⚠ **A RESTRICTION, not a classification, and it is stated as one.** Draft has
 * no notion of "a command whose effect is undoable" — `CommandDef` carries an
 * id, a title, aliases and two flags — **so there is nothing to ask.** A
 * proposal containing `file.save` would write a file that no rejection can take
 * back; one containing a `settings.` command would change the application rather
 * than the drawing.
 *
 * ⚠ **Refusing by default is the safe direction**, and the cost is a proposal
 * that could have been fine being turned down. **Deriving this properly means
 * giving 307 commands a declared effect, which is a larger change than §7.3's
 * first slice and should not be smuggled into it.**
 */
export const PROPOSABLE_PREFIXES = ["draw.", "modify.", "annotate."] as const;

const proposable = (id: string): boolean =>
  PROPOSABLE_PREFIXES.some((p) => id.startsWith(p));

const no = (refusal: ProposalRefusal, detail: string | null = null): ParsedProposal => ({
  ok: false,
  refusal,
  detail,
});

/**
 * Read a model's answer into a proposal, or refuse it.
 *
 * ⚠ Every element is checked, not the array — this arrived from a process Draft
 * did not start, which is the rule the bridge already paid for.
 */
export function parseProposal(raw: unknown): ParsedProposal {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("not-an-object");
  const body = raw as { commands?: unknown; note?: unknown };
  if (!Array.isArray(body.commands) || body.commands.length === 0) return no("no-commands");
  if (body.commands.length > MAX_PROPOSAL_COMMANDS) {
    return no("too-many", String(body.commands.length));
  }

  const out: ProposedCommand[] = [];
  for (const c of body.commands) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return no("not-an-object");
    const id = (c as { id?: unknown }).id;
    if (typeof id !== "string" || !id) return no("unknown-command", null);
    // ⚠ The registry decides what exists. A model naming `draw.squarewall`
    // invents a command, and inventing is what models do.
    if (!registry.get(id)) return no("unknown-command", id);
    if (!proposable(id)) return no("not-proposable", id);
    const answers = (c as { answers?: unknown }).answers ?? [];
    if (!Array.isArray(answers) || answers.some((a) => typeof a !== "string")) {
      return no("bad-answers", id);
    }
    out.push({ id, answers: answers as string[] });
  }

  const note = typeof body.note === "string" && body.note ? body.note : null;
  return { ok: true, proposal: { commands: out, note } };
}
