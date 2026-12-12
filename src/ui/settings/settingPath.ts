/**
 * A settings row's dotted key, read and written against a store slice.
 *
 * ⚠⚠ **These lived in `SettingsPanel.tsx` until 2026-09-07 and moved for a
 * reason worth recording: `write` became GENERIC when the units slice arrived,
 * and `jsxTextChildren` read `<T extends object>(slice: T, …): Partial<T>` in a
 * `.tsx` file as a JSX text child** — *"these render English in every
 * language"*, naming a type signature. **The guard is not wrong to scan for that
 * shape; a generic in a `.tsx` file simply looks like an element to anything
 * matching angle brackets.**
 *
 * ⚠ Moving them is the honest fix rather than punctuating around it (`<T,>`
 * disambiguates and would have left the same code in the same file, one comma
 * away from tripping again). **They contain no JSX, they are pure, and here they
 * can be tested directly** — which they never were.
 */

/** Read a dotted key out of a store slice. */
export function read(slice: object, key: string): unknown {
  const [head, tail] = key.split(".");
  const v = (slice as unknown as Record<string, unknown>)[head];
  return tail === undefined ? v : (v as Record<string, unknown>)[tail];
}

/**
 * Write a dotted key, preserving the rest of a nested object.
 *
 * The nested ones are `snaps` (⚠ ONE BOOLEAN PER `SnapKind`, not a number worth
 * writing down — this said "ten booleans" while there were twelve, and thirteen
 * after geometric centre) and `pointSize` (`{mode, value}`), and both must be
 * replaced WHOLE — a partial write would drop the other nine snaps, and
 * zustand's `setDrafting` is a shallow merge.
 *
 * ⚠ Generic over the slice, so ONE dotted-path syntax serves both `drafting` and
 * `units` rather than a second copy per store. It was already generic in
 * everything but its type: it only ever spreads and replaces a key.
 */
export function write<T extends object>(slice: T, key: string, value: unknown): Partial<T> {
  const [head, tail] = key.split(".");
  if (tail === undefined) return { [head]: value } as Partial<T>;
  const nested = (slice as unknown as Record<string, unknown>)[head] as Record<string, unknown>;
  return { [head]: { ...nested, [tail]: value } } as Partial<T>;
}
