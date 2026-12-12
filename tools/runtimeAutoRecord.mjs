/**
 * Record a NEW AppImage runtime automatically, when — and only when — every fact about it can be read
 * from a primary source and nothing about its licences has changed. Ruled 2026-10-20.
 *
 * ⚠⚠ **WHY THIS EXISTS.** appimagetool downloads type2-runtime's MOVING `continuous` release at every
 * pack, and `tools/appimage-licences.mjs` FAILS a build whose runtime `appimage-licences.config.json`
 * does not record (`packagingComponents`). On 2026-10-19 the runtime moved (8f39b89 → fedfad5: zlib
 * 1.3.2-r0 → r1, every licence text byte-identical) and recording it took a manual session that did
 * exactly what this module does: find the commit, check the digest, read the versions from the build
 * script and the CI job log, fetch each licence at its version, compare with the recorded copies.
 *
 * ⛔⛔ **THE BOUNDARY — it records ONLY when all of these hold, and otherwise REFUSES with the reasons:**
 *   - the commit, the digest, the run and job, the image and every component version come from a
 *     PRIMARY source: the GitHub API (commit, `continuous` release and its asset digest, workflow run,
 *     job), the job's own LOG (Alpine package versions, the sha256 checks, the link line), and the
 *     build script at the commit. Nothing is carried over from the previous entry except what the
 *     byte-identical texts justify (`dir`, `name`, `license`).
 *   - the runtime's components are the SAME SET as the latest recorded entry's — the link line's
 *     `-l` flags and the build script's downloads map onto exactly those components. A version change
 *     alone (zlib r0 → r1, libfuse 3.15 → 3.16) is fine.
 *   - every licence text fetched at the new version is BYTE-IDENTICAL to the corresponding text of the
 *     latest entry, which is in the repository.
 *   - the digest the AppImage's runtime has is the digest of the release asset for THAT commit.
 * A component added or removed, a text that differs, a fact that cannot be read (the log expired, the
 * network is down, no token), a digest that does not match: REFUSED, and the build fails as before.
 * ⚠ It never GUESSES: an unreadable version is a refusal, not the previous entry's version.
 *
 * ⚠ The runtime is IDENTIFIED by `appimage-licences.mjs` (`parseRuntimeVersion`, `runtimeDigest` in
 * `bundledLicences.mjs`); this module takes `{ commit, digest }` from there and identifies nothing.
 *
 * ⚠ All I/O is injected (`io.get`, `io.readRepo`), so `runtimeAutoRecord.test.ts` runs offline from
 * fixtures captured from the real fedfad5 build (`fixtures/type2-runtime/fedfad5/`).
 */
import { createHash } from "node:crypto";
import { recordedRuntimeKey } from "./bundledLicences.mjs";

export { recordedRuntimeKey };

export const TYPE2_REPO = "AppImage/type2-runtime";
const API = "https://api.github.com";
const raw = (repo, ref, path) => `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
const TEXTS = "tools/appimage-texts";
const ALPINE_TREE = (alpine, path) => `https://gitlab.alpinelinux.org/alpine/aports/-/tree/${alpine}-stable/${path}`;
/** What `src/runtime/version` holds, so what `-DGIT_COMMIT` on the log's link line must name. */
const COMMIT_URL = (short) => `https://github.com/${TYPE2_REPO}/commit/${short}`;

/** Debian-style arch → the suffix type2-runtime's build matrix and release assets use. */
const APPIMAGE_ARCH = { x86_64: "x86_64", aarch64: "aarch64" };

/**
 * ⚠⚠ **The components this module knows how to establish, one recipe each.** A component that is not
 * here — a new `-l` flag, a new download in the build script — is an ADDED component, and refused: a
 * person reads its licence the first time. The recipes encode WHERE each fact is read, never a value.
 *
 * `how`: `runtime` (the commit itself), `script` (a tarball `install-dependencies.sh` downloads and
 * checks), `apk` (an Alpine package the job's log shows installed). `libs` are the `-l` flags on the
 * link line that this component accounts for; `always` components are linked without one (the
 * runtime itself, and musl — it is a `-static-pie` binary built in Alpine).
 */
export const RECIPES = [
  {
    name: "type2-runtime",
    how: "runtime",
    always: true,
    texts: (v, x) => [{ url: raw(TYPE2_REPO, x.sha, "LICENSE"), path: `${TEXTS}/AppImage/type2-runtime@${v}/LICENSE` }],
    where: (v, x) => `github.com/${TYPE2_REPO} LICENSE at ${x.sha}`,
    versionFrom: (v, x) => `Commit resolved by the GitHub API; the build log's link line names it (${COMMIT_URL(v)}) and links ${x.flags.join(" ")}.`,
    sourceCode: (v, x) => [`https://github.com/${TYPE2_REPO}/tree/${x.sha}`],
  },
  {
    name: "libfuse",
    how: "script",
    libs: ["fuse3"],
    tarball: /^https:\/\/github\.com\/libfuse\/libfuse\/releases\/download\/fuse-([0-9][0-9.]*)\/(fuse-\1\.tar\.xz)$/,
    texts: (v) => ["LICENSE", "LGPL2.txt"].map((f) => ({ url: raw("libfuse/libfuse", `fuse-${v}`, f), path: `${TEXTS}/libfuse/libfuse@fuse-${v}/${f}` })),
    where: (v) => `github.com/libfuse/libfuse LICENSE and LGPL2.txt at tag fuse-${v}`,
    sourceCode: (v, x) => [
      `${x.url} (sha256 ${x.sha256})`,
      ...x.patches.map((p, i) => `${i ? "and with" : "patched with"} https://github.com/${TYPE2_REPO}/blob/${x.sha}/patches/${p}`),
      `and built by https://github.com/${TYPE2_REPO}/blob/${x.sha}/scripts/common/install-dependencies.sh`,
    ],
  },
  {
    name: "squashfuse",
    how: "script",
    libs: ["squashfuse", "squashfuse_ll"],
    tarball: /^https:\/\/github\.com\/vasi\/squashfuse\/archive\/([0-9][0-9.]*)\.tar\.gz$/,
    file: (v) => `${v}.tar.gz`,
    texts: (v) => [{ url: raw("vasi/squashfuse", v, "LICENSE"), path: `${TEXTS}/vasi/squashfuse@${v}/LICENSE` }],
    where: (v) => `github.com/vasi/squashfuse LICENSE at tag ${v}`,
    sourceCode: (v, x) => [`${x.url} (sha256 ${x.sha256})`],
  },
  {
    name: "zstd",
    how: "apk",
    libs: ["zstd"],
    apk: "zstd-static",
    texts: (v) => [{ url: raw("facebook/zstd", `v${v}`, "LICENSE"), path: `${TEXTS}/facebook/zstd@v${v}/LICENSE` }],
    where: (v) => `github.com/facebook/zstd LICENSE (the BSD branch of its dual licence) at tag v${v}`,
    sourceCode: (v, x) => [`https://github.com/facebook/zstd/releases/tag/v${v}`, `Alpine ${x.alpine} zstd ${x.apkVersion}: ${ALPINE_TREE(x.alpine, "main/zstd")}`],
  },
  {
    name: "zlib",
    how: "apk",
    libs: ["z"],
    apk: "zlib-static",
    texts: (v) => [{ url: raw("madler/zlib", `v${v}`, "LICENSE"), path: `${TEXTS}/madler/zlib@v${v}/LICENSE` }],
    where: (v) => `github.com/madler/zlib LICENSE at tag v${v}`,
    sourceCode: (v, x) => [`https://github.com/madler/zlib/releases/tag/v${v}`, `Alpine ${x.alpine} zlib ${x.apkVersion}: ${ALPINE_TREE(x.alpine, "main/zlib")}`],
  },
  {
    name: "musl",
    how: "apk",
    always: true,
    apk: "musl-dev",
    texts: (v) => [{ url: `https://git.musl-libc.org/cgit/musl/plain/COPYRIGHT?h=v${v}`, path: `${TEXTS}/musl@v${v}/COPYRIGHT` }],
    where: (v) => `musl's COPYRIGHT at tag v${v}, from git.musl-libc.org/cgit/musl/plain/COPYRIGHT?h=v${v}`,
    sourceCode: (v, x) => [`https://musl.libc.org/releases/musl-${v}.tar.gz`, `Alpine ${x.alpine} musl ${x.apkVersion}: ${ALPINE_TREE(x.alpine, "main/musl")}`],
  },
  {
    name: "mimalloc",
    how: "apk",
    libs: ["mimalloc"],
    apk: "mimalloc2-dev",
    texts: (v) => [{ url: raw("microsoft/mimalloc", `v${v}`, "LICENSE"), path: `${TEXTS}/microsoft/mimalloc@v${v}/LICENSE` }],
    where: (v) => `github.com/microsoft/mimalloc LICENSE at tag v${v}`,
    sourceCode: (v, x) => [`https://github.com/microsoft/mimalloc/releases/tag/v${v}`, `Alpine ${x.alpine} mimalloc2 ${x.apkVersion}: ${ALPINE_TREE(x.alpine, "community/mimalloc2")}`],
  },
];

/** The entry a new one is compared with: the most recently READ, the later one in the file on a tie. */
export function latestRuntimeEntry(runtimes) {
  let best = null;
  for (const [key, entry] of Object.entries(runtimes ?? {})) {
    if (!best || String(entry.read ?? "") >= String(best.entry.read ?? "")) best = { key, entry };
  }
  return best;
}

/* -- reading the job log ------------------------------------------------------------------------- */

/** Alpine package → the versions the log shows it installed at (`Installing p (v)`, `Upgrading p (a -> v)`). */
export function apkVersionsInLog(log, pkg) {
  const out = new Set();
  const esc = pkg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\(\\d+/\\d+\\) (?:Installing|Upgrading) ${esc} \\((?:[^()\\s]+ -> )?([^()\\s]+)\\)`, "g");
  for (const m of log.matchAll(re)) out.add(m[1]);
  return [...out];
}

/** The link line of `runtime.c` the job ran: the commit it embeds and the `-l` flags. */
export function linkLineInLog(log) {
  const lines = log.split("\n").filter((l) => /\bruntime\.c\b/.test(l) && /-DGIT_COMMIT=/.test(l) && /\s-o runtime\b/.test(l));
  if (lines.length !== 1) return { found: lines.length, commit: null, flags: [] };
  const commit = /type2-runtime\/commit\/([0-9a-f]{7,40})\b/.exec(lines[0])?.[1] ?? null;
  const flags = [...lines[0].matchAll(/(?:^|\s)-l(\S+)/g)].map((m) => m[1]);
  return { found: 1, commit, flags };
}

/** The image the job's Docker build started FROM: `alpine:<x.y>` or null. */
export function alpineInLog(log) {
  const tags = new Set([...log.matchAll(/\bFROM docker\.io\/library\/alpine:(\d+\.\d+)\b/g)].map((m) => m[1]));
  return tags.size === 1 ? [...tags][0] : null;
}

/* -- reading the build script ---------------------------------------------------------------------- */

/** `install-dependencies.sh`: what it downloads, the sha256 each is checked against, the libfuse patches. */
export function readInstallScript(text) {
  const urls = [...text.matchAll(/^\s*wget\s+(?:-\S+\s+)*"?(https?:\/\/[^\s"]+)"?/gm)].map((m) => m[1]);
  const sha256 = Object.fromEntries([...text.matchAll(/echo\s+"([0-9a-f]{64}) {1,2}(\S+)"\s*\|\s*sha256sum -c/g)].map((m) => [m[2], m[1]]));
  const patches = [...new Set([...text.matchAll(/patches\/(libfuse\/[^\s"']+\.(?:diff|patch))/g)].map((m) => m[1]))];
  return { urls, sha256, patches };
}

/* -- the recorder -------------------------------------------------------------------------------- */

const sha256hex = (b) => createHash("sha256").update(b).digest("hex");

/**
 * Gather a new runtime's entry, or the reasons it cannot be gathered.
 *
 * @param found `{ arch, runtime: { commit, digest } }` — as `appimage-licences.mjs` read them from the AppImage
 * @param packaging `config.packaging` (the recorded entries; the latest is the one compared with)
 * @param today `YYYY-MM-DD`
 * @param io `{ get(url, { auth }) → Promise<{ status, body: Buffer, error? }>, readRepo(path) → Buffer | null, token: string | null }`
 * @returns `{ ok: true, key, entry, texts: [{ path, bytes, isNew }] }` or `{ ok: false, reasons: string[] }`
 */
export async function autoRecordRuntime({ arch, runtime }, packaging, today, io) {
  const reasons = [];
  const refuse = (r) => ({ ok: false, reasons: [...reasons, ...(r ? [r] : [])] });
  const short = runtime?.commit;
  if (!short || !runtime.digest) return refuse("the AppImage's runtime commit or digest could not be read");
  const appArch = APPIMAGE_ARCH[arch];
  if (!appArch) return refuse(`no type2-runtime build is known for ${arch}`);
  const latest = latestRuntimeEntry(packaging?.runtime);
  if (!latest) return refuse("no runtime is recorded yet to compare a new one with");

  const get = async (url, what, opts = {}) => {
    let r;
    try {
      r = await io.get(url, opts);
    } catch (e) {
      r = { status: 0, error: String(e?.message ?? e) };
    }
    if (r.status !== 200) {
      const why = r.status ? `HTTP ${r.status}` : `no response (${r.error ?? "network error"})`;
      const auth = opts.auth && (r.status === 401 || r.status === 403) ? (io.token ? " — the token given cannot read it" : " — GitHub serves Actions job logs only to an authenticated request, and no token was found (GH_TOKEN, GITHUB_TOKEN, or `gh auth login`)") : "";
      reasons.push(`${what} could not be read from ${url}: ${why}${auth}`);
      return null;
    }
    return r.body;
  };
  const getJson = async (url, what, opts) => {
    const b = await get(url, what, opts);
    if (!b) return null;
    try {
      return JSON.parse(b.toString("utf8"));
    } catch {
      reasons.push(`${what} from ${url} is not JSON`);
      return null;
    }
  };

  // 1. The commit, in full.
  const commitJson = await getJson(`${API}/repos/${TYPE2_REPO}/commits/${short}`, `type2-runtime commit ${short}`);
  if (!commitJson) return refuse();
  const sha = commitJson.sha;
  if (!/^[0-9a-f]{40}$/.test(sha ?? "") || !sha.startsWith(short)) return refuse(`the GitHub API resolved ${short} to "${sha}", which is not that commit`);
  const v7 = sha.slice(0, 7);

  // 2. The digest: the `continuous` release must be THIS commit's, and its asset must be these bytes.
  const release = await getJson(`${API}/repos/${TYPE2_REPO}/releases/tags/continuous`, "the type2-runtime continuous release");
  if (!release) return refuse();
  if (release.target_commitish !== sha) {
    return refuse(`type2-runtime's continuous release is now ${release.target_commitish}, not ${sha} — the release asset for ${short} is gone, so its digest cannot be checked`);
  }
  const asset = (release.assets ?? []).find((a) => a.name === `runtime-${appArch}`);
  if (!asset) return refuse(`the continuous release has no runtime-${appArch} asset`);
  let assetDigest = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? "")?.[1] ?? null;
  if (!assetDigest) {
    const bytes = await get(asset.browser_download_url, `the release asset runtime-${appArch}`);
    if (!bytes) return refuse();
    assetDigest = sha256hex(bytes);
  }
  if (assetDigest !== runtime.digest) {
    return refuse(`the AppImage's runtime digest ${runtime.digest} does not match the continuous release's runtime-${appArch} for ${short} (${assetDigest}) — these are not the released bytes`);
  }
  const releasedOn = /^\d{4}-\d{2}-\d{2}/.exec(release.published_at ?? "")?.[0];
  if (!releasedOn) return refuse("the continuous release carries no publication date");

  // 3. The run and the job that built it.
  const runs = await getJson(`${API}/repos/${TYPE2_REPO}/actions/runs?head_sha=${sha}&per_page=100`, `the workflow runs of ${short}`);
  if (!runs) return refuse();
  const builds = (runs.workflow_runs ?? []).filter((r) => r.path === ".github/workflows/build.yaml" && r.head_sha === sha && r.conclusion === "success");
  const named = /\/actions\/runs\/(\d+)\b/.exec(release.body ?? "")?.[1];
  const run = named ? builds.find((r) => String(r.id) === named) : builds.length === 1 ? builds[0] : null;
  if (!run) {
    return refuse(named ? `the release names run ${named}, which is not a successful build.yaml run of ${sha}` : `${builds.length} successful build.yaml runs of ${sha}, and the release names none — which one built it is not established`);
  }
  const jobs = await getJson(`${API}/repos/${TYPE2_REPO}/actions/runs/${run.id}/jobs?per_page=100`, `the jobs of run ${run.id}`);
  if (!jobs) return refuse();
  const jobRe = new RegExp(`^build \\(${appArch}(?:,|\\))`);
  const matching = (jobs.jobs ?? []).filter((j) => jobRe.test(j.name ?? ""));
  if (matching.length !== 1 || matching[0].conclusion !== "success") {
    return refuse(`run ${run.id} has ${matching.length} 'build (${appArch}, …)' job(s)${matching.length === 1 ? ` and it did not succeed (${matching[0].conclusion})` : ""}`);
  }
  const job = matching[0];

  // 4. The job's log — the only record of the Alpine package versions it installed.
  const logBytes = await get(`${API}/repos/${TYPE2_REPO}/actions/jobs/${job.id}/logs`, `the build log of job '${job.name}' (${job.id})`, { auth: true });
  if (!logBytes) return refuse();
  const log = logBytes.toString("utf8");
  const link = linkLineInLog(log);
  if (link.found !== 1) return refuse(`the build log has ${link.found} link line(s) for runtime.c, not one — what the runtime links is not established`);
  if (link.commit !== v7 && link.commit !== short) return refuse(`the build log's link line embeds commit ${link.commit}, not ${short}`);
  const alpine = alpineInLog(log);
  if (!alpine) reasons.push("the build log does not show one alpine:<version> image — the image and the Alpine versions are not established");

  // 5. The build script at the commit — the source builds and their checks.
  const scriptBytes = await get(raw(TYPE2_REPO, sha, "scripts/common/install-dependencies.sh"), "scripts/common/install-dependencies.sh at the commit");
  if (!scriptBytes) return refuse();
  const script = readInstallScript(scriptBytes.toString("utf8"));

  // 6. ⛔ The component SET: everything linked and everything built must be a known component, and the
  //    set must be the latest entry's.
  const byLib = new Map(RECIPES.flatMap((r) => (r.libs ?? []).map((l) => [l, r.name])));
  const derived = new Set(RECIPES.filter((r) => r.always).map((r) => r.name));
  for (const f of link.flags) {
    if (byLib.has(f)) derived.add(byLib.get(f));
    else reasons.push(`the runtime now links -l${f}, which no recorded component accounts for — a component was ADDED`);
  }
  const scriptBuilt = new Map();
  for (const url of script.urls) {
    const r = RECIPES.find((x) => x.tarball?.test(url));
    if (!r) reasons.push(`install-dependencies.sh now downloads ${url}, which no recorded component accounts for — a component was ADDED`);
    else if (scriptBuilt.has(r.name)) reasons.push(`install-dependencies.sh downloads ${r.name} twice`);
    else scriptBuilt.set(r.name, url);
  }
  for (const r of RECIPES.filter((x) => x.how === "script")) {
    if (derived.has(r.name) && !scriptBuilt.has(r.name)) reasons.push(`the runtime links ${r.name}, but install-dependencies.sh no longer builds it — where it comes from is not established`);
    if (!derived.has(r.name) && scriptBuilt.has(r.name)) reasons.push(`install-dependencies.sh builds ${r.name}, but the link line no longer links it — a component was REMOVED or renamed`);
  }
  const recorded = (latest.entry.components ?? []).map((c) => c.name);
  for (const n of derived) if (!recorded.includes(n)) reasons.push(`the runtime now contains ${n}, which ${latest.key} did not — a component was ADDED`);
  for (const n of recorded) if (!derived.has(n)) reasons.push(`${latest.key} recorded ${n}, which this runtime no longer links — a component was REMOVED`);
  if (reasons.length) return refuse();

  // 7. Each component: its version from its own source, its texts fetched at that version and compared.
  const components = [];
  const texts = [];
  for (const prev of latest.entry.components) {
    const recipe = RECIPES.find((r) => r.name === prev.name);
    const x = { sha, alpine, flags: link.flags };
    let version = null;
    let versionFrom = "";
    if (recipe.how === "runtime") {
      version = v7;
      versionFrom = recipe.versionFrom(v7, x);
    } else if (recipe.how === "script") {
      const url = scriptBuilt.get(recipe.name);
      const m = recipe.tarball.exec(url);
      version = m[1];
      const file = m[2] ?? recipe.file(version);
      x.url = url;
      x.sha256 = script.sha256[file];
      x.patches = script.patches;
      if (!x.sha256) reasons.push(`install-dependencies.sh does not check ${file} against a sha256`);
      if (!log.includes(`${file}: OK`)) reasons.push(`the build log does not show ${file}'s sha256 check passing (${file}: OK)`);
      if (recipe.name === "libfuse" && script.patches.length !== 1) {
        reasons.push(`install-dependencies.sh applies ${script.patches.length} libfuse patches, not the one the source offer describes`);
      }
      versionFrom = `Version from scripts/common/install-dependencies.sh at the runtime's commit; the build log shows its sha256 check passing (${file}: OK).`;
    } else {
      const seen = apkVersionsInLog(log, recipe.apk);
      if (seen.length !== 1) {
        reasons.push(`the build log shows ${seen.length ? `${recipe.apk} at ${seen.join(" and ")}` : `no ${recipe.apk} installed`} — ${recipe.name}'s version is not established`);
        continue;
      }
      x.apkVersion = seen[0];
      version = /^(.+)-r\d+$/.exec(seen[0])?.[1] ?? null;
      if (!version) {
        reasons.push(`${recipe.apk} ${seen[0]} is not an Alpine version (<version>-r<n>)`);
        continue;
      }
      versionFrom = `Version from the build log: Alpine ${alpine}'s ${recipe.apk} ${seen[0]}.`;
    }
    if (!version) continue;
    const want = recipe.texts(version, x);
    if (want.length !== prev.texts.length) {
      reasons.push(`${prev.name}: ${latest.key} recorded ${prev.texts.length} licence text(s) and the recipe reads ${want.length}`);
      continue;
    }
    const these = [];
    for (const [i, t] of want.entries()) {
      const fetched = await get(t.url, `${prev.name}'s ${t.path.split("/").pop()} at ${version}`);
      if (!fetched) continue;
      const before = io.readRepo(prev.texts[i]);
      if (!before) {
        reasons.push(`${prev.texts[i]}, which ${latest.key} records, is not in the repository — nothing to compare ${t.url} with`);
        continue;
      }
      if (!before.equals(fetched)) {
        reasons.push(`${prev.name}'s licence text CHANGED: ${t.url} differs from ${prev.texts[i]} (${fetched.length} bytes, recorded ${before.length})`);
        continue;
      }
      const there = io.readRepo(t.path);
      if (there && !there.equals(fetched)) {
        reasons.push(`${t.path} is already in the repository with other bytes than ${t.url}`);
        continue;
      }
      these.push({ path: t.path, bytes: fetched, isNew: !there });
    }
    if (these.length !== want.length) continue;
    texts.push(...these);
    const sameAs = prev.texts.join(", ");
    components.push({
      dir: prev.dir,
      name: prev.name,
      version,
      license: prev.license,
      texts: want.map((t) => t.path),
      from: `${recipe.where(version, x)}, read ${today} by the build and recorded automatically; byte-identical to ${sameAs} (${latest.key}'s). ${versionFrom}`,
      sourceCode: recipe.sourceCode(version, x),
    });
  }
  if (reasons.length) return refuse();

  const entry = {
    commit: sha,
    recordedBy: `auto, ${today}`,
    built: `type2-runtime continuous release of ${releasedOn}, GitHub Actions run ${run.id}, job '${job.name}' in alpine:${alpine}`,
    digest: { [arch]: runtime.digest },
    source: `https://github.com/${TYPE2_REPO}/tree/${sha}`,
    read: today,
    components,
  };
  return { ok: true, key: short.length >= 7 ? short.slice(0, 7) : short, entry, texts };
}

/* -- writing it into the hand-formatted config ---------------------------------------------------- */

/** One value in the config's own hand style: objects one field per line, short string arrays inline. */
function formatValue(v, indent) {
  const pad = " ".repeat(indent);
  const inner = " ".repeat(indent + 2);
  if (Array.isArray(v)) {
    if (v.every((s) => typeof s === "string")) {
      const inline = `[${v.map((s) => JSON.stringify(s)).join(", ")}]`;
      if (v.length <= 1 || inline.length + indent <= 200) return inline;
      return `[\n${v.map((s) => inner + JSON.stringify(s)).join(",\n")}\n${pad}]`;
    }
    return `[\n${v.map((x) => inner + formatValue(x, indent + 2)).join(",\n")}\n${pad}]`;
  }
  if (v && typeof v === "object") {
    return `{\n${Object.entries(v).map(([k, x]) => `${inner}${JSON.stringify(k)}: ${formatValue(x, indent + 2)}`).join(",\n")}\n${pad}}`;
  }
  return JSON.stringify(v);
}

/**
 * The config TEXT with `entry` added as the last of `packaging.runtime`, every other byte unchanged.
 * ⚠ The file is formatted by hand (no prettier here): a re-serialised file would rewrite all of it.
 * ⛔ Verified before it is returned: the result must PARSE to the old config plus exactly this entry.
 * @returns the new text, or throws
 */
export function insertRuntimeEntry(text, key, entry) {
  const config = JSON.parse(text);
  if (config.packaging?.runtime?.[key]) throw new Error(`packaging.runtime.${key} is already recorded`);
  // Find `"runtime": {` inside `"packaging"` and its matching brace, skipping strings.
  const start = text.indexOf('"runtime": {', text.indexOf('"packaging": {'));
  if (start < 0) throw new Error("no packaging.runtime object in the config");
  let depth = 0;
  let close = -1;
  for (let i = text.indexOf("{", start), str = false; i < text.length; i++) {
    const ch = text[i];
    if (str) {
      if (ch === "\\") i++;
      else if (ch === '"') str = false;
    } else if (ch === '"') str = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) throw new Error("packaging.runtime is not closed");
  const lineStart = text.lastIndexOf("\n", close) + 1;
  const closeIndent = close - lineStart;
  const head = text.slice(0, lineStart).replace(/\s+$/, "");
  const hasEntries = Object.keys(config.packaging.runtime).length > 0;
  const entryIndent = closeIndent + 2;
  const out = `${head}${hasEntries ? "," : ""}\n${" ".repeat(entryIndent)}${JSON.stringify(key)}: ${formatValue(entry, entryIndent)}\n${text.slice(lineStart)}`;
  const want = structuredClone(config);
  want.packaging.runtime[key] = entry;
  const got = JSON.parse(out);
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error("the config with the entry inserted does not parse to the config plus the entry");
  return out;
}

/**
 * How to record one by hand — what every refusal ends with.
 */
export const BY_HAND =
  "To record it by hand: find the commit's 'build' workflow run on github.com/AppImage/type2-runtime and its " +
  "'build (<arch>, …)' job; read the versions the job's log installed (Alpine *-static/-dev packages) and the ones " +
  "scripts/common/install-dependencies.sh downloads at that commit; fetch each component's licence at its version " +
  "into tools/appimage-texts/ and compare with the recorded copies; check the runtime's digest against the release " +
  "asset; then add an entry under packaging.runtime in tools/appimage-licences.config.json (see its _packaging_comment " +
  "and the existing entries).";

/**
 * The step `appimage-licences.mjs` runs when the AppImage's runtime is not recorded: gather, then — unless
 * `dry` — write the new texts into the repository and the entry into the config, in that order, after
 * everything has been validated (`insertRuntimeEntry` throws before anything is written).
 *
 * @param io the recorder's io, plus `readConfigText() → string`, `writeConfigText(t)`, `writeRepo(path, bytes)`
 * @returns `{ ok: true, key, entry, texts, configText, wrote: string[] }` or `{ ok: false, reasons }`
 */
export async function recordUnrecordedRuntime({ found, packaging, today, dry, io }) {
  const r = await autoRecordRuntime(found, packaging, today, io);
  if (!r.ok) return r;
  let configText;
  try {
    configText = insertRuntimeEntry(io.readConfigText(), r.key, r.entry);
  } catch (e) {
    return { ok: false, reasons: [`the entry could not be written into the config: ${e.message}`] };
  }
  const wrote = [];
  if (!dry) {
    for (const t of r.texts.filter((t) => t.isNew)) {
      io.writeRepo(t.path, t.bytes);
      wrote.push(t.path);
    }
    io.writeConfigText(configText);
    wrote.push("config");
  }
  return { ...r, configText, wrote };
}

/** The token for api.github.com: GH_TOKEN, GITHUB_TOKEN, else `gh auth token` when gh is logged in. */
export function githubToken(env, ghAuthToken) {
  return env.GH_TOKEN || env.GITHUB_TOKEN || ghAuthToken() || null;
}

/** The real io: `fetch`, with the token sent to api.github.com and nowhere else. */
export function networkGet(token) {
  return async (url) => {
    const headers = { "User-Agent": "amalgative-draft-appimage-licences" };
    // ⚠ Only the API gets the token. The log endpoint redirects to blob storage, and fetch drops
    // Authorization on a cross-origin redirect.
    if (url.startsWith(`${API}/`)) {
      headers.Accept = "application/vnd.github+json";
      headers["X-GitHub-Api-Version"] = "2022-11-28";
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(60_000) });
    return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
  };
}
