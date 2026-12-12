import type { KeyBinding } from "../commands/keybindings";

/**
 * §11.1's cascade, as two pure functions.
 *
 * "**Cascade:** an immutable shipped defaults file, deep-merged with the user's
 * file; only specified keys are overridden."
 *
 * Both halves of that sentence were missing. The store wrote its WHOLE state to
 * one line of JSON, so every key was "specified" — which means a default changed
 * in a later build could never reach anyone who had ever opened Draft, and the
 * file was not something a human would open twice. And the merge was one level
 * deep, so a hand-written `"snaps": { "nearest": false }` would have replaced the
 * whole snap table and silently turned the other nine off.
 *
 * ⚠ **This is the same shape `hiddenRibbon` already reasons about**: it stores
 * what is HIDDEN rather than what is shown, "so a command added in a later build
 * appears for everyone". The whole settings file needed that argument applied to
 * it, not one field.
 */

/** A plain object — the only thing worth merging rather than replacing. */
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * `saved` over `defaults`, recursively.
 *
 * **ARRAYS replace rather than merge**, and that is not laziness: `keyOverrides`
 * is a list of bindings and a palette is an ordered list of commands. Merging
 * either by index would let a shorter user list leave the tail of the shipped
 * one behind, which is a state nobody asked for and nobody could describe.
 *
 * ⚠⚠ **`userKeyed` names the fields where that rule is WRONG**, and it is
 * narrow on purpose — see `diffUserKeyed`. `snaps` and `pointSize` depend on
 * the closed set and would start accepting junk keys if it were relaxed for
 * everything; `macros` and `workspaces` are maps the DRAFTER fills, where the
 * closed set means their entries can never be written or read back at all.
 *
 * **Keys the defaults do not have are DROPPED.** A file from a later build
 * cannot put a field this one has never heard of into the store, and a typo in a
 * hand-edited file is ignored rather than stored — the same closed-set rule the
 * `when` clauses and chord names already follow, and for the same reason: a
 * settings entry that is silently live but meaningless is the least debuggable
 * thing a file can contain.
 */
/**
 * Does a saved value have the shape its shipped default declares?
 *
 * ⚠⚠ **The DEFAULTS are the schema.** `gridSpacing` ships as a number, so
 * `"banana"` is not one — and that is knowable without a second description of
 * the settings to drift from the first. The alternative Redline took is a
 * validator beside the type; ours cannot disagree with the store because it IS
 * the store's own initial value.
 *
 * ⚠ **`null` is allowed over an OBJECT and refused everywhere else.** A file may
 * legitimately say a layout is none; there is no reading of `"gridSpacing":
 * null` that a drafter meant, and letting it through puts a null where every
 * consumer expects a number.
 *
 * ⚠ Shallow for arrays: `favouriteFolders` is checked to BE a list, not to hold
 * strings. Stated as a limit — element checking wants a per-field description,
 * which is the schema this deliberately does not have.
 */
function shapeMatches(expected: unknown, saved: unknown): boolean {
  // A default that is itself null declares nothing to check against.
  if (expected === null) return true;
  if (saved === null) return isPlain(expected);
  if (Array.isArray(expected)) return Array.isArray(saved);
  if (isPlain(expected)) return isPlain(saved);
  if (typeof expected === "number") return typeof saved === "number" && Number.isFinite(saved);
  return typeof expected === typeof saved;
}

export function deepMerge<T>(
  defaults: T,
  saved: unknown,
  userKeyed: readonly string[] = [],
  /**
   * ⚠⚠ Dotted names of values REJECTED for having the wrong shape, collected as
   * the merge walks. **A sink rather than a second pass**: a separate validating
   * walk could disagree with this one about what was applied, and then the
   * sentence a drafter reads would not describe the settings they got.
   */
  rejected?: string[],
  path = "",
): T {
  if (!isPlain(defaults) || !isPlain(saved)) return defaults;
  const out: Record<string, unknown> = { ...defaults };
  for (const [k, v] of Object.entries(saved)) {
    const here = path ? `${path}.${k}` : k;
    if (userKeyed.includes(k)) {
      if (isPlain(v)) out[k] = { ...(isPlain(out[k]) ? out[k] : {}), ...v };
      continue;
    }
    if (!(k in defaults)) continue;
    if (v === undefined) continue;
    const d = (defaults as Record<string, unknown>)[k];
    /**
     * ⚠⚠ **ONE key, not the file and not the collection.** A malformed value
     * costs the drafter that setting and nothing else — which is load-bearing
     * now that `macros` and `workspaces` finally persist: a bad `gridSpacing`
     * must not take a drafter's macros down with it.
     */
    if (!shapeMatches(d, v)) {
      rejected?.push(here);
      continue;
    }
    // ⚠ `userKeyed` is NOT passed down: it names TOP-LEVEL fields, and a nested
    // key that happened to share one of those names must keep the closed-set
    // rule. Widening by name at every depth is how a narrow exception becomes
    // the general rule nobody decided to make.
    out[k] = isPlain(d) && isPlain(v) ? deepMerge(d, v, [], rejected, here) : v;
  }
  return out as T;
}

/**
 * The smallest object that turns `defaults` into `current` through `deepMerge`.
 *
 * This is what makes the file readable AND what makes a later build's changed
 * default reach an existing drafter: a key that matches the default is not
 * written, so it is not frozen.
 *
 * Returns `undefined` when nothing differs, so a caller can leave the file
 * absent rather than writing `{}` — an empty settings file and no settings file
 * mean the same thing, and the second is less to explain.
 */
export function deepDiff(
  defaults: unknown,
  current: unknown,
  userKeyed: readonly string[] = [],
): unknown {
  if (!isPlain(defaults) || !isPlain(current)) {
    return same(defaults, current) ? undefined : current;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current)) {
    if (userKeyed.includes(k)) {
      const delta = diffUserKeyed(defaults[k], v);
      if (delta !== undefined) out[k] = delta;
      continue;
    }
    if (!(k in defaults)) continue;
    const d = defaults[k];
    // ⚠ Not passed down, for the reason `deepMerge` gives.
    const delta = deepDiff(d, v);
    if (delta !== undefined) out[k] = delta;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * One user-keyed field, diffed a single level deep.
 *
 * ⚠⚠ **Entry by entry rather than wholesale, and that is the half that keeps
 * the field's third promise.** Writing the whole map whenever it differed would
 * freeze it: a macro shipped by a later build could never reach a drafter who
 * had ever saved one of their own — which is the exact failure the cascade
 * exists to prevent, reintroduced in the fix for it.
 *
 * ⚠ **The VALUE is taken whole.** A macro is a run of typed inputs and a
 * workspace is a layout; neither has fields the shipped defaults can contribute
 * to, and merging into them would produce an arrangement nobody saved.
 *
 * ⚠ **A deletion cannot be expressed**, and that is worth naming rather than
 * discovering: a drafter who removes a SHIPPED entry gets it back, because the
 * file says what differs and there is no notation for "absent on purpose". The
 * same is true of every other key in the cascade. Both defaults are `{}` today,
 * so nothing reaches it — this is a limit of the design, not a live defect.
 */
function diffUserKeyed(defaults: unknown, current: unknown): unknown {
  if (!isPlain(current)) return same(defaults, current) ? undefined : current;
  const d = isPlain(defaults) ? defaults : {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current)) {
    if (!same(d[k], v)) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Deep equality for the values `deepDiff` cannot recurse into.
 *
 * The ARRAY case is the one that earns its keep, and it is not obvious: two
 * arrays that are equal by value but not by reference are exactly what a
 * settings file round trip produces, since `JSON.parse` builds new ones. Without
 * it every list-valued setting would be written on every save even when nothing
 * about it had changed — and would then be frozen against a later build's
 * default, which is the whole thing this cascade exists to avoid.
 *
 * ⚠ **The plain-object branch looks dead and is not**, which I got wrong once
 * and the tests caught. `deepDiff` recurses whenever BOTH sides are plain, so it
 * never calls this with two objects — but the array branch above does, one
 * element at a time. `keyOverrides` is an array of objects, so deleting it would
 * have made every binding list differ from itself after a single reload.
 *
 * `JSON.stringify` would be shorter and would be wrong: it is key-ORDER
 * sensitive, so `{a:1,b:2}` and `{b:2,a:1}` would compare unequal and any
 * setting whose object had been rebuilt in a different order would be written
 * forever.
 */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (isPlain(a) && isPlain(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => k in b && same(a[k], b[k]));
  }
  return false;
}

/**
 * §11.1's `keybindings.json`, in the notation §11.1 itself uses.
 *
 * "**Two binding kinds:** hotkeys (`"key": "ctrl+m"`) and CAD-style typed
 * **aliases** (`"alias": "m"`) that execute on Enter/Space." One ARRAY of both
 * kinds rather than two maps, because that is what those two examples are rows
 * of — and because a drafter hand-editing it reads down a list of bindings
 * rather than hopping between two objects keyed differently.
 */
export interface BindingEntry {
  readonly key?: string;
  readonly alias?: string;
  readonly command: string;
  readonly when?: string;
}

/** The store's two shapes, as one file. Keys first, then aliases. */
export function toBindingFile(
  aliasOverrides: Record<string, string>,
  keyOverrides: readonly KeyBinding[],
): BindingEntry[] {
  return [
    ...keyOverrides.map((b) => ({
      key: b.key,
      command: b.command,
      ...(b.when === undefined ? {} : { when: b.when }),
    })),
    // Sorted, so a file rewritten after an unrelated change does not shuffle —
    // a diff that moves lines nobody touched is a file a drafter stops trusting.
    ...Object.keys(aliasOverrides)
      .sort()
      .map((alias) => ({ alias, command: aliasOverrides[alias] })),
  ];
}

/**
 * The file back into the store's two shapes.
 *
 * **A row that is neither kind is DROPPED, not guessed at.** `{ "command": "x" }`
 * with no `key` and no `alias` names no input; taking it as one or the other
 * would make a typo bind something the drafter never asked for. A row carrying
 * BOTH is dropped for the same reason — it is two bindings written as one, and
 * which one was meant is not recoverable.
 */
export function fromBindingFile(raw: unknown): {
  aliasOverrides: Record<string, string>;
  keyOverrides: KeyBinding[];
} {
  const aliasOverrides: Record<string, string> = {};
  const keyOverrides: KeyBinding[] = [];
  if (!Array.isArray(raw)) return { aliasOverrides, keyOverrides };
  for (const row of raw) {
    if (!isPlain(row)) continue;
    const command = row.command;
    if (typeof command !== "string") continue;
    const hasKey = typeof row.key === "string";
    const hasAlias = typeof row.alias === "string";
    if (hasKey === hasAlias) continue;
    if (hasKey) {
      keyOverrides.push({
        key: row.key as string,
        command,
        ...(typeof row.when === "string" ? { when: row.when } : {}),
      });
    } else {
      aliasOverrides[(row.alias as string).toLowerCase()] = command;
    }
  }
  return { aliasOverrides, keyOverrides };
}

/**
 * Serialise for a HUMAN: two-space indent, keys sorted, trailing newline.
 *
 * Sorted because §11.1's file is meant to be opened and edited, and a file whose
 * key order follows whatever the store happened to build last is one a drafter
 * cannot find anything in — and one whose diffs are noise.
 */
export function writeJson(value: unknown): string {
  return `${JSON.stringify(value, sortedReplacer, 2)}\n`;
}

const sortedReplacer = (_k: string, v: unknown): unknown => {
  if (!isPlain(v)) return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) out[k] = v[k];
  return out;
};
