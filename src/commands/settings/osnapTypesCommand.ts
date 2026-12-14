import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SNAPS, type SnapKind, type SnapSettings } from "../../engine/snap/snap";
import { SNAP_CATALOG, SNAP_TIER_ORDER } from "../../engine/snap/snapCatalog";
import { isColor } from "./snapColorCommand";
import { t, tIn, tPlural } from "../../i18n/t";
import { DEFAULT_LANGUAGE } from "../../i18n/localeMeta";
import type { StringKey } from "../../i18n/catalog";

/**
 * OSNAPS (`OS`) — the per-type object snap toggles (spec.md §2.5, §15).
 *
 * **§2.5 asks for two toggles and only one existed**: "a global on/off (F3) plus
 * an independent per-type toggle". The master is `OSNAP`/F3 and has been there
 * since Phase 0; the per-type flags were READ by the snap engine on every
 * pointer move and WRITTEN by nothing, so a drafter whose Nearest kept swallowing
 * an endpoint had no way to turn it off. That is the same "readable and
 * unsettable" shape the audit that produced `GRIDUNIT` found, and this is the
 * second sweep of it.
 *
 * **§15's table promises `OS` for "OSNAP settings"**, and `OS` was not an alias
 * of anything — it reached the master toggle by PREFIX, since `OSNAP` starts
 * with it. So a drafter typing the documented `OS` got a blunt on/off for the
 * whole feature rather than the settings the table names. That is the seventh
 * time §15 has promised something the implementation answered differently, and
 * the second where another command was quietly answering to the name.
 *
 * **It LOOPS until Escape**, which is what makes it the dialog §10 says a prompt
 * has to be: a drafter opening this is usually turning two or three types off,
 * and a command that had to be re-invoked between them would be a checkbox that
 * closes its own window after every click.
 */

/** The twelve types, in §2.5's own tier order, with the keyword a drafter types. */
/**
 * The twelve types, in §2.5's own tier order.
 *
 * ⚠⚠ **The LABELS come from `snapCatalog.ts` now, and they used to be a second
 * copy.** This list said `Center` while Settings said `Center` — and because
 * the label here is also the KEYWORD a drafter types, the panel was teaching a
 * spelling this prompt would not accept. A second list of names is a second
 * place for a name to be wrong.
 *
 * ⚠ The ORDER stays here: it is §2.5's tier order and it is this surface's own
 * presentation choice, unlike the names.
 */
/**
 * ⚠ A FUNCTION, not a constant: the labels are translated now, and a module-level
 * array would freeze them in whatever language happened to load first.
 */
const types = (): { kind: SnapKind; label: string }[] =>
  SNAP_TIER_ORDER.map((kind) => ({ kind, label: SNAP_CATALOG[kind].label }));

/**
 * The KEYWORD for a snap type — always canonical, never translated.
 *
 * ⚠⚠ **A prompt keyword is TYPED INPUT, so it belongs in the same category as a
 * command name and an alias: English in every language.** This was got wrong
 * first and driving caught it. Translating the labels made British offer
 * *"Center"* and then refuse `Center`, because `ctx.getString` matches against
 * its own `keywords` array before any code here runs.
 *
 * ⚠ **Offering BOTH forms was the obvious repair and is worse.** English and
 * British differ on one word, but French differs on nearly all — a drafter there
 * would face twenty-four keywords for twelve snaps.
 *
 * ⚠ So the split is: **the prompt takes canonical, the ECHO shows translated.**
 * A French drafter reads *"Accrochages : Extrémité on…"* and types `Endpoint`,
 * exactly as they type `LINE` rather than `LIGNE`.
 */
const keywordFor = (kind: SnapKind): string =>
  tIn(DEFAULT_LANGUAGE, `snap.${kind}.label` as StringKey);

function matchType(typed: string): { kind: SnapKind; label: string } | undefined {
  const want = typed.trim().toLowerCase();
  return types().find((ty) => keywordFor(ty.kind).toLowerCase() === want);
}

/** Every kind, so a table that grows cannot silently leave one unreachable. */
const MISSING = (Object.keys(DEFAULT_SNAPS) as SnapKind[]).filter(
  (k) => !types().some((ty) => ty.kind === k),
);
if (MISSING.length) {
  // A snap kind added to the engine and not to this table would be exactly the
  // defect this command exists to fix, so it fails loudly at load rather than
  // being discovered by the drafter who wanted to turn it off.
  console.warn(`OSNAPS is missing a toggle for: ${MISSING.join(", ")}`);
}

const state = (on: boolean) => t(on ? "osnaps.state.on" : "osnaps.state.off");

export const osnapTypesCommand: CommandDef = {
  id: "settings.osnaps",
  title: "Object Snap Types",
  aliases: ["osnaps", "os"],

  async run(ctx) {
    for (;;) {
      const store = useSettingsStore.getState();
      const snaps = store.drafting.snaps;

      ctx.echo(
        t("osnaps.list", {
          list: types()
            .map((ty) => `${ty.label} ${state(snaps[ty.kind])}`)
            .join(", "),
        }),
      );
      /**
       * ⚠ The two VALUES that shape the same aid, reported beside the switches.
       *
       * Requested 2026-08-20: OSNAPS could serve command-line users, and could
       * offer the aperture and snapcolor options as well. Before this a typed
       * user needed three commands to set up object snap; the status bar's menu
       * offered all three as rows, which is the same directory problem one level
       * up. One command owns the concern now, and the menu lists the SWITCHES —
       * which is what a right-click is actually for.
       */
      ctx.echo(
        t("osnaps.values", {
          aperture: store.drafting.aperturePx,
          marker: store.drafting.snapMarkerColor || t("osnaps.marker.theme"),
        }),
      );
      // Said every time rather than once, because it is the reason a drafter who
      // has just turned Endpoint ON would still see no marker. The master is a
      // separate toggle by §2.5's own design, not a bug to be worked around here.
      if (!store.drafting.osnap) {
        ctx.echo(t("osnaps.masterOff"));
      }

      const res = await ctx.getString({
        prompt: t("osnaps.prompt.type"),
        keywords: [...SNAP_TIER_ORDER.map(keywordFor), "All", "None", "Aperture", "Color"],
        validate: () => t("osnap.validate.type"),
      });
      if (res.kind !== "keyword") return;

      /**
       * ⚠ Both of these RETURN TO THE LOOP rather than ending the command, which
       * is the same reason the type toggles do: a drafter setting object snap up
       * is usually changing two or three things, and a command that closed after
       * each one would be a dialog that shuts its own window on every click.
       */
      if (res.keyword === "Aperture") {
        const cur = store.drafting.aperturePx;
        const got = await ctx.getValue({
          prompt: t("aperture.prompt.pick", { current: cur }),
          defaultValue: cur,
          // ⚠ The SAME bounds APERTURE enforces. An aperture near the size of the
          // pane catches everything on screen, so every click becomes ambiguous.
          validate: (v) => (v >= 1 && v <= 50 ? null : t("aperture.validate.range")),
        });
        if (got.kind === "value") {
          useSettingsStore.getState().setDrafting({ aperturePx: got.value });
          // ⚠ tPlural, not a template: English says "0 pixels", French "0 pixel".
          ctx.echo(tPlural("aperture.set", got.value));
        }
        continue;
      }

      if (res.keyword === "Color") {
        const cur = store.drafting.snapMarkerColor;
        const got = await ctx.getString({
          // ⚠ The SAME two keys `SNAPCOLOR` uses. This prompt was a verbatim
          // duplicate of that command's — the shape that shipped "1 pixels".
          prompt: cur
            ? t("snapColor.prompt.pick", { current: cur })
            : t("snapColor.prompt.pickTheme"),
          keywords: ["Reset"],
          validate: (v) =>
            isColor(v) ? null : t("snapColor.validate.color"),
        });
        if (got.kind === "keyword" && got.keyword === "Reset") {
          useSettingsStore.getState().setDrafting({ snapMarkerColor: "" });
          ctx.echo(t("snapColor.theme"));
        } else if (got.kind === "string") {
          useSettingsStore.getState().setDrafting({ snapMarkerColor: got.value.trim() });
          ctx.echo(t("snapColor.set", { color: got.value.trim() }));
        }
        continue;
      }

      if (res.keyword === "All" || res.keyword === "None") {
        const on = res.keyword === "All";
        const next = Object.fromEntries(
          types().map((ty) => [ty.kind, on]),
        ) as unknown as SnapSettings;
        useSettingsStore.getState().setDrafting({ snaps: next });
        ctx.echo(t("osnaps.allTurned", { state: state(on) }));
        continue;
      }

      const type = matchType(res.keyword);
      if (!type) continue;
      const on = !snaps[type.kind];
      // A NEW object rather than a mutation: the store compares by reference to
      // decide what re-renders, and editing the existing one in place would flip
      // the flag without the canvas noticing until something else repainted.
      useSettingsStore.getState().setDrafting({ snaps: { ...snaps, [type.kind]: on } });
      ctx.echo(t("osnaps.oneTurned", { name: type.label, state: state(on) }));
    }
  },
};
