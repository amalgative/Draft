import {
  gripPoints, makeArc, makeCircle, makeLine, makePolyline,
  type Entity, type EntityId,
} from "../scene/entity";
import {
  cloneEntities, mirrorEntity, rotateEntity, scaleEntityInWorld,
} from "../geometry/transform";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { offsetEntity } from "../geometry/offset";
import { curveLength, divideStations } from "../geometry/along";
import { pt } from "../geometry/vec";
import { nodeKey, type NodeDef, type NodeGraph, type Refusal } from "./nodeGraph";
import { componentContents } from "../scene/component";
import { profileBase, profileLoop } from "../scene/profile";
import { toLocal } from "../scene/solid";
import { DETACHED_PROFILE, translateEntityInWorld } from "../geometry/transform";
import type { Point3 } from "../geometry/plane";
import type { BlockDefinition } from "../scene/block";
import { itemAt, matchLengths, value, type Value } from "./values";

/**
 * The node SET — what a graph can be built out of (spec.md §17.2).
 *
 * ⚠⚠ **Geometry nodes call the ENGINE, not the command registry**, and §17.2 says
 * why this is not a violation of `plan.md` Phase 6(a): that rule is about
 * *executable actions a person or an agent invokes*, and for the graph those are
 * add-a-node, connect-two, set-a-parameter. **Evaluation is not an action** — any
 * more than §3.10's associativity pass is — because nobody invokes it and nothing
 * binds a key to it. A command is an interactive session that prompts and picks,
 * and a node has no one to ask.
 *
 * ⚠ **A set of TWENTY-SEVEN now, and it stopped being a demonstration.** These exercise every part
 * of the machinery — a source with no inputs, a list producer, per-index
 * matching, a TRUNCATION report, a parameter that empties a list, a node that
 * REFUSES, two that compute geometry, and the one that COMMITS it — so the
 * evaluator is proved before the catalogue grows. A node set is cheap to extend
 * and expensive to redesign; this is the order that makes the second one
 * unnecessary.
 *
 * ⚠ **`offset` landed 2026-09-03, and the two things that deferred it were
 * settled rather than worked around.** The SIDE is a point input, because
 * "which side" is not a property of a number and deriving it from a sign would
 * invent a rule about curve direction that nothing else here has. The refusal
 * arrives already RENDERED from `offsetEntity` and leaves as a key plus that
 * sentence, so the reason keeps its own words and the graph keeps its contract.
 *
 * ⚠⚠ **It said "seven" and then "eight"; arithmetic arrived on 2026-09-03.**
 * Until then the set could not ADD TWO NUMBERS — the only computation anywhere
 * was `series`, so a parameter could be a radius but never half of one, and
 * §7.4's own door example was unbuildable. `math`, `vector`, `translate`,
 * `angle` and `polar` landed together, and `vector`/`angle` each shipped with
 * BOTH a producer and a consumer on purpose: `values.ts` had declared five wire
 * kinds with no door at all, and a producer alone makes a second dead end
 * rather than closing one.
 *
 * ⚠⚠ **"Two nodes that author entities" was true until 2026-09-02 and is the
 * sentence this whole file was restructured around.** Nothing authors now
 * except `draw`. See §17.3: while every curve node committed as it ran, a
 * transform downstream of one could not un-author it, so `move`, `array` and
 * `offset` were unbuildable — and the graph could not do what §17.0 says it is
 * for. `gate` had already worked around it once by gating its INPUT.
 *
 * ⚠ It said "six" until `pick` arrived on 2026-09-02, and a count in a sentence
 * about a list one screen below it is exactly the kind that rots — see the note
 * on "broadcasting" directly beneath, which outlived its behaviour by a day.
 *
 * ⚠ This sentence said "broadcasting" until 2026-09-02, and had done since the
 * day broadcasting was REVERSED: a single value has not spread across a list
 * since 2026-09-01, and `matchLengths` cuts to the shortest and reports it. A
 * list of what a set exercises is exactly the kind of sentence that outlives the
 * behaviour it names.
 */

/** What a node body is given and what it must return, per output socket. */
export interface NodeRun {
  /** Inputs by socket name; an absent wire arrives as an empty list. */
  readonly inputs: Readonly<Record<string, Value>>;
  readonly params: Readonly<Record<string, number | string | boolean>>;
  /** Ids for any entities authored — supplied so the node cannot invent them. */
  readonly nextId: () => string;
  readonly layerId: string;
  /**
   * The drawing this graph is running IN, for a node that reads what is already
   * drawn — §17's one such node is `pick`.
   *
   * ⚠⚠ **ABSENT is a real state, not a caller that forgot.** A component
   * definition's graph is evaluated with no drawing at all (`componentContents`),
   * because a definition is drawn at every reference and there is no one drawing
   * for it to read. A node that needs this must REFUSE when it is missing rather
   * than treat it as empty — see `pick`.
   */
  readonly lookup?: (id: EntityId) => Entity | undefined;
  /**
   * A COMPONENT definition by name, for the one node that instances one.
   *
   * ⚠⚠ **ABSENT is a real state and it is what stops infinite recursion.**
   * `componentContents` evaluates a definition's own graph, and it deliberately
   * passes neither this nor `lookup`. So a component's graph cannot contain a
   * `component` node: one refuses, with a reason, instead of recursing until
   * the stack goes. That is the same argument `lookup`'s note makes — a
   * definition is drawn at every reference, so the things a top-level graph can
   * reach are not things IT can reach.
   *
   * ⚠ ONE level of component invocation is exactly what §17.2 promises as the
   * replacement for data trees: *"nested iteration becomes a component graph
   * invoked per item"*. Components inside components is a further question and
   * is not answered here.
   */
  readonly definition?: (id: string) => BlockDefinition | undefined;
}

export interface NodeType extends NodeDef {
  /**
   * The entities this node READS out of the drawing, from its parameters alone.
   *
   * ⚠⚠ **Declared on the TYPE rather than answered by a list of type names
   * somewhere else**, and that is the whole point of the hook. §3.10 has to know
   * which entities a node depends on so that moving one reaches the graph, and a
   * `if (n.type === "pick")` in `Drawing` would be a second place that knows
   * what reads the drawing — invisible to the node set, and silently wrong the
   * day a second reading node lands. `echoInventory` and the tail's undo-label
   * regex have both taught this repo the same lesson twice: **one list of names
   * is not coverage.**
   *
   * ⚠ From PARAMETERS only, never from inputs. This is asked while registering
   * dependencies, before anything is evaluated, so nothing is on the wires yet.
   */
  readonly reads?: (params: Readonly<Record<string, number | string | boolean>>) => readonly string[];

  readonly run: (r: NodeRun) => {
    readonly outputs?: Readonly<Record<string, Value>>;
    /** Entities to author; the evaluator stamps `generatedBy` (§17.3). */
    readonly entities?: readonly Entity[];
    /** §17.2's report when a longer list was cut to a shorter one. */
    readonly truncated?: boolean;
    /**
     * Why this node could not run — the whole evaluation stops and reports it.
     *
     * ⚠ **A KEY, like every other refusal in §17** (see `Refusal`): the engine
     * knows why, the surface knows how to say it, and `echoInventory` can see
     * that the message was keyed because the `t(...)` is written where it echoes.
     */
    readonly refusal?: Refusal;
  };
}

/**
 * Read `pick`'s stored ids back out of its parameter.
 *
 * ⚠ Stored as ONE comma-joined string because a node parameter is a `number |
 * string | boolean` — the same three types §17.2 gives a drafter to type at a
 * prompt. A list-valued parameter would be a fourth kind of parameter that only
 * one node has, and `graphText`'s notation, `COMPSTATE`'s configurations and
 * `NODESET` would each need a case for it. A string round-trips through all
 * three today.
 */
export const pickedIds = (raw: number | string | boolean | undefined): string[] =>
  String(raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/** Write them back in the form `pickedIds` reads. */
export const joinPickedIds = (ids: readonly string[]): string => ids.join(",");

/**
 * Give transformed geometry ids of its own.
 *
 * ⚠⚠ **Through `cloneEntities`, not `{...e, id: nextId()}`.** A transform
 * returns an entity carrying its INPUT's id, and `array` returns the same id
 * many times over — a list of entities that are all "the same object" would
 * collide the moment `draw` committed them. `cloneEntities` is the shipped
 * answer and it does the part a spread would miss: it rewires cross-references
 * so a cloned pair points at each other rather than at the originals.
 */
const reid = (entities: readonly Entity[], nextId: () => string): Entity[] =>
  cloneEntities(entities, nextId);

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const vec = (name: string) => ({ name, kind: "vector" as const });
const ang = (name: string) => ({ name, kind: "angle" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

/**
 * What `math` can do, and the only four things it can.
 *
 * ⚠ **A closed list rather than an expression string**, which §17.9 already
 * settles: scripting inside a node is refused because that is §12's plugin API,
 * "which already has a manifest, a sandbox, namespaced ids and crash isolation".
 * A parser here would be a second scripting surface with none of those.
 *
 * ⚠ The names are typed KEYWORDS and never translate — the rule every prompt
 * keyword in Draft follows.
 */
const MATH_OPS = ["add", "subtract", "multiply", "divide"] as const;
type MathOp = (typeof MATH_OPS)[number];

export const NODE_TYPES: readonly NodeType[] = [
  {
    // A parameter with no inputs — the thing a drafter turns.
    type: "number",
    inputs: [],
    outputs: [num("value")],
    params: { value: 0 },
    run: ({ params }) => ({ outputs: { value: value("number", [Number(params.value ?? 0)]) } }),
  },
  {
    /**
     * §17.2's LIST producer, and the reason the set needs one at all: without a
     * node that makes many values from few, every list would have to be authored
     * by hand and the per-index rule would never be exercised by anything a
     * drafter actually built.
     */
    type: "series",
    inputs: [num("start"), num("step")],
    outputs: [num("values")],
    params: { count: 5 },
    run: ({ inputs, params }) => {
      const start = Number(inputs.start?.items[0] ?? 0);
      const step = Number(inputs.step?.items[0] ?? 1);
      /**
       * ⚠ Clamped rather than trusted: a count read from a parameter is a
       * number a drafter typed.
       *
       * ⚠⚠ **EQUIVALENT here, and load-bearing in `array` — same line, opposite
       * status.** `Array.from({ length })` applies ToLength, which already
       * floors and clamps to zero, so mutating this clamp out changes nothing
       * any test can see. `array` counts with `for (k = 0; k < count; k++)`, a
       * float comparison, where 3.9 yields FOUR copies and the clamp is the
       * only thing stopping it. Recorded so the next reader does not take the
       * surviving mutant for missing cover — and so nobody copies this line to
       * a third consumer assuming it is decorative.
       */
      const count = Math.max(0, Math.floor(Number(params.count ?? 0)));
      return {
        outputs: { values: value("number", Array.from({ length: count }, (_, i) => start + step * i)) },
      };
    },
  },
  {
    /**
     * §17's way IN — objects already drawn, read by the graph (added 2026-09-02 on a
     * request to assign an object to a node through its properties).
     *
     * Every other node in this set MAKES something out of numbers. Without one
     * that reads, a graph can only generate into an empty part of the drawing,
     * and cannot answer "put a circle on the end of that line I drew".
     *
     * ⚠⚠ **It REFUSES a generated entity, and that refusal is the whole safety
     * argument.** §17.3 replaces everything the graph made on every pass with
     * FRESH ids. A pick node holding the id of a generated entity would
     * therefore read it once, then read nothing on the next pass, then author
     * different geometry — a feedback loop through the drawing that the DAG
     * check cannot see, because it does not run along a wire. Refusing at the
     * moment of reading catches it however the id got there: typed, pasted from
     * a text graph, or loaded from a file an older build wrote.
     *
     * ⚠⚠ **An id that no longer resolves REFUSES rather than being skipped.**
     * Skipping would shorten the list, and a shorter list silently draws fewer
     * things — §17.2's per-index matching would quietly truncate everything
     * downstream. Erasing a picked object therefore makes the graph stop and say
     * which object went, which is recoverable by one Ctrl+Z; drawing something
     * different without saying so is not recoverable at all, because nobody
     * knows it happened.
     *
     * ⚠ **`at` is the entity's FIRST GRIP** — `gripPoints(e)[0]` — rather than a
     * quantity invented here. That is a point the drafter can already see and
     * already drag: a line's start, a circle's centre, a reference's insertion
     * point. Deriving it from the shipped function means there is no second
     * answer to "where is this entity" to keep in step, and a hatch — which has
     * no grips at all — is refused instead of being given a fabricated one.
     *
     * ⚠ **One output, deliberately.** A `size` output would have to mean a
     * radius for a circle and a length for a line, and a socket whose meaning
     * changes per item is the defect that is hardest to see: the two agree about
     * nothing and the list looks perfectly well formed. Per-type readers are the
     * way that gets built, when something wants one.
     */
    type: "pick",
    inputs: [],
    outputs: [point("at")],
    params: { ids: "" },
    reads: (params) => pickedIds(params.ids),
    run: ({ params, lookup }) => {
      const ids = pickedIds(params.ids);
      // ⚠ Nothing picked is an EMPTY list, not a refusal: a node just added has
      // no ids yet, and a graph that refused to run until it was filled in would
      // make adding one destroy every other node's geometry until it was.
      if (!ids.length) return { outputs: { at: value("point", []) } };
      if (!lookup) return { refusal: { key: "graph.refuse.pickNoDrawing" } };
      const out: ReturnType<typeof pt>[] = [];
      for (const id of ids) {
        const e = lookup(id);
        if (!e) return { refusal: { key: "graph.refuse.pickGone", params: { id } } };
        if (e.generatedBy)
          return { refusal: { key: "graph.refuse.pickGenerated", params: { id } } };
        const grip = gripPoints(e)[0];
        if (!grip) return { refusal: { key: "graph.refuse.pickNoGrip", params: { id } } };
        out.push(pt(grip.x, grip.y));
      }
      return { outputs: { at: value("point", out) } };
    },
  },
  {
    type: "point",
    inputs: [num("x"), num("y")],
    outputs: [point("point")],
    run: ({ inputs }) => {
      const xs = inputs.x ?? value("number", []);
      const ys = inputs.y ?? value("number", []);
      const m = matchLengths([xs, ys]);
      const out = Array.from({ length: m.count }, (_, i) =>
        pt(Number(itemAt(xs, i)), Number(itemAt(ys, i))),
      );
      return { outputs: { point: value("point", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * §17.6's VISIBILITY, expressed the only way a graph can express it: by
     * making a list EMPTY.
     *
     * ⚠⚠ **It has to gate the INPUT, not the output.** `line` and `circle`
     * author their entities as they run, so a gate downstream of one would
     * suppress a value nobody reads while the geometry it made is already in
     * the drawing. Placed upstream, an empty point list gives `matchLengths` a
     * count of zero and the authoring node makes nothing at all.
     *
     * ⚠ **`on` is a PARAMETER, not an input**, and that is what makes this
     * useful rather than decorative: §17.2's strict matching means a single
     * boolean wired into a list of ten would truncate the list to one item. As a
     * parameter it is also a thing `COMPSTATE` can name — a visibility state is
     * a configuration that turns some gates off, which is why this needs no
     * mechanism of its own.
     *
     * ⚠ Points only for now. Gating a number or a curve is the same ten lines
     * and is not written until something wants it; a node set grows cheaply and
     * a node nobody uses is a thing to keep working forever.
     */
    type: "gate",
    inputs: [point("in")],
    outputs: [point("out")],
    params: { on: true },
    run: ({ inputs, params }) => ({
      outputs: {
        out: params.on ? (inputs.in ?? value("point", [])) : value("point", []),
      },
    }),
  },
  {
    /**
     * ⚠⚠ **It COMPUTES a line; it does not draw one** (§17.3, reversed
     * 2026-09-02). What comes out is entity-shaped geometry on a wire, and a
     * `draw` node is what commits it. Until 2026-09-02 this node authored
     * directly, which is what made `move`, `array` and `offset` impossible: a
     * transform downstream could not un-author what this had already put in the
     * drawing.
     */
    type: "line",
    inputs: [point("start"), point("end")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.start ?? value("point", []);
      const b = inputs.end ?? value("point", []);
      const m = matchLengths([a, b]);
      const curves: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        curves.push(
          makeLine(nextId(), itemAt(a, i) as ReturnType<typeof pt>, itemAt(b, i) as ReturnType<typeof pt>, layerId),
        );
      }
      return { outputs: { curve: value("curve", curves) }, truncated: m.truncated };
    },
  },
  {
    /** Computes a circle; a `draw` node commits it (§17.3). */
    type: "circle",
    inputs: [point("centre"), num("radius")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId, layerId }) => {
      const c = inputs.centre ?? value("point", []);
      const r = inputs.radius ?? value("number", []);
      const m = matchLengths([c, r]);
      const curves: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const radius = Number(itemAt(r, i));
        // A circle of no radius is not a small circle, it is not a circle —
        // §5.1's own refusal, applied where there is nobody to tell.
        if (!(radius > 0)) continue;
        curves.push(makeCircle(nextId(), itemAt(c, i) as ReturnType<typeof pt>, radius, layerId));
      }
      return { outputs: { curve: value("curve", curves) }, truncated: m.truncated };
    },
  },
  {
    /**
     * ARITHMETIC — and until 2026-09-03 the graph had none at all.
     *
     * ⚠⚠ **Eight node types and not one of them added two numbers.** The only
     * computation anywhere was `series`, which produces `start + step * i`. So a
     * component parameter could only ever BE a coordinate or a radius — never
     * half of one, twice one, or one minus another. **§7.4's own worked example
     * — "a door that stretches 36 inches to 42 without distorting its frame" —
     * was unbuildable**, because the panel spans `width - 2 * frame` and there
     * was no way to say so.
     *
     * ⚠ **Division by zero REFUSES rather than producing Infinity.** A NaN or an
     * Infinity on a wire is the invisible failure this project keeps refusing:
     * it flows downstream, `makeCircle` accepts it, and the drawing gets an
     * entity whose bounds poison the R-tree — with nothing anywhere saying why.
     * §5.1's "a circle of no radius is not a small circle" is the same rule.
     */
    type: "math",
    inputs: [num("a"), num("b")],
    outputs: [num("value")],
    params: { op: "add" },
    run: ({ inputs, params }) => {
      const op = String(params.op ?? "add") as MathOp;
      if (!MATH_OPS.includes(op)) {
        return { refusal: { key: "graph.refuse.mathOp", params: { op: String(params.op) } } };
      }
      const a = inputs.a ?? value("number", []);
      const b = inputs.b ?? value("number", []);
      const m = matchLengths([a, b]);
      const out: number[] = [];
      for (let i = 0; i < m.count; i++) {
        const x = Number(itemAt(a, i));
        const y = Number(itemAt(b, i));
        if (op === "divide" && y === 0) {
          return { refusal: { key: "graph.refuse.divideByZero" } };
        }
        out.push(
          op === "add" ? x + y
            : op === "subtract" ? x - y
            : op === "multiply" ? x * y
            : x / y,
        );
      }
      return { outputs: { value: value("number", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A DISPLACEMENT — `vector` was a declared wire kind with nothing producing
     * or consuming it until now.
     *
     * ⚠ **It ships together with `translate` deliberately.** `values.ts` has
     * declared `vector`, `angle`, `string`, `boolean` and `solid` since the
     * graph landed and not one had a door — a wire vocabulary nothing could
     * speak. Adding a producer without a consumer would have made that two
     * dead-ends instead of one, which is the built-and-unreachable shape this
     * repository has now recorded ten times.
     */
    type: "vector",
    inputs: [num("dx"), num("dy")],
    outputs: [vec("vector")],
    run: ({ inputs }) => {
      const dx = inputs.dx ?? value("number", []);
      const dy = inputs.dy ?? value("number", []);
      const m = matchLengths([dx, dy]);
      /**
       * ⚠⚠ **`z: 0`, so this node and `vector3` speak the SAME wire kind.**
       * Giving the two different kinds would force every consumer to branch, or
       * to carry a second port; carrying an explicit zero instead means `move`
       * and `array` read `z` unconditionally and a graph written before
       * 2026-09-07 passes zero — which `translateEntityInWorld` returns
       * untouched. **Byte-identical, with no compatibility code anywhere.**
       */
      const out = Array.from({ length: m.count }, (_, i) => ({
        x: Number(itemAt(dx, i)),
        y: Number(itemAt(dy, i)),
        z: 0,
      }));
      return { outputs: { vector: value("vector", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A displacement with a HEIGHT — §17's only door to the third axis.
     *
     * ⚠⚠ **A SEPARATE NODE rather than a `dz` port on `vector`, and the reason is
     * `evaluate.ts`'s rule rather than taste.** *"An unwired input is an EMPTY
     * list, not a zero"* — and `matchLengths` takes the MINIMUM — so adding a
     * third socket to a shipped node would make every graph already saved with a
     * `vector` in it produce **nothing at all**, with the geometry vanishing and
     * `truncated` the only trace. **A saved node never stored its ports** (the
     * row is `{id, type, params, at}`), so the file format was never the
     * obstacle; evaluation was.
     *
     * ⚠ And they are genuinely two things in this model, which is why the split
     * is not a workaround. `translateEntityInWorld` *decomposes a displacement
     * into the entity's own plane components and one along its normal* — an
     * in-plane displacement and a height are separate quantities everywhere
     * else in Draft, and an entity carries the second as `elevation`.
     *
     * ⚠ Same wire kind as `vector`, deliberately — see its `z: 0`.
     */
    type: "vector3",
    inputs: [num("dx"), num("dy"), num("dz")],
    outputs: [vec("vector")],
    run: ({ inputs }) => {
      const dx = inputs.dx ?? value("number", []);
      const dy = inputs.dy ?? value("number", []);
      const dz = inputs.dz ?? value("number", []);
      // ⚠ All three participate, exactly as `vector`'s two do. §17.2's matching
      // is one rule and a third component is not an exception to it.
      const m = matchLengths([dx, dy, dz]);
      const out = Array.from({ length: m.count }, (_, i) => ({
        x: Number(itemAt(dx, i)),
        y: Number(itemAt(dy, i)),
        z: Number(itemAt(dz, i)),
      }));
      return { outputs: { vector: value("vector", out) }, truncated: m.truncated };
    },
  },
  {
    /** Move a point by a displacement — `vector`'s consumer. */
    type: "translate",
    inputs: [point("point"), vec("by")],
    outputs: [point("point")],
    run: ({ inputs }) => {
      const p = inputs.point ?? value("point", []);
      const v = inputs.by ?? value("vector", []);
      const m = matchLengths([p, v]);
      const out: ReturnType<typeof pt>[] = [];
      for (let i = 0; i < m.count; i++) {
        const a = itemAt(p, i) as ReturnType<typeof pt>;
        const d = itemAt(v, i) as Point3;
        /**
         * ⚠⚠ **REFUSES a displacement with a HEIGHT, rather than dropping it.**
         *
         * A graph point is `{x, y}` and feeds `line`/`circle`/`arc`, which
         * author world-plane entities — **so a height arriving here has nowhere
         * in the model to go.** Adding `d.x`/`d.y` and quietly discarding `d.z`
         * would lose something the drafter typed, which is `offset`'s argument
         * twenty lines below: *"skipping … would truncate everything downstream
         * in silence"*. Same failure, one component instead of one item.
         *
         * ⚠ **Non-zero only, so this is free for everyone else.** A plain
         * `vector` emits `z: 0` and every graph written before 2026-09-07 passes
         * straight through — `translate` is untouched unless `vector3` is wired
         * into it, which was impossible until the same day.
         *
         * ⚠ The message NAMES `move` and `array`, because lifting geometry is
         * exactly what this slice added. A refusal that says "you cannot do
         * this" over a build where you can, one node along, reads as a missing
         * feature rather than as a redirection.
         */
        if (d.z !== 0) {
          // ⚠ `String`, because `Refusal.params` is `Record<string, string>` —
          // and unformatted on purpose: this echoes back the number the drafter
          // wired in, not a measured length, so putting it through the unit
          // formatter would show them a value they never typed.
          return {
            refusal: { key: "graph.refuse.pointHasNoHeight", params: { dz: String(d.z) } },
          };
        }
        out.push(pt(a.x + d.x, a.y + d.y));
      }
      return { outputs: { point: value("point", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * DEGREES in, radians on the wire.
     *
     * ⚠⚠ **The split is the properties palette's own rule, taken deliberately.**
     * `properties.ts` shows a pattern angle in DEGREES because "a palette that
     * showed one angle in radians and another in degrees would be its own
     * defect" — and every angle stored in this engine is radians. So the number
     * a drafter types is degrees and the value on the wire is radians, and the
     * conversion happens once, here, rather than in every node that might
     * consume an angle.
     */
    type: "angle",
    inputs: [num("degrees")],
    outputs: [ang("angle")],
    run: ({ inputs }) => {
      const d = inputs.degrees ?? value("number", []);
      const m = matchLengths([d]);
      const out = Array.from({ length: m.count }, (_, i) => (Number(itemAt(d, i)) * Math.PI) / 180);
      return { outputs: { angle: value("angle", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A point at a distance and a bearing — `angle`'s consumer, and the
     * primitive that makes real geometry expressible.
     *
     * ⚠ Without it a graph can only place things on a rectangular lattice,
     * because `point` takes x and y and nothing converts a bearing into them.
     * Anything radial — a bolt circle, a stair winder, a fan of ribs — needs
     * this and could not be built.
     */
    type: "polar",
    inputs: [point("from"), num("distance"), ang("angle")],
    outputs: [point("point")],
    run: ({ inputs }) => {
      const f = inputs.from ?? value("point", []);
      const d = inputs.distance ?? value("number", []);
      const a = inputs.angle ?? value("angle", []);
      const m = matchLengths([f, d, a]);
      const out = Array.from({ length: m.count }, (_, i) => {
        const base = itemAt(f, i) as ReturnType<typeof pt>;
        const dist = Number(itemAt(d, i));
        const rad = Number(itemAt(a, i));
        return pt(base.x + dist * Math.cos(rad), base.y + dist * Math.sin(rad));
      });
      return { outputs: { point: value("point", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * MOVE — the first node that TRANSFORMS geometry rather than making it, and
     * the reason §17.3's sink exists.
     *
     * ⚠⚠ **This was unbuildable until 2026-09-02.** While every curve node
     * authored as it ran, a move downstream of a `line` could not un-author the
     * line: the drawing got the original AND the copy, which is not what moving
     * something means. Now `line` computes, `move` transforms, and only `draw`
     * commits — so a `line -> move -> draw` chain draws one line, in the moved
     * place.
     *
     * ⚠ Through `translateEntityInWorld`, which is what §16.1's cross-plane
     * STRETCH and the transform commands' ghosting already use — and which ends
     * in `translateEntity`, the same function `MOVE` the command uses. **A
     * second answer to "where does this entity go when it moves" would be wrong
     * for an ellipse or a block reference the day either changed.**
     *
     * ⚠ It said *"through `translateEntity`"* until 2026-09-07 and that stopped
     * being true the moment the vector gained a `z`. The sentence it was
     * defending is unchanged: still one answer, one level further out.
     */
    type: "move",
    inputs: [curve("curve"), vec("by")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const v = inputs.by ?? value("vector", []);
      const m = matchLengths([c, v]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        /**
         * ⚠⚠ **`translateEntityInWorld`, not `translateEntity`** — the vector
         * carries a `z` since 2026-09-07, and a displacement along the world
         * normal IS an elevation. **A graph written before that passes `z: 0`,
         * which this returns untouched**, so nothing in an existing drawing
         * moves by a hair.
         *
         * ⚠ Its tilted-plane branch is UNREACHABLE from here, and that is a
         * property of §17 rather than an oversight: **no node authors a
         * `normal`** and `pick` yields points rather than entities, so every
         * curve in a graph satisfies `isOnWorldPlane`. The decomposition is
         * already correct for a tilted entity and nothing here would change —
         * **this note is what tells the next reader the assumption expired**,
         * on the day some node does author one.
         */
        const d = itemAt(v, i) as Point3;
        out.push(translateEntityInWorld(itemAt(c, i) as Entity, d));
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /** Turn geometry about a centre, by an angle (§17.3). */
    type: "rotate",
    inputs: [curve("curve"), point("centre"), ang("angle")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const o = inputs.centre ?? value("point", []);
      const a = inputs.angle ?? value("angle", []);
      const m = matchLengths([c, o, a]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        out.push(
          rotateEntity(
            itemAt(c, i) as Entity,
            itemAt(o, i) as ReturnType<typeof pt>,
            Number(itemAt(a, i)),
          ),
        );
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /**
     * Reflect geometry across the line through two points.
     *
     * ⚠ TWO POINTS rather than a point and an angle, because that is how
     * §6.5's MIRROR asks and because a mirror line is a thing a drafter can
     * already see: two ends they could have drawn.
     */
    type: "mirror",
    inputs: [curve("curve"), point("from"), point("to")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const a = inputs.from ?? value("point", []);
      const b = inputs.to ?? value("point", []);
      const m = matchLengths([c, a, b]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        out.push(
          mirrorEntity(
            itemAt(c, i) as Entity,
            itemAt(a, i) as ReturnType<typeof pt>,
            itemAt(b, i) as ReturnType<typeof pt>,
          ),
        );
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /**
     * `count` copies along a step vector — the one node that produces MORE
     * items than it consumes.
     *
     * ⚠⚠ **It is not §6.10's ARRAY and does not replace it.** §17.9 refuses
     * "replacing §6.10's ARRAY … a graph could express them; replacing a fast
     * path with a general one is a downgrade for the case that is common" —
     * that refuses taking the COMMAND away, and it says in as many words that a
     * graph could express one. The command keeps its prompts, its own entity
     * type and its history; this is the same idea available to a graph.
     *
     * ⚠ **The expansion is why this node has to exist at all.** §17.2 matches
     * per index and does not broadcast, so one curve against ten vectors gives
     * ONE moved curve — `move` can never make ten of anything. Something had to
     * grow the list, and `series` only grows numbers.
     *
     * ⚠ It is still a flat LIST, so §17.2's no-trees rule is untouched: N
     * curves and a count of 3 give 3N curves in one list, not N branches.
     *
     * ⚠ The count INCLUDES the original, as §6.10's does — an array of 3 is
     * three objects, not four.
     */
    type: "array",
    inputs: [curve("curve"), vec("step")],
    outputs: [curve("curve")],
    params: { count: 3 },
    run: ({ inputs, params, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const v = inputs.step ?? value("vector", []);
      // Clamped as `series`'s is: a count read from a parameter is a number a
      // drafter typed, and a negative or fractional one would either loop
      // forever or author a fraction of an entity.
      const count = Math.max(0, Math.floor(Number(params.count ?? 0)));
      const m = matchLengths([c, v]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const d = itemAt(v, i) as Point3;
        // ⚠ The step scales on ALL THREE components, so three chained `vector3`s
        // give a real 3D grid. With `z: 0` from a plain `vector` this is the
        // arithmetic it always was.
        // ⚠⚠ Still a FLAT LIST, and the count still INCLUDES the original: `k`
        // starts at 0, so the first item is the entity itself, undisplaced.
        for (let k = 0; k < count; k++)
          out.push(translateEntityInWorld(e, { x: d.x * k, y: d.y * k, z: d.z * k }));
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A parallel curve — and the decision this node was waiting on.
     *
     * ⚠⚠ **The SIDE is a point, not the sign of the distance.** `offsetEntity`
     * asks for a THROUGH POINT and refuses a distance that is not positive,
     * because "which side" is not a property of a number — it is a property of
     * where the drafter pointed. Deriving a side from a sign would mean
     * inventing a rule about curve direction that nothing else in Draft has,
     * and §5.13's bulge is the standing warning about reasoning your way to a
     * sign: that argument sounded complete and was backwards.
     *
     * ⚠⚠ **A refusal arrives as a RENDERED sentence and leaves as a KEY plus
     * that sentence.** `OffsetOutcome.reason` is already translated — `t(...)`
     * called inside the function, at the right moment — while §17's refusals
     * must be a key so the surface can render them where `echoInventory` can
     * see the call. Wrapping it preserves both: the reason keeps its own words,
     * and the graph keeps its contract.
     */
    type: "offset",
    inputs: [curve("curve"), num("distance"), point("side")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const d = inputs.distance ?? value("number", []);
      const sp = inputs.side ?? value("point", []);
      const m = matchLengths([c, d, sp]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const r = offsetEntity(
          itemAt(c, i) as Entity,
          Number(itemAt(d, i)),
          itemAt(sp, i) as ReturnType<typeof pt>,
        );
        // ⚠ REFUSES rather than skipping. Skipping shortens the list, and
        // §17.2's per-index matching would then truncate everything downstream
        // in silence — `pick`'s note makes the same argument at length.
        if (!r.ok) return { refusal: { key: "graph.refuse.offsetRefused", params: { reason: r.reason } } };
        out.push(r.entity);
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /**
     * Points spaced along a curve — §5.10's DIVIDE, available to a graph.
     *
     * ⚠ **This is the node that closes the loop.** Every other point producer
     * makes points out of NUMBERS; this one makes them out of GEOMETRY, so a
     * graph can put something at every division of a curve it drew — which is
     * the commonest parametric gesture there is and was impossible before.
     *
     * ⚠ `divideStations` is §5.10's own function. A second answer to "where are
     * the N points along this curve" would disagree with DIVIDE for a spline
     * the day either changed, and a drafter would have no way to tell which.
     */
    type: "divide",
    inputs: [curve("curve")],
    outputs: [point("points"), ang("angle")],
    params: { count: 4 },
    run: ({ inputs, params }) => {
      const c = inputs.curve ?? value("curve", []);
      /**
       * ⚠ Floored, and that IS load-bearing here — unlike the identical-looking
       * line in `series`. `divideStations` rejects a non-integer outright
       * (`!Number.isInteger(n)` returns nothing), so without the floor a count
       * of 3.9 divides a curve into NOTHING rather than into three. Flooring is
       * also what `series` and `array` do with a count, so a drafter gets one
       * answer across all three.
       *
       * ⚠⚠ **No `>= 2` check here, deliberately.** `divideStations` already
       * refuses below two, and a second place deciding what a valid count is
       * would be a second answer to §5.10's own question — the thing this
       * codebase refuses everywhere else. A guard was written here first; a
       * surviving mutant showed it changed nothing, and reading the callee
       * showed why.
       */
      const count = Math.max(0, Math.floor(Number(params.count ?? 0)));
      const points: ReturnType<typeof pt>[] = [];
      const angles: number[] = [];
      for (let i = 0; i < c.items.length; i++) {
        const st = divideStations(itemAt(c, i) as Entity, count);
        if (!st) continue;
        for (const station of st) {
          points.push(pt(station.point.x, station.point.y));
          angles.push(station.angle);
        }
      }
      /**
       * ⚠ TWO outputs, index-aligned, because `Station` already carries the
       * tangent and throwing it away would make "place a rib square to this
       * curve" impossible from a node that had the answer in its hand. Feeding
       * `angle` into `rotate` orients whatever is placed at each division —
       * which is the whole reason a division is worth having.
       */
      return {
        outputs: { points: value("point", points), angle: value("angle", angles) },
      };
    },
  },
  {
    /**
     * How long a curve is (§5.10's own measurement).
     *
     * ⚠ A curve with no length — an infinite construction line, a hatch — is
     * SKIPPED rather than refusing, which is the opposite of `offset`'s rule
     * above and deliberate: `offset` is asked to MAKE something and cannot,
     * while this is asked to MEASURE and the honest answer for an xline is that
     * there is not one. The list shortens, and `matchLengths` reports it
     * downstream as a truncation.
     */
    type: "length",
    inputs: [curve("curve")],
    outputs: [num("length")],
    run: ({ inputs }) => {
      const c = inputs.curve ?? value("curve", []);
      const out: number[] = [];
      for (let i = 0; i < c.items.length; i++) {
        /**
         * ⚠ The null branch is UNREACHABLE from a graph today and is kept
         * anyway. `curveLength` returns null for an entity with no length — an
         * infinite construction line, a hatch — and no node produces either, so
         * a mutant that pushed the null survives the whole suite. Recorded
         * rather than deleted: it is the correct handling the day an `xline`
         * node exists, and a `null` on a number wire would reach `makeCircle`.
         */
        const len = curveLength(itemAt(c, i) as Entity);
        if (len !== null) out.push(len);
      }
      return { outputs: { length: value("number", out) } };
    },
  },
  {
    /** Scale geometry about a centre. Uniform only, as §6.4's SCALE is. */
    type: "scale",
    inputs: [curve("curve"), point("centre"), num("factor")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId }) => {
      const c = inputs.curve ?? value("curve", []);
      const o = inputs.centre ?? value("point", []);
      const f = inputs.factor ?? value("number", []);
      const m = matchLengths([c, o, f]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const factor = Number(itemAt(f, i));
        // ⚠ A factor of zero collapses geometry to a point and a negative one
        // is a mirror wearing a scale's name. §6.4 refuses both; so does this,
        // and it SKIPS rather than refusing because — unlike `offset` — the
        // input is a number the drafter can see and fix on the next pass.
        if (!(factor > 0)) continue;
        /**
         * ⚠⚠ **`scaleEntityInWorld`, and the reason is a divergence MEASURED on
         * 2026-09-07 rather than reasoned about.** A uniform scale about a
         * centre moves a lifted entity's HEIGHT as well as its plan position —
         * `scaleEntityInWorld` computes `origin.z + (h - origin.z) * factor`
         * and plain `scaleEntity` never touches `elevation` at all. **Scaling a
         * line at height 4 by two gave 4 through this node and 8 through
         * SCALE**, which is not a uniform scale in the graph's half.
         *
         * ⚠ **The divergence was CREATED by `vector3` an hour earlier**: until
         * graph entities could carry an elevation, the two functions were
         * identical for every graph, so this line was correct when it was
         * written and became wrong when a type widened underneath it. **Every
         * graph saved before that has no elevation, so this is byte-identical
         * for all of them** — the same bargain `move` takes.
         *
         * ⚠ The centre is a graph POINT, so its z is 0: the scale is about a
         * centre on the ground plane, which is what a 2D socket can express.
         */
        out.push(
          scaleEntityInWorld(
            itemAt(c, i) as Entity,
            { ...(itemAt(o, i) as ReturnType<typeof pt>), z: 0 },
            factor,
          ),
        );
      }
      return { outputs: { curve: value("curve", reid(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A POLYLINE through every point on the wire — the first REDUCTION in the
     * set, and the counterpart to `divide`.
     *
     * ⚠⚠ **It consumes the WHOLE list and makes ONE curve**, where every other
     * node matches per index. That is a different cardinality and it is allowed
     * for the same reason `draw` is: a reduction produces a flat result, so
     * §17.2's no-trees rule is untouched. `matchLengths` is not used here
     * because there is nothing to match — one input, taken entire.
     *
     * ⚠⚠ **The cost is exactly the one §17.2 predicted, and it is worth naming.**
     * Two curves' worth of points on one wire make ONE polyline through all of
     * them, not two. Saying "one polyline per group" is precisely what a data
     * TREE would express, and §17.2 refuses trees — *"a component (§17.6) where
     * a tree would have been"*. So the answer for per-group work is a component,
     * not a branch structure, and this node is where a drafter first meets that
     * bargain.
     *
     * ⚠ Fewer than two points is not a polyline. It makes nothing rather than
     * refusing: an empty list is the ordinary state of a graph mid-build.
     */
    type: "polyline",
    inputs: [point("points")],
    outputs: [curve("curve")],
    params: { closed: false },
    run: ({ inputs, params, nextId, layerId }) => {
      const p = inputs.points ?? value("point", []);
      if (p.items.length < 2) return { outputs: { curve: value("curve", []) } };
      const vertices = p.items.map((v) => {
        const q = v as ReturnType<typeof pt>;
        // ⚠ Bulge zero: a polyline through points is straight between them.
        // §5.15's SKETCH makes the same choice and says why — the curve is in
        // the SAMPLING, not in the arcs.
        return { x: q.x, y: q.y, bulge: 0 };
      });
      const e = makePolyline(nextId(), vertices, params.closed === true, layerId);
      return { outputs: { curve: value("curve", [e]) } };
    },
  },
  {
    /**
     * An arc by centre, radius and two angles (§5.4).
     *
     * ⚠ Angles arrive as §17's `angle` kind, so they are RADIANS on the wire and
     * the `angle` node is what converts a drafter's degrees. `Arc` stores
     * radians too, so nothing converts here — which is the point of having
     * settled that once.
     */
    type: "arc",
    inputs: [point("centre"), num("radius"), ang("start"), ang("end")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId, layerId }) => {
      const c = inputs.centre ?? value("point", []);
      const r = inputs.radius ?? value("number", []);
      const a0 = inputs.start ?? value("angle", []);
      const a1 = inputs.end ?? value("angle", []);
      const m = matchLengths([c, r, a0, a1]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const radius = Number(itemAt(r, i));
        // An arc of no radius is not a small arc — §5.1's rule, and `circle`'s.
        if (!(radius > 0)) continue;
        out.push(
          makeArc(
            nextId(),
            {
              center: itemAt(c, i) as ReturnType<typeof pt>,
              radius,
              startAngle: Number(itemAt(a0, i)),
              endAngle: Number(itemAt(a1, i)),
            },
            layerId,
          ),
        );
      }
      return { outputs: { curve: value("curve", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * A closed rectangle from two opposite corners (§5.5).
     *
     * ⚠ A POLYLINE, as §5.5's RECTANG makes: four vertices and a closed flag,
     * not a fifth repeated point. A rectangle that stored its closure as a
     * duplicate vertex would grip-edit into a shape with two coincident
     * corners.
     */
    type: "rectangle",
    inputs: [point("corner"), point("opposite")],
    outputs: [curve("curve")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.corner ?? value("point", []);
      const b = inputs.opposite ?? value("point", []);
      const m = matchLengths([a, b]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const p0 = itemAt(a, i) as ReturnType<typeof pt>;
        const p1 = itemAt(b, i) as ReturnType<typeof pt>;
        // Zero width or height is a line, not a rectangle. Skipped, as a
        // degenerate circle is.
        if (p0.x === p1.x || p0.y === p1.y) continue;
        out.push(
          makePolyline(
            nextId(),
            [
              { x: p0.x, y: p0.y, bulge: 0 },
              { x: p1.x, y: p0.y, bulge: 0 },
              { x: p1.x, y: p1.y, bulge: 0 },
              { x: p0.x, y: p1.y, bulge: 0 },
            ],
            true,
            layerId,
          ),
        );
      }
      return { outputs: { curve: value("curve", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * §17.2's ESCAPE FROM DATA TREES, and until now it did not exist.
     *
     * ⚠⚠ **§17.2 refuses trees and names this as the answer** — *"a component
     * (§17.6) where a tree would have been"*, and *"nested iteration becomes a
     * component graph invoked per item rather than a branch structure"*. That
     * refusal shipped on 2026-09-01; its replacement did not, so for two days
     * the graph could neither branch NOR nest. **A refusal whose alternative is
     * unbuilt is not a design, it is a gap with a rationale attached.**
     *
     * ⚠ **One instance PER INDEX**, which is what "invoked per item" means. The
     * parameter values arrive as a list, and the component is evaluated once
     * for each — so ten widths draw ten widgets, each at its own size. That is
     * the nested iteration §17.2 traded trees away for.
     *
     * ⚠ **The parameter is named by a PARAM, its values come from a WIRE.** A
     * component may declare many parameters and a node cannot grow a socket per
     * definition; naming one and driving it is the shape that works for every
     * definition without the node knowing anything about them.
     *
     * ⚠ **A missing definition REFUSES rather than drawing nothing**, for
     * `pick`'s reason: drawing nothing is indistinguishable from a graph that
     * is still being built, and the drafter has no way to tell which.
     */
    type: "component",
    inputs: [num("value")],
    outputs: [curve("curve")],
    params: { name: "", parameter: "" },
    run: ({ inputs, params, definition }) => {
      const id = String(params.name ?? "").trim();
      // Nothing named yet is the ordinary state of a node just added.
      if (!id) return { outputs: { curve: value("curve", []) } };
      /**
       * ⚠⚠ No reader means this graph IS a component definition's, and
       * `componentContents` passes none on purpose. Refusing here is what makes
       * the recursion impossible rather than merely unlikely.
       */
      if (!definition) return { refusal: { key: "graph.refuse.componentNested" } };
      const def = definition(id);
      if (!def) return { refusal: { key: "graph.refuse.componentGone", params: { id } } };

      const key = String(params.parameter ?? "").trim();
      const vals = inputs.value ?? value("number", []);
      const out: Entity[] = [];
      // ⚠ With no parameter named, ONE instance at the definition's own
      // defaults — which is what a drafter means by dropping a component in.
      const runs = key ? vals.items.length : 1;
      for (let i = 0; i < runs; i++) {
        const ref = key ? { params: { [key]: Number(itemAt(vals, i)) } } : {};
        out.push(...componentContents(def, ref));
      }
      return { outputs: { curve: value("curve", out) } };
    },
  },
  {
    /**
     * §16.11's EXTRUDE — and the first node that makes a SOLID.
     *
     * ⚠⚠ **`solid` has been a declared wire kind with no door since the graph
     * landed**, alongside `string` and `boolean`. A vocabulary nothing could
     * speak. This opens it, and it is the seam between §17 and §16: a graph can
     * now drive a body, which is most of what a Grasshopper user comes for.
     *
     * ⚠⚠ **`profileId` is DETACHED, and that is not a shortcut.** The profile
     * arriving on the wire is COMPUTED, not committed — only `draw` puts
     * anything in the drawing — so there is no entity for the solid to point
     * at, and storing an id that resolves to nothing would be a dangling
     * reference that survives into the file. `DETACHED_PROFILE` is the shipped
     * word for exactly that state. The consequence is honest and worth knowing:
     * a node-made extrusion is not associative to its profile the way a
     * command-made one is — **the GRAPH is its history instead**, and changing
     * the number that made the profile regenerates the solid.
     *
     * ⚠ **An open curve REFUSES rather than being skipped.** §16.11's command
     * refuses one too, and the reason it matters more here is that a graph
     * gives no other feedback: a line wired into an extrude would otherwise
     * produce nothing, forever, with the drafter looking at a correct-seeming
     * graph. `offset` follows the same rule for the same reason.
     */
    type: "extrude",
    inputs: [curve("curve"), num("height")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height ?? value("number", []);
      const m = matchLengths([c, h]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return { refusal: { key: "graph.refuse.extrudeOpen", params: { type: e.type } } };
        }
        const height = Number(itemAt(h, i));
        // A height of zero is not a thin solid, it is a profile — §16.11's own
        // refusal, applied where there is nobody to tell.
        if (!height) continue;
        const at = profileBase(loop);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, loop),
            height,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    /**
     * §17.3's SINK — the node that puts computed geometry in the drawing.
     *
     * ⚠⚠ **The whole reason the graph can have transforms.** Every other curve
     * node computes and passes along; this is the only one that commits. A
     * `move` between a `line` and a `draw` therefore draws the moved line and
     * not the original, which is what a drafter means by moving something and
     * what was impossible while every node authored as it ran.
     *
     * ⚠ **It has no outputs, and that is deliberate.** A `draw` whose output
     * could be consumed would let a drafter build a chain in which geometry is
     * committed halfway along, which is the ambiguity this model exists to
     * remove. It is a leaf, always.
     *
     * ⚠ **It does not re-mint ids.** The geometry arriving already carries ids
     * from whichever node computed it, and `evaluateGraph` stamps `generatedBy`
     * on the way out — so the id a committed entity ends up with is the one its
     * PRODUCER minted. That is harmless because §17.3 re-mints everything on
     * every pass anyway, and it keeps this node from having to know how.
     */
    type: "draw",
    inputs: [curve("curve"), sol("solid")],
    outputs: [],
    /**
     * ⚠ TWO sockets, ONE sink. A solid is committed the same way a curve is,
     * and a second `drawSolid` node would be a second answer to "what puts
     * geometry in the drawing" — the thing §17.3 exists to have exactly one of.
     *
     * ⚠ No `matchLengths` here: a sink does not pair its inputs, it commits
     * everything that reaches it. Wiring only one socket is the ordinary case.
     */
    run: ({ inputs }) => ({
      entities: [
        ...((inputs.curve?.items ?? []) as Entity[]),
        ...((inputs.solid?.items ?? []) as Entity[]),
      ],
    }),
  },
];

const BY_TYPE = new Map(NODE_TYPES.map((t) => [t.type, t]));
export const nodeTypeOf = (type: string): NodeType | undefined => BY_TYPE.get(type);

/**
 * Every entity the graph reads, by node key — §3.10's edges for §17.
 *
 * ⚠ Keyed `node:<id>` because §17.1 makes node ids a namespace in the SAME
 * graph, beside `block:<id>`. That is what lets moving a picked line reach the
 * graph through the pass that already makes a dimension follow what it measures,
 * with no second observer mechanism.
 */
export function graphReads(graph: NodeGraph): { node: string; ids: readonly string[] }[] {
  const out: { node: string; ids: readonly string[] }[] = [];
  for (const n of graph.nodes) {
    const def = nodeTypeOf(n.type);
    if (!def?.reads) continue;
    /**
     * ⚠ The type's DEFAULTS under the instance's overrides, the same merge
     * `evaluateGraph` does. A node whose parameter has never been set reads the
     * default, and asking `n.params` alone would miss it.
     *
     * ⚠⚠ **Currently unobservable, and said so rather than left to look
     * tested.** `pick` is the only reading type and its default is `""`, which
     * yields no ids either way — a mutant dropping the merge survives the whole
     * suite. It stays because the alternative is a divergence from what
     * `evaluateGraph` does with the same two objects, which would be a latent
     * defect waiting for the first reading node with a non-empty default.
     */
    const ids = def.reads({ ...(def.params ?? {}), ...n.params });
    out.push({ node: nodeKey(n.id), ids });
  }
  return out;
}
