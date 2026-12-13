import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  FEED_CHANNELS,
  FEED_FILE_PATTERN,
  OLD_FEED_URL,
  PUBLIC_REPOSITORY,
  SAFE_ASSET_NAME,
  assetUrl,
  dlRedirectHtaccess,
  feedTag,
  updaterEndpoint,
  uploadName,
  versionTag,
} from "./releaseLayout.mjs";
import { feedsFor } from "./versionStrings.mjs";
import { runUnless } from "../src/testing/privateFixtures";

/**
 * `tools/releaseLayout.mjs` — where a release lives on GitHub Releases (since 2026-10-27),
 * an artefact's upload name, and the redirect that keeps installed copies updating.
 *
 * The script-driven tests (`publish.feeds.test.ts`, `publish.github.test.ts`) prove
 * `publish.mjs` USES these. This file proves what they SAY.
 */

/** Every feed file `publish.mjs`'s UPDATABLE table can write. */
const FEED_FILES = ["linux-x86_64.json", "windows-x86_64.json", "darwin-x86_64.json", "darwin-aarch64.json"];

describe("⛔ uploadName: an AppImage loses its `_X.Y.Z_`, and nothing else does", () => {
  const v = "0.6.6";

  it("⛔ the AppImage's upload name carries no version", () => {
    expect(uploadName("Amalgative Draft_0.6.6_amd64.AppImage", v)).toBe("Amalgative-Draft_amd64.AppImage");
  });

  it("⚠ CONTROLS — every other artefact: spaces go, the version stays", () => {
    for (const [local, key] of [
      ["Amalgative Draft_0.6.6_amd64.deb", "Amalgative-Draft_0.6.6_amd64.deb"],
      ["Amalgative Draft-0.6.6-1.x86_64.rpm", "Amalgative-Draft-0.6.6-1.x86_64.rpm"],
      ["Amalgative Draft_0.6.6_x64-setup.exe", "Amalgative-Draft_0.6.6_x64-setup.exe"],
      ["Amalgative Draft_0.6.6_x64_en-US.msi", "Amalgative-Draft_0.6.6_x64_en-US.msi"],
      ["Amalgative Draft_0.6.6_aarch64.dmg", "Amalgative-Draft_0.6.6_aarch64.dmg"],
      ["Amalgative Draft_aarch64.app.tar.gz", "Amalgative-Draft_aarch64.app.tar.gz"],
      // The Tauri 1 updater archive is not the file a tester keeps.
      ["Amalgative Draft_0.6.6_amd64.AppImage.tar.gz", "Amalgative-Draft_0.6.6_amd64.AppImage.tar.gz"],
    ] as const) {
      expect(uploadName(local, v), local).toBe(key);
      // ⛔ And GitHub keeps every one of them as it is: a renamed asset is a feed naming nothing.
      expect(SAFE_ASSET_NAME.test(key), key).toBe(true);
      expect(SAFE_ASSET_NAME.test(`${key}.sig`), `${key}.sig`).toBe(true);
    }
  });

  it("⚠ removes THIS version only, as a whole token, once", () => {
    // Another version's AppImage is left exactly as it is — the stale-leftover guard refuses it.
    expect(uploadName("Amalgative Draft_0.6.5_amd64.AppImage", v)).toBe("Amalgative-Draft_0.6.5_amd64.AppImage");
    // Not a substring match: 0.6.6 must not eat part of 10.6.6 or 0.6.66.
    expect(uploadName("App_10.6.6_amd64.AppImage", v)).toBe("App_10.6.6_amd64.AppImage");
    expect(uploadName("App_0.6.66_amd64.AppImage", v)).toBe("App_0.6.66_amd64.AppImage");
    // Already version-less: unchanged, and idempotent.
    const once = uploadName("Amalgative Draft_0.6.6_amd64.AppImage", v);
    expect(uploadName(once, v)).toBe(once);
  });

  it("⚠ CONTROL — SAFE_ASSET_NAME refuses what GitHub would rename", () => {
    for (const bad of ["Amalgative Draft_amd64.AppImage", "Draft (1).AppImage", "Draft#1.exe", "Draft_é.deb", ".hidden"]) {
      expect(SAFE_ASSET_NAME.test(bad), bad).toBe(false);
    }
  });
});

describe("⛔ the addresses: one repository, a tag per version, a release per channel's feed", () => {
  it("⛔ the endpoint a beta build polls is the beta feed's release, in Tauri's placeholders", () => {
    expect(PUBLIC_REPOSITORY).toBe("amalgative/Draft");
    expect(updaterEndpoint("beta")).toBe("https://github.com/amalgative/Draft/releases/download/updates-beta/{{target}}-{{arch}}.json");
    expect(assetUrl(versionTag("0.6.6-beta"), "Amalgative-Draft_amd64.AppImage")).toBe(
      "https://github.com/amalgative/Draft/releases/download/v0.6.6-beta/Amalgative-Draft_amd64.AppImage",
    );
  });

  /**
   * ⛔ `release.mjs` tags `v<canonical>`; a version's release must be on THAT tag, or a tag
   * push would publish into a release nobody's feed names.
   */
  it("⛔ a version's tag is release.mjs's own `v<canonical>`", () => {
    const release = readFileSync(resolve(__dirname, "release.mjs"), "utf8");
    expect(release).toMatch(/run\("git", \["tag", "-a", `v\$\{to\}`/);
    expect(versionTag("0.6.6-beta")).toBe("v0.6.6-beta");
  });

  it("⛔ every feed a channel writes is one FEED_CHANNELS names — the redirect covers each", () => {
    for (const channel of ["dev", "beta", "rc", "release"]) {
      for (const feed of feedsFor(channel)) expect(FEED_CHANNELS, `${channel} writes ${feed}`).toContain(feed);
    }
    expect(feedTag("beta")).toBe("updates-beta");
  });
});

/**
 * ⛔⛔ **THE REDIRECT THAT KEEPS EVERY INSTALLED COPY UPDATING.** Copies up to 0.6.5 poll the
 * old address, compiled in; the owner puts `dlRedirectHtaccess()` on that server. These read
 * its `RedirectMatch` back and apply it the way mod_alias does (the pattern against the whole
 * URL path, `$n` from its groups) — so the text the owner pastes is the text tested.
 */
describe("⛔⛔ the old feed address redirects to the new feed, file for file", () => {
  const text = dlRedirectHtaccess();
  const line = text.split("\n").find((l) => l.startsWith("RedirectMatch "));
  const m = line ? /^RedirectMatch 302 "([^"]+)" "([^"]+)"$/.exec(line) : null;
  const redirect = (path: string): string | null => {
    const re = new RegExp(m![1]!);
    const hit = re.exec(path);
    return hit ? m![2]!.replace(/\$(\d)/g, (_, n: string) => hit[Number(n)] ?? "") : null;
  };

  it("⚠ the instrument: one RedirectMatch, temporary, read whole", () => {
    expect(line, text).toBeDefined();
    expect(m, line).not.toBeNull();
    expect(text.match(/^RedirectMatch /gm)).toHaveLength(1);
  });

  it("⛔⛔ 0.6.5's own endpoint, for every platform, lands on exactly the endpoint new builds poll", () => {
    // ⚠ A LITERAL: the endpoint compiled into v0.6.5-beta (its tauri.conf.json), never derived.
    const shipped = "https://dl.amalgative.com/draft/beta/{{target}}-{{arch}}.json";
    for (const file of FEED_FILES) {
      const target = file.replace(/\.json$/, "");
      const oldPath = new URL(shipped.replace("{{target}}-{{arch}}", target)).pathname;
      expect(redirect(oldPath), oldPath).toBe(updaterEndpoint("beta").replace("{{target}}-{{arch}}", target));
    }
  });

  it("⛔ every channel's feed, every feed file — the same file in that channel's release", () => {
    for (const channel of FEED_CHANNELS) {
      for (const file of FEED_FILES) {
        const oldPath = new URL(OLD_FEED_URL.replace("<channel>", channel).replace("<file>", file)).pathname;
        expect(redirect(oldPath), oldPath).toBe(assetUrl(feedTag(channel), file));
        expect(new RegExp(FEED_FILE_PATTERN).test(file), file).toBe(true);
      }
    }
  });

  it("⚠ CONTROLS — the version folders, the pointer, a signature and another product are NOT redirected", () => {
    for (const path of [
      "/draft/0.6.5-beta/Amalgative-Draft_amd64.AppImage",
      "/draft/0.6.5-beta/Amalgative-Draft_amd64.AppImage.sig",
      "/draft/latest.json",
      "/draft/beta/linux-x86_64.json.sig",
      "/draft/beta/latest.json",
      "/draft/stable/linux-x86_64.json",
      "/redline/beta/linux-x86_64.json",
      "/x/draft/beta/linux-x86_64.json",
    ]) {
      expect(redirect(path), path).toBeNull();
    }
  });
});

/**
 * ⚠ The owner's instructions carry the redirect as text to paste. They are internal
 * (`docs/internal/`, not in the public copy), so this skips there.
 */
const SETUP = resolve(__dirname, "../docs/internal/PUBLIC_REPO_SETUP.md");
runUnless(!existsSync(SETUP) && "docs/internal/ is not in this copy (the public snapshot keeps it private)").it(
  "⛔ PUBLIC_REPO_SETUP.md carries dlRedirectHtaccess() byte for byte",
  () => {
    expect(readFileSync(SETUP, "utf8")).toContain(dlRedirectHtaccess());
  },
);
