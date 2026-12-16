import { afterEach, describe, expect, it } from "vitest";
import { foundMessage } from "./pluginsCommand";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * What PLUGINS tells a drafter about the files it found and loaded.
 *
 * `usePluginHost` in `src/plugins/usePluginHost.ts` (wired from `src/ui/App.tsx`)
 * runs accepted plugins inside sandboxed Web Workers with static audit preflight
 * and hash-pinned first-read consent (`pluginConsentStore`).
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
  it("reports loaded plugin count cleanly in English", () => {
    for (const n of [1, 3]) {
      const said = foundMessage(n);
      expect(said).toContain(String(n));
      expect(said).toMatch(/loaded/i);
      expect(said).not.toMatch(/does not run plugins/);
    }
    expect(foundMessage(0)).toBe("No plugins found.");
  });

  it("says the same in French", () => {
    setLanguageSource(() => "fr-FR");
    for (const n of [1, 3]) {
      const said = foundMessage(n);
      expect(said).toContain(String(n));
      expect(said).toMatch(/charg/i);
      expect(said).not.toMatch(/n'exécute pas encore/);
    }
    expect(foundMessage(0)).toBe("Aucune extension trouvée.");
  });

  it("wires usePluginHost into App.tsx and calls loadPlugins from usePluginHost.ts", () => {
    const hostFile = Object.entries(SOURCES).find(([p]) => p.endsWith("/plugins/usePluginHost.ts"));
    expect(hostFile, "usePluginHost.ts exists").toBeDefined();
    expect(code(hostFile![1])).toMatch(/\bloadPlugins\s*\(/);

    const appCallers = Object.entries(SOURCES)
      .filter(([p]) => !p.includes(".test.") && !p.includes("/plugins/"))
      .filter(([, src]) => /\busePluginHost\s*\(/.test(code(src)))
      .map(([p]) => p);
    expect(appCallers.some((p) => p.endsWith("/ui/App.tsx"))).toBe(true);
  });
});
