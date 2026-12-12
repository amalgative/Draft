import { afterEach, describe, expect, it } from "vitest";
import { foundMessage } from "./pluginsCommand";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * What PLUGINS tells a drafter about the files it found.
 *
 * ⚠⚠ **It said "{count} plugins loaded." while nothing loaded.** No plugin host
 * runs — nothing outside `src/plugins/` calls `loadPlugins` — so the count was
 * of files LISTED, and the sentence claimed they were running.
 *
 * ⚠ The command itself cannot be driven to that line here: `readPluginFolder`
 * answers `no-host` without Tauri, so the message is tested directly and the
 * FACT it depends on is pinned by a source scan below.
 */

const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Comments removed, so a sentence ABOUT `loadPlugins(` does not count as a call. */
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

afterEach(() => resetLanguageSource());

describe("PLUGINS' count", () => {
  it("says the plugins were FOUND and that Draft does not run them, in English", () => {
    for (const n of [1, 3]) {
      const said = foundMessage(n);
      expect(said).toContain(String(n));
      expect(said).not.toMatch(/loaded/i);
      expect(said).toMatch(/does not run plugins/);
    }
    expect(foundMessage(0)).toBe("No plugins found.");
  });

  it("says the same in French", () => {
    setLanguageSource(() => "fr-FR");
    for (const n of [1, 3]) {
      const said = foundMessage(n);
      expect(said).toContain(String(n));
      expect(said).not.toMatch(/charg/i);
      expect(said).toMatch(/n'exécute pas encore les extensions/);
    }
    expect(foundMessage(0)).toBe("Aucune extension trouvée.");
  });

  it("is still true: no plugin host is wired outside src/plugins/", () => {
    // ⚠⚠ A PIN, and it is meant to go red. The day something outside the plugin
    // module starts plugins, "Draft does not run plugins yet" becomes the lie
    // "plugins loaded" was — change `plugins.echo.found` (and the Plugin folder
    // hint) in the same commit, then delete or invert this.
    const callers = Object.entries(SOURCES)
      .filter(([p]) => !p.includes(".test.") && !p.includes("/plugins/"))
      .filter(([, src]) => /\bloadPlugins?\s*\(/.test(code(src)))
      .map(([p]) => p);
    expect(callers).toEqual([]);
    // The scan is vacuous if it cannot see the loader it is looking for.
    const loader = Object.entries(SOURCES).find(([p]) => p.endsWith("/plugins/pluginLoader.ts"));
    expect(loader, "the glob reaches src/plugins/pluginLoader.ts").toBeDefined();
    expect(code(loader![1])).toMatch(/export async function loadPlugins\s*\(/);
  });
});
