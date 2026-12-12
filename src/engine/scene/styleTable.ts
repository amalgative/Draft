/**
 * A named style dictionary with a guaranteed fallback.
 *
 * Text styles and dimension styles are the same shape — a map keyed by name,
 * one entry that must always exist, and a lookup that can never return
 * undefined — so they are one generic table rather than two near-identical
 * blocks in `Drawing` (plan.md §3.9, which is why this module exists).
 *
 * The lookup NEVER returns undefined on purpose: an entity naming a style that
 * has gone must still render. Unrenderable geometry is far harder to notice and
 * fix than geometry in the wrong font.
 */
export class StyleTable<T extends { readonly id: string; name: string }> {
  private byId = new Map<string, T>();

  constructor(
    private readonly fallbackId: string,
    private readonly defaults: () => T[],
  ) {
    this.reset(this.defaults());
  }

  all(): T[] {
    return [...this.byId.values()];
  }

  /** Never undefined: falls back to the default entry, then to a fresh default. */
  get(id: string): T {
    return this.byId.get(id) ?? this.byId.get(this.fallbackId) ?? this.defaults()[0];
  }

  byName(name: string): T | undefined {
    const target = name.trim().toLowerCase();
    return [...this.byId.values()].find((s) => s.name.toLowerCase() === target);
  }

  reset(styles: readonly T[]): void {
    this.byId = new Map(styles.map((s) => [s.id, s]));
    // A table with nothing in it has no fallback, so every lookup would build a
    // fresh default object — correct, but wasteful and untraceable.
    if (!this.byId.size) for (const s of this.defaults()) this.byId.set(s.id, s);
  }

  /** Returns false when the id is already taken — redefinition must be explicit. */
  add(style: T): boolean {
    if (this.byId.has(style.id)) return false;
    this.byId.set(style.id, style);
    return true;
  }

  update(id: string, patch: Partial<Omit<T, "id">>): boolean {
    const existing = this.byId.get(id);
    if (!existing) return false;
    this.byId.set(id, { ...existing, ...patch });
    return true;
  }

  /** The fallback entry cannot be deleted: every missing lookup resolves to it. */
  delete(id: string): boolean {
    if (id === this.fallbackId) return false;
    return this.byId.delete(id);
  }
}
