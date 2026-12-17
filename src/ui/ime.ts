import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * True while an Input Method Editor (IME) is actively composing text — Japanese
 * Kanji conversion, Chinese Pinyin, Korean Hangul, dead keys.
 *
 * Pressing Enter to confirm an IME candidate or Escape to abort composition
 * belongs to the IME, not to Draft's command line or shortcut router. Checking
 * `isComposing`, `key === "Process"`, `keyCode === 229`, and a local
 * `composingFlag` (updated on `compositionstart` / `compositionend`) covers both
 * Chromium/Linux and WKWebView/Safari ordering quirks.
 */
export function isImeComposing(
  e: KeyboardEvent | ReactKeyboardEvent,
  composingFlag = false,
): boolean {
  if (composingFlag) return true;
  const native = "nativeEvent" in e ? e.nativeEvent : e;
  if (native.isComposing) return true;
  if (e.key === "Process") return true;
  const code = "keyCode" in native ? native.keyCode : 0;
  return code === 229;
}
