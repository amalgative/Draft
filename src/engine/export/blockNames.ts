/**
 * ⛔⛔ **ONE BLOCK NAME, ONE BLOCK** (0.6.7) — the DXF writer's block names,
 * allocated in one place, where a second claim to a name cannot be made.
 *
 * A file's block table may name each block once (case-insensitively, as the
 * reference application compares them). The writer names blocks from four
 * sources — the two spaces, its own arrowheads and dimension pictures, the
 * drawing's blocks and its component variants — and until 0.6.7 each wrote
 * its own: a drawing that had imported a file's `*Model_Space`, `_DOT` and
 * `*D1`…`*D5` as blocks went out with each name TWICE, and the drive that
 * found it read the file back with 20 "block definitions" for 10.
 *
 * - The writer's own NAMED blocks are CLAIMED: the arrowheads it writes. A
 *   second claim THROWS — the writer's own bug, never a drawing's.
 * - A drawing's block is ALLOCATED: its own name when free, else the name with
 *   `_2`, `_3`… — and ANY `*` name a fresh `*U` number, since a reader
 *   renumbers anonymous blocks anyway. So a drawing's `*Model_Space`,
 *   `*Paper_Space` or `*D1` can never meet the writer's: every `*` name in the
 *   file comes from one counter per letter.
 * - The dimension pictures take the next `*D` numbers.
 */
export class DxfBlockNames {
  private readonly used = new Set<string>();
  private readonly byKey = new Map<string, string>();
  private next = { D: 0, U: 0 };

  /** A name the writer itself must have — an arrowhead. ⚠ Throws if already taken. */
  claim(name: string): string {
    const k = name.toLowerCase();
    if (this.used.has(k)) throw new Error(`the DXF writer claimed the block name ${name} twice`);
    this.used.add(k);
    return name;
  }

  /** The written name for a drawing's block (or variant) `key`, wanting `wanted` — see the class note. */
  allocate(key: string, wanted: string): string {
    const had = this.byKey.get(key);
    if (had !== undefined) return had;
    let name: string;
    if (wanted.startsWith("*")) {
      name = this.anonymous("U");
    } else {
      name = wanted;
      for (let n = 2; this.used.has(name.toLowerCase()); n++) name = `${wanted}_${n}`;
      this.used.add(name.toLowerCase());
    }
    this.byKey.set(key, name);
    return name;
  }

  /** The next anonymous `*D` or `*U` name — the only source of `*` names, so never one twice. */
  anonymous(kind: "D" | "U"): string {
    const name = `*${kind}${++this.next[kind]}`;
    this.used.add(name.toLowerCase());
    return name;
  }

  /** The written name for `key`, or `key` itself if it was never allocated (a name the writer does not own). */
  of(key: string): string {
    return this.byKey.get(key) ?? key;
  }
}
