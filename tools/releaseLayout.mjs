/**
 * Where a Draft release lives on GitHub Releases, as functions a test can call.
 *
 * ⚠⚠ **Decided 2026-10-27: installers and update feeds move to GitHub Releases on the
 * public repository** (github.com/amalgative/Draft). Until then `tools/publish.mjs` uploaded
 * to dl.amalgative.com and this file was `dlLayout.mjs`, which carried that server's
 * `.htaccess`. The upload NAME rule below is unchanged; what changed is the address.
 *
 *     releases/download/v<canonical>/<artefact>               a version's release: immutable
 *     releases/download/updates-<channel>/<target>-<arch>.json   an update feed: rewritten each publish
 *
 * ⚠ `publish.mjs` is a top-level script — importing it runs a publish — so everything whose
 * exact TEXT matters lives here: the repository, the tag names, the asset URL, the endpoint
 * `version-sync.mjs` writes into `tauri.conf.json`, an artefact's upload name, and the
 * redirect that keeps already-installed copies updating.
 *
 * ## Why a feed is its own release, and not `releases/latest`
 *
 * GitHub's `releases/latest/download/…` follows the newest release that is NOT a
 * pre-release. Every 0.6.x build is a beta, published as a pre-release so it never becomes
 * "Latest" — so `latest` would find nothing (404) for as long as Draft is in beta, and when
 * a plain release did exist it would hide every later beta from a beta install. The channel
 * model `publish.mjs` already has (`feedsFor`: a beta install reads `beta`, which a release
 * is ALSO written into) needs one fixed address per channel, so each channel's feed is a
 * standing pre-release, `updates-<channel>`, whose assets `publish.mjs` replaces. It is a
 * pointer, never a version: its tag names no build.
 */

/** The public repository the releases live in. */
export const PUBLIC_REPOSITORY = "amalgative/Draft";

const RELEASES = `https://github.com/${PUBLIC_REPOSITORY}/releases`;

/** A version's release tag — the same `v<canonical>` that `release.mjs` cuts. */
export const versionTag = (canonical) => `v${canonical}`;

/** A channel's update-feed release tag. */
export const feedTag = (channel) => `updates-${channel}`;

/** The download URL of an asset of a release. */
export const assetUrl = (tag, name) => `${RELEASES}/download/${tag}/${name}`;

/** The page of a release, for people (the feed's `notes`, the release's own text). */
export const releasePage = (tag) => `${RELEASES}/tag/${tag}`;

/**
 * **The updater endpoint a build on `channel` polls** — `version-sync.mjs` writes it into
 * `tauri.conf.json`. `{{target}}` and `{{arch}}` are Tauri's, substituted by the client, and
 * produce `publish.mjs`'s feed names (`linux-x86_64`).
 * ⚠ It redirects (302 to the asset store), and tauri-plugin-updater 2.10.1 follows it:
 * its client is reqwest 0.13's default `ClientBuilder`, whose policy follows up to 10.
 */
export const updaterEndpoint = (channel) => assetUrl(feedTag(channel), "{{target}}-{{arch}}.json");

/**
 * **The name an artefact is UPLOADED under** — the asset's name in its release.
 *
 * Two things happen to the local filename on the way:
 * 1. spaces become hyphens (Tauri names bundles after `productName`, which has a space).
 *    ⚠ On GitHub this is not cosmetic: GitHub RENAMES an uploaded asset whose name has a
 *    space (to a dot), so the feed would name a URL that does not exist. `publish.mjs`
 *    refuses any upload name outside `SAFE_ASSET_NAME` for the same reason;
 * 2. ⛔ **an AppImage loses its version** — decided 2026-10-01. The updater replaces an
 *    AppImage IN PLACE and keeps the name the tester downloaded, so a file fetched as
 *    `…_0.6.4_amd64.AppImage` goes on carrying "0.6.4" through every update after it.
 *    A name with no version in it cannot go stale.
 *
 * ⚠⚠ **ONLY IN THE UPLOAD NAME — the bundle keeps its versioned name ON DISK.** Every
 * local guard in `publish.mjs` reads the local name: the stale-leftover check
 * (`VERSIONS_IN_NAME`) compares only names that CARRY a version, so a version-less local
 * name would walk straight past the check that stops an older build being published under
 * this version. The version's RELEASE still names the build, so the asset stays unique:
 * `v0.6.6-beta/Amalgative-Draft_amd64.AppImage`.
 * ⚠ **Only the AppImage.** The `.deb`, `.rpm`, the Windows installers and the dmg are not
 * updated in place, and their names are what a tester sees in a downloads folder.
 * ⚠ Its `.sig` follows it (the caller appends `.sig` to this name), and the Tauri 1
 * updater archive `…AppImage.tar.gz` is left alone — nobody keeps that file.
 *
 * @param {string} localName the file's own name, as built
 * @param {string} version   `version.json`'s plain `X.Y.Z`
 */
export function uploadName(localName, version) {
  const clean = localName.replace(/\s+/g, "-").replace(/-+/g, "-");
  if (!/\.AppImage$/.test(clean)) return clean;
  const token = `_${version}_`;
  // ⚠ The version as a whole `_X.Y.Z_` token, once. A name that does not carry THIS version
  // is left exactly as it is — the stale-leftover guard refuses it before anything uploads.
  return clean.includes(token) ? clean.replace(token, "_") : clean;
}

/**
 * The characters an asset name may hold and reach GitHub unchanged. GitHub replaces others
 * (a space becomes a dot) without saying so, and the feed would then name a missing file.
 */
export const SAFE_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

/**
 * **The name of an update feed file** — `<target>-<arch>.json` (`linux-x86_64.json`,
 * `darwin-aarch64.json`). One pattern, used by the redirect below and tested against every
 * feed `publish.mjs` writes.
 */
export const FEED_FILE_PATTERN = String.raw`^(linux|windows|darwin)-[A-Za-z0-9_]+\.json$`;

/** The channels a feed can exist for (`versionStrings.mjs`'s `feedsFor` writes these). */
export const FEED_CHANNELS = ["beta", "rc", "release", "dev"];

/** The endpoint installed copies up to 0.6.5 poll, with `<channel>` and `<file>` in it. */
export const OLD_FEED_URL = "https://dl.amalgative.com/draft/<channel>/<file>";

/**
 * **`draft/.htaccess` on dl.amalgative.com, from the move on** — the redirect that keeps
 * every already-installed copy updating (decided 2026-10-27: the owner adds a redirect on his
 * hosting rather than the feeds being written in two places).
 *
 * Installed copies up to 0.6.5 poll `https://dl.amalgative.com/draft/<channel>/<target>-<arch>.json`
 * and can never be told otherwise: the endpoint is compiled into them. Each such request is
 * sent to the same feed file on GitHub, `updates-<channel>/<target>-<arch>.json`, which
 * `publish.mjs` writes and new builds poll directly.
 *
 * ⚠ `RedirectMatch` (mod_alias), not `RewriteRule`: in an `.htaccess` it is matched against
 * the WHOLE URL path (`/draft/beta/…`), so the file works wherever in the site it sits, and it
 * needs no `RewriteEngine`.
 * ⚠ 302, not 301: a temporary redirect is never cached as permanent, so it can be taken back.
 * The updater follows either (reqwest 0.13's default policy, up to 10 hops; this is one, and
 * GitHub's own 302 to its asset store is the second).
 * ⚠ ONLY the feed paths. The version folders (`draft/0.6.5-beta/…`) stay where they are: the
 * 0.6.5 feed names them, and a build that already downloaded one verified those bytes.
 * ⚠ The `latest.json` block is the one the old publisher wrote (the download buttons on
 * amalgative.com read that file until they are pointed elsewhere); nothing writes it now.
 */
export function dlRedirectHtaccess() {
  const channels = FEED_CHANNELS.join("|");
  const file = FEED_FILE_PATTERN.slice(1, -1); // the same file names, without the anchors
  return [
    "# dl.amalgative.com/draft/.htaccess",
    "# Draft's update feeds moved to GitHub Releases on 2026-10-27. Copies installed before then",
    "# poll draft/<channel>/<target>-<arch>.json here; each request is sent to the same feed on",
    "# GitHub. Generated by tools/releaseLayout.mjs (dlRedirectHtaccess); change it there.",
    `RedirectMatch 302 "^/draft/(${channels})/(${file})$" "${assetUrl("updates-$1", "$2")}"`,
    "",
    "# The download pointer the old publisher wrote. amalgative.com's buttons read it from",
    "# another origin until they are pointed at GitHub; nothing rewrites it any more.",
    "<IfModule mod_headers.c>",
    '  <Files "latest.json">',
    '    Header set Access-Control-Allow-Origin "https://amalgative.com"',
    '    Header set Cache-Control "no-cache"',
    "  </Files>",
    "</IfModule>",
    "",
  ].join("\n");
}
