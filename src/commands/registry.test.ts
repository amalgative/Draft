import { describe, expect, it } from "vitest";
import { registry } from "./registry";

/**
 * Autocomplete ranking (spec.md §10.3).
 *
 * The stakes are higher than "the list looks tidy": CommandLine executes
 * `suggestions[highlight]` on Enter, and the highlight starts at 0. So the
 * FIRST result is what a drafter who types an alias and presses Enter actually
 * runs — ranking is command dispatch, not presentation.
 */
describe("registry.search ranking", () => {
  /**
   * Every bare-letter alias in spec.md §15. Each one shares its first letter
   * with at least one longer command, which is what made this worth a test:
   * ranking by "first alias that starts with the query" scored the exact match
   * as a prefix match and let the alphabetical tie-break decide. `pl` ran PLOT,
   * `c` ran CHAMFER, `m` ran MIRROR, `s` ran SAVE.
   */
  const bareAliases: [string, string][] = [
    ["l", "draw.line"],
    ["pl", "draw.polyline"],
    ["c", "draw.circle"],
    ["a", "draw.arc"],
    ["t", "draw.text"],
    ["e", "modify.erase"],
    ["m", "modify.move"],
    ["s", "modify.stretch"],
    ["o", "modify.offset"],
    ["f", "modify.fillet"],
    ["x", "block.explode"],
    ["b", "block.define"],
    ["i", "block.insert"],
    ["h", "annotate.hatch"],
    ["d", "annotate.dimstyle"],
    ["z", "view.zoom"],
    ["v", "view.preset"],
  ];

  it.each(bareAliases)("ranks %s first for its own command", (alias, id) => {
    const first = registry.search(alias)[0];
    expect(first, `no results for "${alias}"`).toBeDefined();
    expect(first.id).toBe(id);
  });

  it("prefers an exact alias over a longer alias of another command", () => {
    // The original failure, stated directly: both PLINE and PLOT match "pl" by
    // prefix, but only PLINE matches it exactly.
    const results = registry.search("pl");
    expect(results[0].id).toBe("draw.polyline");
    expect(results.map((r) => r.id)).toContain("layout.plot");
  });

  it("still offers prefix matches when nothing matches exactly", () => {
    const ids = registry.search("plo").map((r) => r.id);
    expect(ids[0]).toBe("layout.plot");
  });

  it("dispatches the 3D solid aliases to their own commands", () => {
    // Ranking IS dispatch: the command line runs the highlighted suggestion on
    // Enter, so an alias that ranks second runs the wrong command with no error.
    // §15.6's own names, checked at the point where that could go wrong.
    expect(registry.search("loft")[0].id).toBe("draw3d.loft");
    expect(registry.search("ext")[0].id).toBe("draw3d.extrude");
    expect(registry.search("rev")[0].id).toBe("draw3d.revolve");
    expect(registry.search("sw")[0].id).toBe("draw3d.sweep");
    expect(registry.search("pp")[0].id).toBe("draw3d.presspull");
    // §16.12's three. `in` is the one worth asserting: INSERT matches it by
    // prefix and would take the Enter if ranking put it first.
    expect(registry.search("uni")[0].id).toBe("draw3d.union");
    expect(registry.search("su")[0].id).toBe("draw3d.subtract");
    expect(registry.search("in")[0].id).toBe("draw3d.intersect");
    // §16.13's transforms. `al` is the one worth asserting: DIMALIGNED matches
    // it by prefix and would take the Enter if ranking put it first.
    expect(registry.search("al")[0].id).toBe("modify.align");
    expect(registry.search("3m")[0].id).toBe("modify.move3d");
    // ⚠ This line USED to expect `draw3d.rotate3d`, and it was wrong: §15's
    // table assigns `3R` to 3DROTATE, which §16.13 describes as a different
    // command from ROTATE3D — the gizmo invoked as a command rather than an
    // arbitrary axis. ROTATE3D held the alias while 3DROTATE did not exist, so
    // typing `3R` ran something that behaved differently with nothing saying so,
    // and this assertion recorded that as the intended answer.
    expect(registry.search("3r")[0].id).toBe("draw3d.threedrotate");
    expect(registry.search("rotate3d")[0].id).toBe("draw3d.rotate3d");
    // §16.13's cuts. `sl` and `sec` both share a prefix with longer commands.
    expect(registry.search("sl")[0].id).toBe("draw3d.slice");
    expect(registry.search("sec")[0].id).toBe("draw3d.section");
    expect(registry.search("fshot")[0].id).toBe("draw3d.flatshot");
    // §16.16's mesh exports. `stl` and `obj` are whole aliases that are also
    // prefixes of their own longer forms.
    expect(registry.search("stl")[0].id).toBe("file.stlout");
    expect(registry.search("obj")[0].id).toBe("file.objout");
  });

  it("finds a command by a non-first alias", () => {
    // COPY is aliased CO and CP; the second must be reachable.
    expect(registry.search("cp")[0].id).toBe("modify.copy");
  });

  it("matches titles below aliases", () => {
    // "zoom" is Zoom's alias and also a substring of Zoom Extents' title, so
    // both appear — but the alias holder ranks first.
    const ids = registry.search("zoom").map((r) => r.id);
    expect(ids[0]).toBe("view.zoom");
    expect(ids).toContain("view.zoomExtents");
  });

  it("is case-insensitive", () => {
    expect(registry.search("PL")[0].id).toBe("draw.polyline");
  });

  it("returns nothing for an empty query", () => {
    expect(registry.search("")).toEqual([]);
    expect(registry.search("   ")).toEqual([]);
  });

  it("honours the result limit", () => {
    expect(registry.search("e", 3)).toHaveLength(3);
  });
});

describe("registry.resolve", () => {
  it("resolves an exact alias regardless of ranking", () => {
    // resolve() was always correct — the bug was that Enter never reached it,
    // because CommandLine ran the highlighted suggestion instead.
    expect(registry.resolve("pl")?.id).toBe("draw.polyline");
    expect(registry.resolve("PL")?.id).toBe("draw.polyline");
  });

  it("returns undefined for an unknown alias", () => {
    expect(registry.resolve("notacommand")).toBeUndefined();
  });
});

/**
 * Invariants over the WHOLE registry (spec.md §11.1, `plan.md` Phase C).
 *
 * `register` warns on a duplicate alias rather than throwing, and that is
 * correct: §11.1's cascade lets a later source override an earlier one, and §12
 * needs a plugin to be able to. But between two CORE commands a collision is
 * always a bug — and a `console.warn` in a suite nobody reads the output of is
 * how two of them survived. These found both.
 */
describe("registry invariants", () => {
  it("has no ALIAS registered by two commands", () => {
    // Found: `lwdisplay` on both `style.lwt` and `settings.lineweightdisplay`,
    // which were two implementations of one setting — the older bypassing the
    // shared toggle the F-keys and status bar route through. And `vports` on
    // both `layout.mview` (§9's paper-space viewports) and `view.vports`
    // (§16.18's tiled ones), which §16.18 itself says "share a word and nothing
    // else". They must not also share an alias.
    const all = registry.all();
    const seen = new Map<string, (typeof all)[number][]>();
    const clashes: string[] = [];
    const scopesOverlap = (a: (typeof all)[number], b: (typeof all)[number]) => {
      if (Boolean(a.docKinds) !== Boolean(b.docKinds)) return false;
      if (Boolean(a.workspaceModes) !== Boolean(b.workspaceModes)) return false;
      if (a.docKinds && b.docKinds && !a.docKinds.some((k) => b.docKinds!.includes(k))) return false;
      if (a.workspaceModes && b.workspaceModes && !a.workspaceModes.some((m) => b.workspaceModes!.includes(m))) {
        return false;
      }
      return true;
    };
    for (const def of all) {
      for (const a of def.aliases) {
        const key = a.toLowerCase();
        const owners = seen.get(key) ?? [];
        for (const owner of owners) {
          if (scopesOverlap(owner, def)) clashes.push(`"${a}": ${owner.id} and ${def.id}`);
        }
        owners.push(def);
        seen.set(key, owners);
      }
    }
    expect(clashes).toEqual([]);
  });

  it("gives every command a namespaced id and a non-empty title", () => {
    // The id's NAMESPACE is what `categories.ts` groups by, so an id without one
    // silently falls out of every generated menu and ribbon panel. The part
    // AFTER the dot is deliberately unconstrained beyond being a word: four ids
    // are camelCase (`file.saveAs`, `view.zoomExtents`) and renaming them for
    // consistency would churn a public identifier to no one's benefit.
    for (const def of registry.all()) {
      expect(def.id).toMatch(/^[a-z][a-z0-9]*\.[a-zA-Z][a-zA-Z0-9]*$/);
      expect(def.title.trim().length).toBeGreaterThan(0);
      expect(def.aliases.length).toBeGreaterThan(0);
    }
  });
});

/**
 * §11.1's alias overrides, through the surface that DISPATCHES them.
 *
 * ⚠ **These exist because the override was defeated entirely and every test
 * passed.** `resolve` honoured the map and `search` did not — and §10.3's Enter
 * submits the highlighted SUGGESTION, so `search` is what actually runs a
 * command. With `c` reassigned to COPY, the list still scored CIRCLE's built-in
 * `c` as an exact match and put it first; typing `c` ran CIRCLE, two lines under
 * the app's own "Circle no longer answers to it".
 *
 * The file above already says why ranking is dispatch rather than presentation.
 * This is the same argument reaching the override map.
 */
describe("search honours §11.1's overrides, because search is dispatch", () => {
  /** Set overrides for one test and always put them back — it is a singleton. */
  const withOverrides = <T,>(o: Record<string, string>, body: () => T): T => {
    const before = { ...registry.aliasOverrides() };
    registry.setAliasOverrides(o);
    try {
      return body();
    } finally {
      registry.setAliasOverrides(before);
    }
  };

  it("gives a REASSIGNED alias to its new owner, first", () => {
    withOverrides({ c: "modify.copy" }, () => {
      expect(registry.search("c")[0]?.id).toBe("modify.copy");
      expect(registry.resolve("c")?.id).toBe("modify.copy");
    });
  });

  it("TAKES it from the command that had it, so the two cannot both claim it", () => {
    // The half that makes a reassignment a reassignment. Without it CIRCLE
    // still scores `c` exactly and wins the alphabetical tie-break.
    withOverrides({ c: "modify.copy" }, () => {
      const circle = registry.search("c").find((d) => d.id === "draw.circle");
      // CIRCLE may still appear on its TITLE — what it must not do is match on
      // an alias it no longer answers to, which is what put it first.
      expect(registry.search("c")[0]?.id).not.toBe("draw.circle");
      if (circle) expect(registry.search("c").indexOf(circle)).toBeGreaterThan(0);
    });
  });

  it("finds a command by an alias it only has because of an override", () => {
    withOverrides({ qq: "modify.copy" }, () => {
      expect(registry.search("qq")[0]?.id).toBe("modify.copy");
    });
  });

  it("gives the alias back when the override is removed", () => {
    withOverrides({ c: "modify.copy" }, () => {});
    expect(registry.search("c")[0]?.id).toBe("draw.circle");
    expect(registry.resolve("c")?.id).toBe("draw.circle");
  });

  it("keeps its OWN copy, so a caller mutating theirs cannot rewrite dispatch", () => {
    // The shell pushes the settings store's object in on every change. It is a
    // one-line defensive copy and a mutation showed nothing could tell it from
    // its absence — which, unlike the dead clamp in `CMDLINES`, is worth pinning
    // rather than deleting: this one guards against an EXTERNAL caller, and the
    // failure it prevents is a drafter's alias table silently rewriting itself.
    const before = { ...registry.aliasOverrides() };
    const mine: Record<string, string> = { c: "modify.copy" };
    registry.setAliasOverrides(mine);
    mine.c = "draw.line";
    mine.zz = "modify.erase";
    try {
      expect(registry.resolve("c")?.id).toBe("modify.copy");
      expect(registry.resolve("zz")).toBeUndefined();
    } finally {
      registry.setAliasOverrides(before);
    }
  });

  it("agrees with `resolve` on the exact text, which is the whole invariant", () => {
    // Two different code paths answered the same question differently for
    // months. Whatever a drafter types, the thing the list would RUN and the
    // thing `resolve` would return have to be the same command.
    const cases: Record<string, string>[] = [
      {},
      { c: "modify.copy" },
      { qq: "modify.copy" },
      { l: "modify.move" },
    ];
    for (const o of cases) {
      withOverrides(o, () => {
        for (const typed of ["c", "l", "qq", "co", "circle", "move"]) {
          const resolved = registry.resolve(typed);
          if (!resolved) continue;
          expect(registry.search(typed)[0]?.id, `${JSON.stringify(o)} typing "${typed}"`).toBe(
            resolved.id,
          );
        }
      });
    }
  });
});
