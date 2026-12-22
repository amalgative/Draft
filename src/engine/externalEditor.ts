export const EXTERNAL_EDITOR_PRESETS = [
  "system",
  "vscode",
  "cursor",
  "zed",
  "sublime",
  "codium",
  "custom",
] as const;

export type ExternalEditorPreset = (typeof EXTERNAL_EDITOR_PRESETS)[number];

/**
 * Resolve the executable command string for a chosen external code editor.
 * Returns `""` for `"system"` (OS default handler).
 */
export function resolveEditorCommand(
  preset: ExternalEditorPreset,
  customCmd: string,
): string {
  switch (preset) {
    case "system":
      return "";
    case "vscode":
      return "code";
    case "cursor":
      return "cursor";
    case "zed":
      return "zed";
    case "sublime":
      return "subl";
    case "codium":
      return "codium";
    case "custom":
      return customCmd.trim();
  }
}
