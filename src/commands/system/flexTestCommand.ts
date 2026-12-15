import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { SystemDefinition } from "../../engine/system/systemDefinition";
import {
  DEFAULT_BETWEEN,
  DEFAULT_THRESHOLD_MS,
  flexBlocks,
  runFlexHarness,
  type FlexFinding,
  type FlexReport,
  type FlexSample,
  type SolidProblem,
} from "../../engine/system/flexHarness";
import { asDefinition } from "../../engine/system/systemParameters";
import { problemText } from "../block/componentParamCommand";
import { bindingMessage, nameOf, valueText } from "./flexCommands";

/**
 * **FLEXTEST — §6's harness, run on the open system, reported**
 * (*Draft — System Definition Spec* §6, §8).
 *
 * ⚠⚠ **It CHANGES NOTHING.** The harness is pure (`runFlexHarness`): the
 * drawing, its record, its graph, its handle sequence and its undo stack are
 * as they were, so running it is not an edit and asks nothing on close.
 *
 * ⚠⚠ **What it did not check, it says.** §6.2's constraint and reference-plane
 * checks are §4's, and §4 is not built; nested cycles through other systems
 * need §7's library. Each is a line in the report, so "no errors" is never
 * read as those passing.
 *
 * ⚠ **The headless entry point is `runFlexHarness`**; this is its command-line
 * form, so a script can type `FLEXTEST` and Enter and read the log. §6.3's CI
 * runner over a folder of `.amsys` files is not built (`docs/internal/RELEASE.md`).
 */

/** How a sample is named in the report — the parameter moved, or the configuration. */
function sampleText(def: SystemDefinition, s: FlexSample): string {
  switch (s.label.kind) {
    case "defaults":
      return t("system.flexTest.sample.defaults");
    case "parameter": {
      const p = def.parameters.find((x) => x.id === (s.label as { id: string }).id);
      return t("system.flexTest.sample.parameter", {
        name: p ? nameOf(p) : s.label.id,
        value: valueText(def, s.label.id, s.label.value),
      });
    }
    case "configuration":
      return t("system.flexTest.sample.configuration", { name: s.label.name });
  }
}

/** A manifold problem in words. */
function solidText(problem: SolidProblem): string {
  switch (problem) {
    case "selfIntersecting":
      return t("system.flexTest.solid.selfIntersecting");
    case "degenerate":
      return t("system.flexTest.solid.degenerate");
    case "open":
      return t("system.flexTest.solid.open");
    case "notFinite":
      return t("system.flexTest.solid.notFinite");
  }
}

const paramName = (def: SystemDefinition, id: string): string => {
  const p = def.parameters.find((x) => x.id === id);
  return p ? nameOf(p) : id;
};

/**
 * One finding as one line.
 *
 * ⚠ Every branch a whole `ctx.echo(t(…))` with its parameters written out —
 * `echoInventory` reads the call form and `placeholdersAgree` the parameters.
 */
function echoFinding(ctx: CommandContext, def: SystemDefinition, f: FlexFinding, threshold: number): void {
  switch (f.check) {
    case "regenerate":
      ctx.echo(
        t("system.flexTest.regenerate", { sample: sampleText(def, f.sample), why: t(f.refusal.key, f.refusal.params) }),
        "error",
      );
      return;
    case "empty":
      ctx.echo(t("system.flexTest.empty", { sample: sampleText(def, f.sample) }), "error");
      return;
    case "formula":
      if (f.problem) {
        ctx.echo(
          t("system.flexTest.formula", {
            name: paramName(def, f.parameter),
            why: problemText(asDefinition(def), f.problem),
          }),
          "error",
        );
      } else {
        ctx.echo(
          t("system.flexTest.formulaAt", {
            name: paramName(def, f.parameter),
            sample: f.sample ? sampleText(def, f.sample) : "",
          }),
          "error",
        );
      }
      return;
    case "manifold":
      ctx.echo(
        t("system.flexTest.manifold", {
          solid: f.solid,
          sample: sampleText(def, f.sample),
          why: solidText(f.problem),
        }),
        "error",
      );
      return;
    case "nested":
      ctx.echo(t("system.flexTest.nested", { cycle: f.cycle.join(" → ") }), "error");
      return;
    case "constraint":
      ctx.echo(
        t("system.flexTest.constraint", {
          sample: sampleText(def, f.sample),
          ids: f.conflictingIds.join(", ") || "-",
        }),
        "error",
      );
      return;
    case "consumer": {
      const p = def.parameters.find((x) => x.id === f.parameter)!;
      if (f.binding) ctx.echo(t("system.flexTest.consumerBinding", { why: bindingMessage(p, f.binding) }));
      else ctx.echo(t("system.flexTest.consumer", { name: nameOf(p) }));
      return;
    }
    case "slow":
      ctx.echo(
        t("system.flexTest.slow", { ms: Math.round(f.ms), sample: sampleText(def, f.sample), threshold }),
      );
      return;
    case "configuration":
      ctx.echo(t("system.flexTest.configuration", { name: f.configuration, id: f.parameter }));
      return;
  }
}

/** The whole report, in order: the verdict line, errors, warnings, what was not sampled or checked. */
export function echoReport(ctx: CommandContext, def: SystemDefinition, r: FlexReport, threshold: number): void {
  const errors = r.findings.filter((f) => f.severity === "error");
  const warnings = r.findings.filter((f) => f.severity === "warning");
  ctx.echo(
    t("system.flexTest.header", {
      name: def.meta.name,
      samples: tPlural("system.count.samples", r.samples.length),
      errors: tPlural("system.count.errors", errors.length),
      warnings: tPlural("system.count.warnings", warnings.length),
    }),
  );
  for (const f of errors) echoFinding(ctx, def, f, threshold);
  for (const f of warnings) echoFinding(ctx, def, f, threshold);
  for (const u of r.unsampled) {
    const name = paramName(def, u.parameter);
    switch (u.reason) {
      case "derived":
        ctx.echo(t("system.flexTest.unsampled.derived", { name }));
        break;
      case "choice":
        ctx.echo(t("system.flexTest.unsampled.choice", { name }));
        break;
      case "text":
        ctx.echo(t("system.flexTest.unsampled.text", { name }));
        break;
      case "noRange":
        ctx.echo(t("system.flexTest.unsampled.noRange", { name }));
        break;
    }
  }
  // ⚠ Only when it could matter: a file whose framework holds dimensions may
  // have parameters that THEY read, and this build does not read them.
  if (warnings.some((f) => f.check === "consumer") && def.framework.dimensions.length) {
    ctx.echo(t("system.flexTest.dimensionsNotRead"));
  }
  for (const n of r.notChecked) {
    switch (n) {
      case "constraints":
        ctx.echo(t("system.flexTest.notChecked.constraints"));
        break;
      case "referencePlanes":
        ctx.echo(t("system.flexTest.notChecked.referencePlanes"));
        break;
      case "nestedLibrary":
        ctx.echo(t("system.flexTest.notChecked.nestedLibrary"));
        break;
    }
  }
  if (flexBlocks(r)) ctx.echo(t("system.flexTest.fails", { name: def.meta.name }), "error");
  else ctx.echo(t("system.flexTest.passes", { name: def.meta.name }));
}

/** Ask for a whole number of at least `min`, Enter keeping `current`. Null on a cancel. */
async function askWhole(ctx: CommandContext, prompt: string, current: number, min: number): Promise<number | null> {
  const res = await ctx.getValue({
    prompt,
    defaultValue: current,
    validate: (v) => (Number.isInteger(v) && v >= min ? null : t("system.validate.wholeAtLeast", { min })),
  });
  if (res.kind === "cancelled") return null;
  return res.kind === "value" ? res.value : current;
}

/**
 * FLEXTEST — §6's harness. Enter runs it; `Samples` and `Threshold` set
 * §6.1's sample count between min and max and §6.2's slow threshold first.
 *
 * ⚠ Both are per RUN, not stored: §6 makes them configurable and says nothing
 * of where they live, and a value kept in the file would be a field Build
 * reads for no reason. Recorded as a question in `docs/internal/RELEASE.md`.
 */
export const flexTestCommand: CommandDef = {
  id: "system.flexTest",
  title: "Flex Test",
  aliases: ["flextest"],

  async run(ctx) {
    const def = ctx.drawing.system;
    if (!def) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    let between = DEFAULT_BETWEEN;
    let threshold = DEFAULT_THRESHOLD_MS;
    for (;;) {
      const res = await ctx.getString({
        prompt: t("system.prompt.flexTest", { samples: tPlural("system.count.samples", between), threshold }),
        keywords: ["Run", "Samples", "Threshold"],
        defaultValue: "Run",
        validate: () => t("system.validate.flexTestOption"),
      });
      if (res.kind === "cancelled") return;
      const word = res.kind === "keyword" ? res.keyword : res.value;
      if (word === "Samples") {
        const n = await askWhole(ctx, t("system.prompt.flexBetween", { current: between }), between, 0);
        if (n === null) return;
        between = n;
        continue;
      }
      if (word === "Threshold") {
        const n = await askWhole(ctx, t("system.prompt.flexThreshold", { current: threshold }), threshold, 1);
        if (n === null) return;
        threshold = n;
        continue;
      }
      break;
    }
    const drawing = ctx.drawing;
    const report = runFlexHarness({
      system: def,
      graph: drawing.nodeGraph(),
      constraints: drawing.constraints(),
      entities: [...drawing.modelSpace().all()],
      layerId: drawing.activeLayer,
      lookup: (id) => drawing.get(id),
      definition: (id) => drawing.block(id),
      between,
      thresholdMs: threshold,
    });
    echoReport(ctx, def, report, threshold);
  },
};
