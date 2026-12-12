import { t } from "../i18n/t";
import { plotInkOf, type PlotSettings, type PlotSetup } from "./common/plotDialogModel";

/**
 * The presets PUBLISH's "this preset for all" offers — every listed drawing's,
 * and the active one's.
 *
 * ⚠⚠ **Two drawings may each have a preset of the same NAME and different
 * settings** (2026-10-06). The first version offered the name once and took
 * whichever drawing was read first, so a drafter choosing "Check plot" could
 * get the OTHER drawing's check plot with nothing on screen saying so. A name
 * that collides is now offered once PER DRAWING, labelled with the drawing it
 * comes from; a name only one drawing has keeps its plain label.
 */
export interface PresetSource {
  /** Identity — the drawing's path, or its name when it has none. */
  readonly from: string;
  /** What the label calls the drawing. */
  readonly label: string;
  readonly setups: readonly PlotSetup[];
}

export interface PresetChoice {
  /** Unique per drawing and name — the dropdown's value. */
  readonly key: string;
  readonly name: string;
  readonly label: string;
  /** The preset's settings, without its library name and DEFAULT flag. */
  readonly settings: PlotSettings;
}

/** A setup's settings without the two fields that make it a library row. */
export function settingsOf(setup: PlotSetup): PlotSettings {
  const { name: _n, default: _d, ...settings } = setup;
  void _n;
  void _d;
  return settings;
}

export function presetChoices(sources: readonly PresetSource[]): PresetChoice[] {
  const seen = new Set<string>();
  const unique = sources.filter((s) => !seen.has(s.from) && (seen.add(s.from), true));
  const holders = new Map<string, number>();
  for (const s of unique) {
    for (const name of new Set(s.setups.map((p) => p.name))) holders.set(name, (holders.get(name) ?? 0) + 1);
  }
  const out: PresetChoice[] = [];
  for (const s of unique) {
    for (const setup of s.setups) {
      const collides = (holders.get(setup.name) ?? 0) > 1;
      out.push({
        key: `${s.from}\u0000${setup.name}`,
        name: setup.name,
        label: collides
          ? t("publish.settings.presetFrom", { name: setup.name, drawing: s.label })
          : t("publish.settings.preset", { name: setup.name }),
        settings: settingsOf(setup),
      });
    }
  }
  return out;
}

/**
 * The same settings, however they were written — key order and absent fields
 * do not count, and `monochrome` is derived from the ink on every write.
 */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k, x]) => x !== undefined && k !== "monochrome")
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, canonical(x)]),
    );
  }
  return v;
}

export function sameSettings(a: PlotSettings, b: PlotSettings): boolean {
  // The ink resolved the way every reader resolves it, so an old record that
  // says only `monochrome: true` matches the same preset written with its ink.
  const norm = (s: PlotSettings) => JSON.stringify(canonical({ ...s, ink: plotInkOf(s) }));
  return norm(a) === norm(b);
}

/** The choice a list's own preset IS, or undefined when no drawing offers it. */
export function choiceFor(
  choices: readonly PresetChoice[],
  chosen: { readonly name: string; readonly settings: PlotSettings },
): PresetChoice | undefined {
  return choices.find((c) => c.name === chosen.name && sameSettings(c.settings, chosen.settings));
}
