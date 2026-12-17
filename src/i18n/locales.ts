import { OVERLAY as EN_GB_OVERLAY } from "./overlays/en-GB";
import { OVERLAY as FR_FR_OVERLAY } from "./overlays/fr-FR";
import { OVERLAY as DE_DE_OVERLAY } from "./overlays/de-DE";
import { OVERLAY as ES_ES_OVERLAY } from "./overlays/es-ES";
import { OVERLAY as IT_IT_OVERLAY } from "./overlays/it-IT";
import { OVERLAY as NL_NL_OVERLAY } from "./overlays/nl-NL";
import { OVERLAY as PT_BR_OVERLAY } from "./overlays/pt-BR";
import { OVERLAY as JA_JP_OVERLAY } from "./overlays/ja-JP";
import { OVERLAY as ZH_CN_OVERLAY } from "./overlays/zh-CN";
import { OVERLAY as KO_KR_OVERLAY } from "./overlays/ko-KR";
import { OVERLAY as AR_SA_OVERLAY } from "./overlays/ar-SA";
import { OVERLAY as ZH_TW_OVERLAY } from "./overlays/zh-TW";
import { OVERLAY as PL_PL_OVERLAY } from "./overlays/pl-PL";
import { OVERLAY as SV_SE_OVERLAY } from "./overlays/sv-SE";
import { OVERLAY as NB_NO_OVERLAY } from "./overlays/nb-NO";
import { OVERLAY as DA_DK_OVERLAY } from "./overlays/da-DK";
import { OVERLAY as TR_TR_OVERLAY } from "./overlays/tr-TR";
import { OVERLAY as VI_VN_OVERLAY } from "./overlays/vi-VN";
import { OVERLAY as HI_IN_OVERLAY } from "./overlays/hi-IN";
import { OVERLAY as HE_IL_OVERLAY } from "./overlays/he-IL";
import {
  AWAITING_NATIVE_REVIEW,
  DEFAULT_LANGUAGE,
  LANGUAGE_METAS,
  MACHINE_DRAFTED_PREVIEW,
  SCAFFOLD,
  effectiveLanguage,
  isPreview,
  isSpellingOverlay,
  registerOverlay,
  reviewedLanguage,
  systemLanguage,
  type LanguageMeta,
  type LanguageOverlay,
  type LanguageTag,
} from "./localeMeta";

export {
  AWAITING_NATIVE_REVIEW,
  DEFAULT_LANGUAGE,
  MACHINE_DRAFTED_PREVIEW,
  SCAFFOLD,
  effectiveLanguage,
  isPreview,
  isSpellingOverlay,
  reviewedLanguage,
  systemLanguage,
  type LanguageMeta,
  type LanguageOverlay,
  type LanguageTag,
};

export interface LanguageDef extends LanguageMeta {
  /** Keys whose text differs from the canonical US. Absent = use canonical. */
  readonly overlay: LanguageOverlay;
}

const OVERLAY_BY_TAG: Readonly<Record<LanguageTag, LanguageOverlay>> = {
  "en-US": {},
  "en-GB": EN_GB_OVERLAY,
  "fr-FR": FR_FR_OVERLAY,
  "de-DE": DE_DE_OVERLAY,
  "es-ES": ES_ES_OVERLAY,
  "it-IT": IT_IT_OVERLAY,
  "nl-NL": NL_NL_OVERLAY,
  "pt-BR": PT_BR_OVERLAY,
  "ja-JP": JA_JP_OVERLAY,
  "zh-CN": ZH_CN_OVERLAY,
  "ko-KR": KO_KR_OVERLAY,
  "ar-SA": AR_SA_OVERLAY,
  "zh-TW": ZH_TW_OVERLAY,
  "pl-PL": PL_PL_OVERLAY,
  "sv-SE": SV_SE_OVERLAY,
  "nb-NO": NB_NO_OVERLAY,
  "da-DK": DA_DK_OVERLAY,
  "tr-TR": TR_TR_OVERLAY,
  "vi-VN": VI_VN_OVERLAY,
  "hi-IN": HI_IN_OVERLAY,
  "he-IL": HE_IL_OVERLAY,
};

for (const meta of LANGUAGE_METAS) {
  if (meta.tag !== "en-US") registerOverlay(meta.tag, OVERLAY_BY_TAG[meta.tag]);
}

/** ⚠ `en-US` FIRST — it is the default and the fallback for every other. */
export const LANGUAGES: readonly LanguageDef[] = LANGUAGE_METAS.map((meta) => ({
  ...meta,
  overlay: OVERLAY_BY_TAG[meta.tag],
}));

/**
 * The languages a drafter may actually pick.
 *
 * ⚠ `en-US` is always offered — it is the catalogue and cannot be incomplete.
 */
export const OFFERED_LANGUAGES: readonly LanguageDef[] = LANGUAGES.filter(
  (l) => l.offered !== false,
);

export function coverage(tag: LanguageTag, keys: readonly string[]): number {
  if (tag === DEFAULT_LANGUAGE) return 1;
  const o = languageDef(tag).overlay as Record<string, string | undefined>;
  if (keys.length === 0) return 1;
  return keys.filter((k) => o[k] !== undefined).length / keys.length;
}

export function languageDef(tag: string): LanguageDef {
  return LANGUAGES.find((l) => l.tag === tag) ?? LANGUAGES[0]!;
}
