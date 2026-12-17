import type { StringKey } from "./catalog";

/** ⚠ The tag is what is STORED, so it must not change once a build has shipped. */
export type LanguageTag =
  | "en-US"
  | "en-GB"
  | "fr-FR"
  /* ⚠ PREVIEWS since 2026-10-02 — machine-drafted, offered with a mark, kept
     out of the OS auto-pick. See `previewBecause` and `MACHINE_DRAFTED_PREVIEW`. */
  | "de-DE"
  | "es-ES"
  | "it-IT"
  | "nl-NL"
  | "pt-BR"
  | "ja-JP"
  | "zh-CN"
  | "zh-TW"
  | "ko-KR"
  | "ar-SA"
  | "pl-PL"
  | "sv-SE"
  | "nb-NO"
  | "da-DK"
  | "tr-TR"
  | "vi-VN"
  | "hi-IN"
  | "he-IL";

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

export type LanguageOverlay = Partial<Record<StringKey, string>>;

export interface LanguageMeta {
  readonly tag: LanguageTag;
  /** Writing direction of the UI chrome; defaults to `"ltr"` when omitted. */
  readonly dir?: "ltr" | "rtl";
  /** Dominant script family for font/IME tuning. */
  readonly script?: "latin" | "cjk" | "hangul" | "cyrillic" | "arabic" | "devanagari" | "hebrew";
  /**
   * Whether a drafter may CHOOSE it.
   *
   * ⚠⚠ **A language that does not cover the catalogue must not be offered.** The
   * fallback is silent — a missing key renders English with nothing said — so an
   * incomplete language is an app that is half in another tongue and never says
   * why. `offered: false` keeps it reachable for development and out of the
   * chooser, exactly as `stage: "planned"` does for panels.
   */
  readonly offered?: boolean;
  /**
   * ⚠⚠ **WHY it is not offered. REQUIRED whenever `offered` is false**, and
   * `i18n.test.ts` refuses a hold-back without one.
   */
  readonly notOfferedBecause?: string;
  /**
   * ⚠⚠⚠ **PRESENT = OFFERED AS A PREVIEW, and the value says why.** The
   * ruling of 2026-10-02: the five machine-drafted languages are offered as
   * previews — shown in the chooser, clearly marked, fixed as testers
   * report — and a native review later makes each a full language.
   */
  readonly previewBecause?: string;
  /**
   * ⚠ The name in its OWN language, which is what a chooser has to show: a
   * reader looking for their language cannot find it under an English name they
   * do not read.
   */
  readonly endonym: string;
  /**
   * Which plural form a count takes.
   *
   * ⚠⚠ **English and French disagree at ZERO.** English: *"0 pixels"*, plural.
   * French: *"0 pixel"*, singular. Absent means the English rule, which is right
   * for the canonical and for `en-GB`.
   */
  readonly plural?: (n: number) => PluralCategory;
  /**
   * Lightweight copy of `overlay["language.label.preview"]` so `languageLabel()`
   * can show preview marks synchronously in the chooser before a language overlay
   * chunk has been loaded on demand. Checked against the overlay by `languagePreview.test.ts`.
   */
  readonly previewLabelTemplate?: string;
}

export const DEFAULT_LANGUAGE: LanguageTag = "en-US";

export const SCAFFOLD = "Packaged so a translation can drop in; no overlay written yet.";

export const AWAITING_NATIVE_REVIEW =
  "Machine-drafted in full; held back until a native speaker has reviewed it.";

export const MACHINE_DRAFTED_PREVIEW =
  "Machine-drafted in full and offered as a marked preview; a native review makes it a full language.";

/** ⚠ `en-US` FIRST — it is the default and the fallback for every other. */
export const LANGUAGE_METAS: readonly LanguageMeta[] = [
  {
    tag: "en-US",
    endonym: "English (American)",
  },
  {
    tag: "en-GB",
    endonym: "English (British)",
  },
  {
    tag: "fr-FR",
    endonym: "Français",
    // ⚠ Zero is SINGULAR in French. This one line is the reason the rule belongs
    // on the language: nothing in the calling code has to know it.
    plural: (n) => (n === 0 || n === 1 ? "one" : "other"),
  },
  {
    tag: "de-DE",
    endonym: "Deutsch",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (Vorabversion)",
  },
  {
    tag: "es-ES",
    endonym: "Español",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (versión preliminar)",
  },
  {
    tag: "it-IT",
    endonym: "Italiano",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (versione preliminare)",
  },
  {
    tag: "nl-NL",
    endonym: "Nederlands",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (voorlopige versie)",
  },
  {
    tag: "pt-BR",
    endonym: "Português (Brasil)",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} — versão preliminar",
    // ⚠ Zero is SINGULAR in Brazilian Portuguese, as in French. Delete this line
    // for pt-PT, where it is plural as in English.
    plural: (n) => (n === 0 || n === 1 ? "one" : "other"),
  },
  {
    tag: "ja-JP",
    endonym: "日本語",
    script: "cjk",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language}（プレビュー）",
    plural: () => "other",
  },
  {
    tag: "zh-CN",
    endonym: "简体中文",
    script: "cjk",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language}（预览版）",
    plural: () => "other",
  },
  {
    tag: "ko-KR",
    endonym: "한국어",
    script: "hangul",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (미리보기)",
    plural: () => "other",
  },
  {
    tag: "ar-SA",
    endonym: "العربية",
    dir: "rtl",
    script: "arabic",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (معاينة)",
    plural: (n) => (n === 1 ? "one" : "other"),
  },
  {
    tag: "zh-TW",
    endonym: "繁體中文",
    script: "cjk",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language}（預覽版）",
    plural: () => "other",
  },
  {
    tag: "pl-PL",
    endonym: "Polski",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (podgląd)",
  },
  {
    tag: "sv-SE",
    endonym: "Svenska",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (förhandsversion)",
  },
  {
    tag: "nb-NO",
    endonym: "Norsk (Bokmål)",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (forhåndsvisning)",
  },
  {
    tag: "da-DK",
    endonym: "Dansk",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (forhåndsvisning)",
  },
  {
    tag: "tr-TR",
    endonym: "Türkçe",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (önizleme)",
  },
  {
    tag: "vi-VN",
    endonym: "Tiếng Việt",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (bản xem trước)",
  },
  {
    tag: "hi-IN",
    endonym: "हिन्दी",
    script: "devanagari",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (पूर्वावलोकन)",
  },
  {
    tag: "he-IL",
    endonym: "עברית",
    dir: "rtl",
    script: "hebrew",
    previewBecause: MACHINE_DRAFTED_PREVIEW,
    previewLabelTemplate: "{language} (תצוגה מקדימה)",
  },
];

export const OFFERED_LANGUAGES: readonly LanguageMeta[] = LANGUAGE_METAS.filter(
  (l) => l.offered !== false,
);

export const isPreview = (l: LanguageMeta): boolean =>
  l.offered !== false && l.previewBecause !== undefined;

export function reviewedLanguage(
  tag: LanguageTag,
  langs: readonly LanguageMeta[] = LANGUAGE_METAS,
): LanguageTag {
  const def = langs.find((l) => l.tag === tag);
  return def && isPreview(def) ? DEFAULT_LANGUAGE : tag;
}

export const isSpellingOverlay = (tag: string): boolean =>
  tag !== DEFAULT_LANGUAGE && tag.split("-")[0] === DEFAULT_LANGUAGE.split("-")[0];

export function effectiveLanguage(
  stored: string,
  langs: readonly LanguageMeta[] = LANGUAGE_METAS,
): LanguageTag {
  const def = langs.find((l) => l.tag === stored);
  return def && def.offered !== false ? def.tag : DEFAULT_LANGUAGE;
}

export function systemLanguage(langs: readonly LanguageMeta[] = LANGUAGE_METAS): LanguageTag {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const tags: readonly string[] = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
  const offered = langs.filter((l) => l.offered !== false && !isPreview(l));
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) continue;
    const exact = offered.find((l) => l.tag.toLowerCase() === tag.toLowerCase());
    if (exact) return exact.tag;
    const base = tag.split("-")[0]!.toLowerCase();
    // ⚠ The default first, so `en-AU` is `en-US` and not list order.
    if (DEFAULT_LANGUAGE.split("-")[0]!.toLowerCase() === base) return DEFAULT_LANGUAGE;
    const sameBase = offered.find((l) => l.tag.split("-")[0]!.toLowerCase() === base);
    if (sameBase) return sameBase.tag;
  }
  return DEFAULT_LANGUAGE;
}

export function languageMeta(tag: string): LanguageMeta {
  return LANGUAGE_METAS.find((l) => l.tag === tag) ?? LANGUAGE_METAS[0]!;
}

/* ── Dynamic overlay registry & loader ────────────────────────────────────── */

const overlays = new Map<LanguageTag, LanguageOverlay>([["en-US", {}]]);
const inFlight = new Map<LanguageTag, Promise<void>>();
let rev = 0;
const listeners = new Set<() => void>();

/** Store a loaded (or preloaded) overlay and notify subscribers. */
export function registerOverlay(tag: LanguageTag, overlay: LanguageOverlay): void {
  if (overlays.get(tag) === overlay) return;
  overlays.set(tag, overlay);
  rev++;
  for (const fn of listeners) fn();
}

export function isLanguageLoaded(tag: LanguageTag): boolean {
  return overlays.has(tag);
}

/**
 * Overlay entries currently loaded for `tag`.
 * When `tag`'s full overlay chunk is not yet loaded, falls back to a minimal
 * shim carrying `language.label.preview` if declared on metadata so choosers
 * render preview marks synchronously without waiting for every preview chunk.
 */
export function loadedOverlay(tag: LanguageTag): LanguageOverlay {
  const loaded = overlays.get(tag);
  if (loaded) return loaded;
  const meta = languageMeta(tag);
  return meta.previewLabelTemplate ? { "language.label.preview": meta.previewLabelTemplate } : {};
}

export function overlayRevision(): number {
  return rev;
}

export function subscribeOverlayLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function importOverlay(tag: LanguageTag): Promise<{ readonly OVERLAY: LanguageOverlay }> | null {
  switch (tag) {
    case "en-US":
      return null;
    case "en-GB":
      return import("./overlays/en-GB");
    case "fr-FR":
      return import("./overlays/fr-FR");
    case "de-DE":
      return import("./overlays/de-DE");
    case "es-ES":
      return import("./overlays/es-ES");
    case "it-IT":
      return import("./overlays/it-IT");
    case "nl-NL":
      return import("./overlays/nl-NL");
    case "pt-BR":
      return import("./overlays/pt-BR");
    case "ja-JP":
      return import("./overlays/ja-JP");
    case "zh-CN":
      return import("./overlays/zh-CN");
    case "ko-KR":
      return import("./overlays/ko-KR");
    case "ar-SA":
      return import("./overlays/ar-SA");
    case "zh-TW":
      return import("./overlays/zh-TW");
    case "pl-PL":
      return import("./overlays/pl-PL");
    case "sv-SE":
      return import("./overlays/sv-SE");
    case "nb-NO":
      return import("./overlays/nb-NO");
    case "da-DK":
      return import("./overlays/da-DK");
    case "tr-TR":
      return import("./overlays/tr-TR");
    case "vi-VN":
      return import("./overlays/vi-VN");
    case "hi-IN":
      return import("./overlays/hi-IN");
    case "he-IL":
      return import("./overlays/he-IL");
  }
}

/** Lazily load and register the overlay chunk for `tag` if not already present. */
export function ensureLanguageLoaded(tag: LanguageTag): Promise<void> {
  if (overlays.has(tag)) return Promise.resolve();
  const pending = inFlight.get(tag);
  if (pending) return pending;
  const loader = importOverlay(tag);
  if (!loader) {
    registerOverlay(tag, {});
    return Promise.resolve();
  }
  const p = loader
    .then((mod) => {
      registerOverlay(tag, mod.OVERLAY);
    })
    .finally(() => {
      inFlight.delete(tag);
    });
  inFlight.set(tag, p);
  return p;
}
