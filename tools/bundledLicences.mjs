/**
 * The licences of the SYSTEM LIBRARIES a Linux AppImage carries — found, copied in, indexed, and
 * where each one's source is published (a written offer as the fallback) beside them. The rules as
 * pure functions over injected lookups, so a test can drive them with a fake AppDir and fake package
 * managers; `tools/appimage-licences.mjs` is the CLI.
 *
 * ⛔ **WHY (measured 2026-10-13): Draft's AppImage bundles ~165 shared objects from the build
 * machine** — WebKitGTK, GTK, GLib, cairo, gdk-pixbuf, libsoup, gnutls, libgcrypt, flite, ICU,
 * libxml2… — mostly LGPL, copied in by linuxdeploy's GTK plugin, and until 0.6.6 with NO licence text
 * and NO source offer anywhere in the file. LGPL-2.1 §6 / LGPL-3 §4 and GPL-2 §3 require both to
 * travel with a binary distribution. `tools/notices.mjs` covers what we BUILD (npm, cargo); this
 * covers what the packaging step COPIES from the distribution. Ruled 2026-10-13: credit them in 0.6.6.
 *
 * ⚠ **PORTED, NOT REINVENTED.** A sibling app solved exactly this on 2026-10-07 and this file is its
 * rules with Draft's names; one method across the family, so a fix found in one applies to the other.
 * Draft adds one thing: `notices.json`, the same packages in the shape Help ▸ Acknowledgements reads
 * (`src/bundledNotices.ts`), so the screen lists them in a Linux AppImage and nowhere else.
 *
 * ⚠⚠ **It FAILS rather than skips.** A bundled object whose system copy cannot be found, whose owning
 * distribution package cannot be named, or whose package has no licence file is a FAILURE — the same
 * premise as `notices.mjs`: a list that silently omits something looks like compliance and is not.
 * The one escape is `docFallback` in `tools/appimage-licences.config.json`: a named package, with a
 * reason, whose licence statement lives only in its README (Fedora's `hyphen` installs no COPYING).
 *
 * ⚠ And what no package manager owns: the AppImage RUNTIME and `AppRun.wrapped`, which the packaging
 * tools put in. They are recorded, with their licence texts, in the same config (`packaging`) and
 * identified by their bytes — see `packagingComponents`.
 */

/** Where, inside the AppDir, the bundled libraries' licences go. */
export const LICENCE_DIR = "usr/share/licenses/amalgative-draft-bundled";

/**
 * Is `rel` (a path inside the AppDir) something linuxdeploy COPIED from the build system?
 * Shared objects anywhere, and the helper executables under usr/libexec (WebKit's network and web
 * processes) — which leaves out the application's own `usr/bin/` binary, linuxdeploy's `AppRun`, and
 * (explicitly) anything this tool wrote.
 */
export function isBundledObject(rel) {
  if (rel.startsWith(`${LICENCE_DIR}/`)) return false;
  return /\.so(\.[0-9][0-9.]*)?$/.test(rel) || rel.startsWith("usr/libexec/");
}

/**
 * The system path an AppDir file was copied from: the same path under `/` if it exists there (gtk,
 * gio and webkit modules keep their layout), else the one place the loader would find that name
 * (`byName`, built from ldconfig and the library directories). `realpath` follows a symlink — the
 * `.so` linuxdeploy copied is often a symlink owned by a `-devel` package, while the BYTES belong to
 * the runtime package that owns its target.
 */
export function resolveSystemPath(rel, { exists, byName, realpath }) {
  const direct = `/${rel}`;
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  const found = exists(direct) ? direct : byName(base);
  return found ? realpath(found) : null;
}

/**
 * Collect: for each bundled object, its system path, owning package and the package's licence files.
 *
 * @param files AppDir-relative paths, already filtered by `isBundledObject`
 * @param io `{ resolve(rel) → abs|null, owner(abs) → pkg|null, licences(pkg) → { files: abs[], how } }`
 *           where `pkg` is `{ name, version, arch, license, sourceName, sourceVersion }`.
 * @param config `{ docFallback: { [name]: reason } }`
 * @returns `{ rows, packages, problems }` — `packages` is a Map name → { pkg, files, how, objects }
 */
export function collect(files, io, config = {}) {
  const rows = [];
  const packages = new Map();
  const problems = [];
  for (const rel of [...files].sort()) {
    const system = io.resolve(rel);
    if (!system) {
      problems.push(`${rel}: no copy of it on this system — cannot tell which package it came from`);
      continue;
    }
    const pkg = io.owner(system);
    if (!pkg) {
      problems.push(`${rel}: ${system} is owned by no distribution package — its licence cannot be established`);
      continue;
    }
    let p = packages.get(pkg.name);
    if (!p) {
      const lic = io.licences(pkg);
      p = { pkg, files: lic.files, how: lic.how, objects: [] };
      packages.set(pkg.name, p);
      if (!lic.files.length) {
        problems.push(`${rel}: package ${pkg.name} ${pkg.version} has no licence file on this system`);
      } else if (lic.how === "doc-fallback" && !config.docFallback?.[pkg.name]) {
        problems.push(
          `${rel}: package ${pkg.name} installs no licence file — only ${lic.files.join(", ")}. ` +
            `If that README is the licence statement, name the package in docFallback with a reason`,
        );
      }
    }
    p.objects.push(rel);
    rows.push({ rel, system, name: pkg.name, version: pkg.version, arch: pkg.arch, license: pkg.license ?? "", sourceName: pkg.sourceName, sourceVersion: pkg.sourceVersion });
  }
  for (const name of Object.keys(config.docFallback ?? {})) {
    if (packages.get(name)?.how !== "doc-fallback") problems.push(`docFallback names ${name}, which no bundled object needs — remove it`);
  }
  return { rows, packages, problems };
}

/**
 * The distribution's name as the shipped files say it, from `/etc/os-release`: PRETTY_NAME without
 * its ` (VARIANT)` suffix. ⚠ The `amdr-build` container's PRETTY_NAME is "Fedora Linux 44 (Toolbx
 * Container Image)" — the packages are Fedora 44's, and the IMAGE they were installed in is not
 * something the source offer should name. Ubuntu sets no VARIANT and keeps "Ubuntu 22.04.5 LTS".
 */
export function distroPretty(osr) {
  const pretty = osr.PRETTY_NAME ?? osr.ID ?? "";
  const suffix = osr.VARIANT ? ` (${osr.VARIANT})` : null;
  return suffix && pretty.endsWith(suffix) ? pretty.slice(0, -suffix.length) : pretty;
}

/** A directory name that is safe for a package name (they are, but a `/` must never escape). */
export const packageDir = (name) => name.replace(/[^A-Za-z0-9._+-]/g, "_");

/** The index: one line per bundled object. Tab-separated, with a header. */
export function indexText(rows) {
  const head = ["object", "package", "version", "arch", "licence", "source package", "source version", "copied from"];
  const lines = rows.map((r) => [r.rel, r.name, r.version, r.arch, r.license || "(see the package's copyright file)", r.sourceName, r.sourceVersion, r.system].join("\t"));
  return [head.join("\t"), ...lines].join("\n") + "\n";
}

/**
 * ⛔ WHERE A PACKAGE'S SOURCE IS PUBLISHED BY ITS DISTRIBUTION — the PRIMARY route (decided 2026-10-07:
 * point to the distributions' sources). Everything here is derived from what the package manager said at build
 * time (`rpm -qf --qf %{SOURCERPM}`; `dpkg-query` `${source:Package} ${source:Version} ${Section}`);
 * no URL is written down per package.
 *
 * - Fedora: the source RPM in Koji's archive (`kojipkgs…/packages/<name>/<version>/<release>/src/`,
 *   which keeps every build), and the package's history on src.fedoraproject.org.
 * - Ubuntu: the source package on Launchpad (every version ever published) and, for a package in
 *   `main`, its `.dsc` in archive.ubuntu.com's `pool/` (current versions).
 * - Debian: snapshot.debian.org (every version) and, for `main`, deb.debian.org's `pool/`.
 *
 * @param distro `{ id, pretty }` from /etc/os-release
 * @param pkg `{ name, version, sourceName, sourceVersion, sourceRpm?, section? }`
 * @returns `{ what, urls: string[], command? }` — what the source is called, where it is, how to fetch it
 */
export function sourceLocation(distro, pkg) {
  if (distro.id === "fedora") {
    const m = /^(.+)-([^-]+)-([^-]+)\.src\.rpm$/.exec(pkg.sourceRpm ?? "");
    if (!m) return { what: `source RPM ${pkg.sourceName}-${pkg.sourceVersion}`, urls: [`https://src.fedoraproject.org/rpms/${pkg.sourceName}`] };
    return {
      what: `source RPM ${pkg.sourceRpm}`,
      urls: [`https://kojipkgs.fedoraproject.org/packages/${m[1]}/${m[2]}/${m[3]}/src/${pkg.sourceRpm}`, `https://src.fedoraproject.org/rpms/${m[1]}`],
      command: `dnf download --source ${m[1]}-${m[2]}-${m[3]}`,
    };
  }
  const what = `source package ${pkg.sourceName} ${pkg.sourceVersion}`;
  const command = `apt-get source ${pkg.sourceName}=${pkg.sourceVersion}`;
  const pool = poolPath(pkg);
  if (distro.id === "ubuntu") {
    return { what, urls: [`https://launchpad.net/ubuntu/+source/${pkg.sourceName}/${pkg.sourceVersion}`, ...(pool ? [`http://archive.ubuntu.com/ubuntu/${pool}`] : [])], command };
  }
  if (distro.id === "debian") {
    return { what, urls: [`https://snapshot.debian.org/package/${pkg.sourceName}/${pkg.sourceVersion}/`, ...(pool ? [`https://deb.debian.org/debian/${pool}`] : [])], command };
  }
  return { what: `${what} from ${distro.pretty}`, urls: [] };
}

/**
 * `pool/main/<p>/<source>/<source>_<version without epoch>.dsc`, where `<p>` is the source name's first
 * letter, or `lib` + its fourth for a `lib…` name.
 *
 * ⚠ The pool path needs the SOURCE's component and dpkg only knows the BINARY's (its Section:
 * `universe/libs`; a plain `libs` is main). A binary in `main` means its source is in `main`; a binary
 * in `universe` may come from a source in `main` — so for anything but `main` no path is guessed
 * (Launchpad, listed first, has every version either way).
 */
export function poolPath(pkg) {
  if (!pkg.section || pkg.section.includes("/") || !pkg.sourceName) return null;
  const src = pkg.sourceName;
  const dir = src.startsWith("lib") && src.length > 3 ? src.slice(0, 4) : src[0];
  return `pool/main/${dir}/${src}/${src}_${pkg.sourceVersion.replace(/^\d+:/, "")}.dsc`;
}

/**
 * ⚠⚠ THE SOURCE OFFER. The PRIMARY route is the distribution's own source archive, for the exact source
 * package each bundled file was built from; the WRITTEN OFFER (three years — the period LGPL-2.1 §6(c)
 * and GPL-2 §3(b) name) is the FALLBACK, and says so. The holder (from `NOTICE`) and the contact (the
 * licensing module's `SUPPORT_EMAIL`) are passed in, not invented here.
 */
export function sourceOffer({ product, version, distro, packages, holder, contact, packaging = null }) {
  const list = [...packages.values()].sort((a, b) => (a.pkg.name < b.pkg.name ? -1 : 1));
  const lines = [
    `${product} ${version} — Linux AppImage`,
    `SOURCE CODE FOR THE BUNDLED LIBRARIES`,
    ``,
    `This AppImage contains shared libraries and helper programs copied from ${distro.pretty}`,
    `packages. The only change made to them is the library search path (RUNPATH) the packaging`,
    `tool sets so they find each other. Many are licensed under the GNU Lesser General Public License`,
    `or the GNU General Public License; each package's own licence and copyright files are in`,
    `the directory beside this file, and INDEX.tsv names the package every bundled file came from`,
    `and the source package it was built from.`,
    ``,
    `1. FROM ${distro.pretty} ITSELF (the primary route)`,
    ``,
    `The complete corresponding source code of every package listed below is published by`,
    `${distro.pretty} in its own source archive. Each package is listed with the exact source`,
    `package and version it was built from, where that source is published, and the command`,
    `that downloads it.`,
    ``,
    `2. WRITTEN OFFER (the fallback, if you cannot obtain it there)`,
    ``,
    `If the distribution's copy is not available to you, then for at least three years from the`,
    `date you received this AppImage, ${holder} will give anyone who asks a complete`,
    `machine-readable copy of the corresponding source code of any package listed below, for no`,
    `more than the cost of physically performing the distribution. Write to: ${contact}`,
    ``,
    `Packages (${list.length}):`,
    ``,
  ];
  for (const p of list) {
    const at = sourceLocation(distro, p.pkg);
    lines.push(`${p.pkg.name} ${p.pkg.version} (${p.pkg.arch})${p.pkg.license ? ` — ${p.pkg.license}` : ""}`);
    lines.push(`    source: ${at.what}`);
    for (const u of at.urls) lines.push(`            ${u}`);
    if (at.command) lines.push(`            ${at.command}`);
  }
  lines.push(...packagingOffer(packaging, distro));
  return lines.join("\n") + "\n";
}

/**
 * The licence names a Debian machine-readable copyright file declares (DEP-5: a `Format:` line naming
 * the copyright-format spec, then `License:` fields). dpkg has no licence FIELD, so without this a
 * CI-built AppImage's Acknowledgements rows would carry a blank licence column. Unique, in file order.
 * A file that is not DEP-5 (free text, as older packages write) yields "" rather than a guess: the
 * text is shown in full either way, and an invented licence name is worse than none.
 */
export function dep5Licences(text) {
  if (!/^Format:\s*\S*copyright-format/m.test(text.slice(0, 2000))) return "";
  const seen = [];
  for (const m of text.matchAll(/^License:[ \t]*(\S[^\n]*?)[ \t]*$/gm)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen.join(", ");
}

/**
 * The same packages in the shape Help ▸ Acknowledgements reads: one entry per PACKAGE (a reader looks
 * for `glib2`, not for the four objects it contributes), with the licence files that were COPIED,
 * named relative to LICENCE_DIR. The texts are not embedded: they are already beside this file, and
 * the app reads them from there (`src-tauri/src/bundled_licences.rs`), so nothing is stored twice.
 *
 * @param placed Map name → paths relative to LICENCE_DIR, as `writeInto` copied them
 * @param licenceOf (pkg, placed paths) → the licence string to show
 */
export function noticesJson(result, placed, distro, licenceOf = (pkg) => pkg.license ?? "") {
  const notices = [...result.packages.values()]
    .sort((a, b) => (a.pkg.name < b.pkg.name ? -1 : a.pkg.name > b.pkg.name ? 1 : 0))
    .map((p) => ({ name: p.pkg.name, version: p.pkg.version, license: licenceOf(p.pkg, placed.get(p.pkg.name) ?? []), files: placed.get(p.pkg.name) ?? [] }));
  // ⚠ The runtime's and AppRun's components after the distribution's packages, in the SAME shape, so
  // the screen needs no change to list them.
  for (const c of result.packaging?.components ?? []) {
    notices.push({ name: c.name, version: c.version, license: c.license, files: placed.get(`packaging:${c.dir}`) ?? [] });
  }
  return JSON.stringify({ format: 1, distro: distro.pretty, notices }, null, 1) + "\n";
}

/**
 * Write everything into the AppDir: each package's licence files under LICENCE_DIR/<package>/, the
 * index, the offer, `notices.json` for the in-app screen, and a README saying what this directory is.
 * @param io `{ mkdir(path), copy(from, to), write(path, text), read?(path) → text }`. `read` lets a
 *           dpkg package's licence name come from its DEP-5 copyright file (`dep5Licences`).
 */
export function writeInto(appDir, result, meta, io) {
  const root = `${appDir}/${LICENCE_DIR}`;
  io.mkdir(root);
  let copied = 0;
  const placed = new Map();
  for (const [name, p] of result.packages) {
    const dir = `${root}/${packageDir(name)}`;
    io.mkdir(dir);
    const used = new Set();
    const mine = [];
    for (const f of p.files) {
      // Two licence files with the same name (a package's own + a sibling's) must not overwrite.
      let base = f.slice(f.lastIndexOf("/") + 1);
      for (let n = 2; used.has(base); n++) base = `${f.slice(f.lastIndexOf("/") + 1)}.${n}`;
      used.add(base);
      io.copy(f, `${dir}/${base}`);
      mine.push(`${packageDir(name)}/${base}`);
      copied++;
    }
    placed.set(name, mine);
    if (p.how !== "own") io.write(`${dir}/WHERE-FROM.txt`, `${p.how === "doc-fallback" ? "This package installs no licence file; these are its own documentation files carrying its licence statement." : `This package installs no licence file of its own; these are from ${p.how}, built from the same source package.`}\n`);
  }
  // ⚠ The runtime's and AppRun's licence texts, one directory per component (`runtime-libfuse`, …).
  for (const c of result.packaging?.components ?? []) {
    const dir = `${root}/${c.dir}`;
    io.mkdir(dir);
    const used = new Set();
    const mine = [];
    for (const f of c.files) {
      let base = f.slice(f.lastIndexOf("/") + 1);
      for (let n = 2; used.has(base); n++) base = `${f.slice(f.lastIndexOf("/") + 1)}.${n}`;
      used.add(base);
      io.copy(f, `${dir}/${base}`);
      mine.push(`${c.dir}/${base}`);
      copied++;
    }
    placed.set(`packaging:${c.dir}`, mine);
    io.write(`${dir}/WHERE-FROM.txt`, `${c.from}\n\nSource: ${c.sourceCode.join("\n        ")}\n`);
  }
  io.write(`${root}/INDEX.tsv`, indexText([...result.rows, ...(result.packaging?.rows ?? [])]));
  io.write(`${root}/SOURCE-OFFER.txt`, sourceOffer({ ...meta, packages: result.packages, packaging: result.packaging ?? null }));
  // ⚠ A WHERE-FROM.txt is not a licence file and is not listed; `placed` holds only what was copied.
  const licenceOf = (pkg, files) => pkg.license || (io.read ? files.map((f) => dep5Licences(io.read(`${root}/${f}`))).filter(Boolean).join(", ") : "");
  io.write(`${root}/notices.json`, noticesJson(result, placed, meta.distro, licenceOf));
  io.write(
    `${root}/README.txt`,
    `Licences of the system libraries bundled in this AppImage.\n\n` +
      `${meta.product}'s third-party notices are under Help > Acknowledgements, which also lists these packages when it runs from this AppImage.\n` +
      `This directory covers what the AppImage additionally CARRIES from ${meta.distro.pretty}: ` +
      `${result.rows.length} files from ${result.packages.size} packages. INDEX.tsv lists them; SOURCE-OFFER.txt says where their source is.\n` +
      (result.packaging?.components?.length
        ? `It also covers what the packaging tools put in: the AppImage runtime and AppRun (${result.packaging.components.length} components, in the directories named runtime-* and apprun-*).\n`
        : ""),
  );
  return { copied };
}

/* -- what the PACKAGING TOOLS put in the AppImage ---------------------------- */

/**
 * ⛔⛔ TWO PARTS OF EVERY APPIMAGE THAT NO PACKAGE MANAGER ATTRIBUTES.
 *
 * - **The runtime: the file's first ~920 KB.** appimagetool (inside linuxdeploy-plugin-appimage)
 *   downloads type2-runtime's `continuous` build at EVERY pack and prepends it; it is what mounts the
 *   squashfs. It is a static binary — musl, **libfuse (LGPL-2.1)**, squashfuse, zstd, zlib, mimalloc —
 *   so its licences and libfuse's source offer travel with every AppImage, and none of it is in the
 *   AppDir for `collect` to find.
 * - **`AppRun.wrapped`**: AppImageKit's AppRun (MIT), which Tauri's bundler downloads and linuxdeploy
 *   renames when a plugin adds AppRun hooks.
 *
 * ⚠ **Identified by what the bytes ARE, not by what a tool was asked for.** The runtime by the commit
 * it reports (`--appimage-version`) AND by its digest; AppRun by its sha256. A build that embeds a
 * runtime or AppRun nobody has recorded FAILS: `continuous` moves, and a new build may link different
 * versions, so crediting it from the last record would be a stale claim about a binary nobody read.
 * Recording one is a config entry in `tools/appimage-licences.config.json` (`packaging`) with texts
 * under `tools/appimage-texts/`, fetched at the versions its build used.
 */

/** The ELF sections appimagetool WRITES into the runtime when it packs (the MD5 digest always). */
export const RUNTIME_WRITTEN_SECTIONS = [".digest_md5", ".upd_info", ".sha256_sig", ".sig_key"];

/** The short commit from `<AppImage> --appimage-version` ("…/type2-runtime/commit/8f39b89"), or null. */
export function parseRuntimeVersion(text) {
  return /type2-runtime\/commit\/([0-9a-f]{7,40})\b/.exec(text ?? "")?.[1] ?? null;
}

/**
 * The runtime as it was RELEASED: its bytes with the sections appimagetool writes zeroed, hashed.
 * ⚠ The raw prefix never matches the release — every pack embeds its own MD5 — so a digest of the raw
 * bytes would refuse every real AppImage, and one that skipped the check would refuse none.
 * @param prefix the AppImage's first `--appimage-offset` bytes
 * @param hash `(bytes) → hex`
 * @returns `{ digest, zeroed }`, or null when the prefix is not a little-endian ELF64
 */
export function runtimeDigest(prefix, hash) {
  if (prefix.length < 64 || prefix.readUInt32BE(0) !== 0x7f454c46 || prefix[4] !== 2 || prefix[5] !== 1) return null;
  const shoff = Number(prefix.readBigUInt64LE(0x28));
  const shentsize = prefix.readUInt16LE(0x3a);
  const shnum = prefix.readUInt16LE(0x3c);
  const shstrndx = prefix.readUInt16LE(0x3e);
  if (!shoff || shoff + shnum * shentsize > prefix.length || shstrndx >= shnum) return null;
  const sec = (i) => {
    const o = shoff + i * shentsize;
    return { name: prefix.readUInt32LE(o), off: Number(prefix.readBigUInt64LE(o + 0x18)), size: Number(prefix.readBigUInt64LE(o + 0x20)) };
  };
  const strtab = sec(shstrndx);
  const nameOf = (n) => {
    let e = strtab.off + n;
    while (e < prefix.length && prefix[e]) e++;
    return prefix.toString("latin1", strtab.off + n, e);
  };
  const zeroed = Buffer.from(prefix);
  for (let i = 0; i < shnum; i++) {
    const s = sec(i);
    if (RUNTIME_WRITTEN_SECTIONS.includes(nameOf(s.name)) && s.off + s.size <= zeroed.length) zeroed.fill(0, s.off, s.off + s.size);
  }
  return { digest: hash(zeroed), zeroed };
}

/** The `packaging.runtime` key that records a commit the AppImage reports (either may be the shorter), or null. */
export function recordedRuntimeKey(runtimes, commit) {
  if (!commit) return null;
  return Object.keys(runtimes ?? {}).find((k) => commit.startsWith(k) || k.startsWith(commit)) ?? null;
}

const COMPONENT_FIELDS = ["dir", "name", "version", "license", "texts", "from", "sourceCode"];

/**
 * The runtime's and AppRun's components, as licence entries and index rows, or the reasons they
 * cannot be credited.
 *
 * @param found `{ arch, runtime: { commit, digest?, offset? } | null, appRun: { rel, sha256 } | null }`
 *              — `digest` null only where no AppImage exists yet (an AppDir), and then it is not checked
 * @param packaging `config.packaging`: `{ runtime: { [short]: entry }, appRun: { [sha256]: entry } }`
 * @param io `{ exists(path) → bool, text(path) → absolute path, taken: Set<dir> }` — `taken` holds the
 *           distribution packages' directories, which a component's must not collide with
 * @returns `{ components, rows, problems, runtime }`
 */
export function packagingComponents(found, packaging = {}, io) {
  const components = [];
  const problems = [];
  const check = (where, c) => {
    const missing = COMPONENT_FIELDS.filter((f) => !c?.[f] || (Array.isArray(c[f]) && !c[f].length));
    if (missing.length) {
      problems.push(`${where} needs ${missing.join(", ")}`);
      return false;
    }
    if (packageDir(c.dir) !== c.dir || io.taken?.has(c.dir)) {
      problems.push(`${where}: directory "${c.dir}" is unsafe or already used by a bundled package`);
      return false;
    }
    const gone = c.texts.filter((t) => !io.exists(t));
    if (gone.length) {
      problems.push(`${where}: licence text(s) missing from the repository: ${gone.join(", ")}`);
      return false;
    }
    return true;
  };

  let runtime = null;
  if (!found.runtime?.commit) {
    problems.push("the AppImage runtime's version could not be read — its statically linked libraries (libfuse is LGPL) cannot be credited");
  } else {
    const key = recordedRuntimeKey(packaging.runtime, found.runtime.commit);
    const r = key ? packaging.runtime[key] : null;
    if (!r) {
      problems.push(
        `the AppImage runtime is type2-runtime ${found.runtime.commit}, which tools/appimage-licences.config.json does not record — ` +
          `appimagetool downloads the "continuous" build, and this one has moved on. Record its components and licence texts under packaging.runtime`,
      );
    } else {
      for (const f of ["commit", "source", "read", "built"]) if (!r[f]) problems.push(`packaging.runtime.${key} needs ${f}`);
      const want = r.digest?.[found.arch];
      if (!want) problems.push(`packaging.runtime.${key} records no digest for ${found.arch} — the bytes cannot be checked`);
      else if (found.runtime.digest && found.runtime.digest !== want) {
        problems.push(`the runtime reports ${found.runtime.commit} but its bytes are not that build (${found.runtime.digest}, recorded ${want}) — not crediting it from the record`);
      }
      runtime = { ...r, key, offset: found.runtime.offset ?? null };
      for (const [i, c] of (r.components ?? []).entries()) {
        if (!check(`packaging.runtime.${key}.components[${i}]`, c)) continue;
        components.push({ ...c, kind: "runtime", arch: found.arch, object: `runtime (the AppImage's first ${found.runtime.offset ?? "?"} bytes)`, sourceName: "type2-runtime", sourceVersion: key, copiedFrom: r.built });
      }
      if (!r.components?.length) problems.push(`packaging.runtime.${key} lists no components`);
    }
  }

  if (found.appRun) {
    const a = packaging.appRun?.[found.appRun.sha256];
    if (!a) {
      problems.push(`${found.appRun.rel} (sha256 ${found.appRun.sha256}) is no AppRun that packaging.appRun records — its licence cannot be shown`);
    } else if (check(`packaging.appRun.${found.appRun.sha256.slice(0, 12)}`, a)) {
      if (a.arch !== found.arch) problems.push(`packaging.appRun.${found.appRun.sha256.slice(0, 12)} is recorded for ${a.arch}, not ${found.arch}`);
      components.push({ ...a, kind: "apprun", arch: found.arch, object: found.appRun.rel, sourceName: a.sourceName ?? a.name, sourceVersion: a.version, copiedFrom: a.built });
    }
  }

  const rows = components.map((c) => ({ rel: c.object, system: c.copiedFrom, name: c.name, version: c.version, arch: c.arch, license: c.license, sourceName: c.sourceName, sourceVersion: c.sourceVersion }));
  return { components: components.map((c) => ({ ...c, files: c.texts.map((t) => io.text(t)) })), rows, problems, runtime };
}

/**
 * Section 3 of the source offer: the runtime and AppRun, with where each component's source is.
 * ⚠ libfuse is the one with a SOURCE obligation (LGPL-2.1 §6): the runtime that links it statically is
 * itself published in full at its commit, with the build scripts and the patch, so it can be rebuilt
 * against a modified libfuse. The others are listed so the offer is complete, not because they ask.
 */
export function packagingOffer(packaging, distro) {
  if (!packaging?.components?.length) return [];
  const rt = packaging.runtime;
  const lines = [
    ``,
    `3. THE APPIMAGE RUNTIME AND AppRun (put in by the packaging tools, not from ${distro.pretty})`,
    ``,
  ];
  if (rt) {
    lines.push(
      `The first ${rt.offset ?? "part"}${rt.offset ? " bytes" : ""} of this AppImage are the AppImage runtime, type2-runtime commit ${rt.commit}`,
      `(${rt.built}). It mounts the rest of the file. It is statically linked with the`,
      `libraries listed below; libfuse is licensed under the GNU Lesser General Public License 2.1.`,
      `The complete source of the runtime itself, the scripts that build it and the patch it applies to`,
      `libfuse are published at that commit, so it can be rebuilt and relinked against a modified libfuse:`,
      `    ${rt.source}`,
      ``,
    );
  }
  if (packaging.components.some((c) => c.kind === "apprun")) {
    lines.push(`AppRun.wrapped is the program that starts the application inside the mounted AppImage.`, ``);
  }
  lines.push(`The written offer in section 2 covers these components too.`, ``, `Components (${packaging.components.length}):`, ``);
  for (const c of packaging.components) {
    lines.push(`${c.name} ${c.version} (${c.arch}) — ${c.license}, ${c.kind === "runtime" ? "in the runtime" : c.object}`);
    c.sourceCode.forEach((s, i) => lines.push(`${i ? "            " : "    source: "}${s}`));
  }
  return lines;
}

/* -- package managers ----------------------------------------------------- */

/** A licence-looking file name, for a package's documentation files. */
const LICENCE_NAME = /^(COPYING|LICEN[CS]E|COPYRIGHT|NOTICE)([._-].*)?$/i;

/**
 * RPM (Fedora, the `amdr-build` container). `run(cmd, args)` returns stdout or throws.
 * Licence files: the package's own `%license` files; else those of a package built from the same
 * source RPM (`cairo-gobject` has none, `cairo` has three); else its README/AUTHORS (`docFallback`).
 */
export function rpmAdapter(run) {
  const Q = "%{NAME}\\t%{VERSION}-%{RELEASE}\\t%{ARCH}\\t%{LICENSE}\\t%{SOURCERPM}\\n";
  let all = null;
  const lines = (s) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("(contains no files)"));
  return {
    owner(path) {
      let out;
      try {
        out = run("rpm", ["-qf", "--qf", Q, path]);
      } catch {
        return null;
      }
      const [name, version, arch, license, sourceRpm] = lines(out)[0]?.split("\t") ?? [];
      if (!name || /not owned/.test(name)) return null;
      const m = /^(.+)-([^-]+-[^-]+)\.src\.rpm$/.exec(sourceRpm ?? "");
      return { name, version, arch, license, sourceRpm, sourceName: m?.[1] ?? name, sourceVersion: m?.[2] ?? version };
    },
    licences(pkg) {
      const own = lines(run("rpm", ["-qL", pkg.name]));
      if (own.length) return { files: own, how: "own" };
      const docs = lines(run("rpm", ["-qd", pkg.name])).filter((f) => LICENCE_NAME.test(f.slice(f.lastIndexOf("/") + 1)));
      if (docs.length) return { files: docs, how: "own" };
      all ??= lines(run("rpm", ["-qa", "--qf", "%{NAME}\\t%{SOURCERPM}\\n"])).map((l) => l.split("\t"));
      for (const [sib] of all.filter(([, s]) => s === pkg.sourceRpm).sort()) {
        const files = lines(run("rpm", ["-qL", sib]));
        if (files.length) return { files, how: `the ${sib} package` };
      }
      const readme = lines(run("rpm", ["-qd", pkg.name])).filter((f) => /\/(README|AUTHORS)[^/]*$/.test(f));
      return { files: readme, how: readme.length ? "doc-fallback" : "none" };
    },
  };
}

/**
 * dpkg (Debian/Ubuntu — `.github/workflows/linux.yml`, the signed build, runs on ubuntu-22.04). Debian policy puts every
 * package's copyright and licence in `/usr/share/doc/<package>/copyright`, so that is the licence file.
 * ⚠ Ubuntu 22.04 is usr-merged: `/usr/lib/x86_64-linux-gnu/libfoo.so.1` may be registered by dpkg
 * as `/lib/x86_64-linux-gnu/libfoo.so.1`, so both spellings are asked.
 */
export function dpkgAdapter(run, exists) {
  return {
    owner(path) {
      const tries = [path];
      if (path.startsWith("/usr/lib/")) tries.push(path.slice(4));
      else if (path.startsWith("/lib/")) tries.push(`/usr${path}`);
      for (const p of tries) {
        let out;
        try {
          out = run("dpkg", ["-S", p]);
        } catch {
          continue;
        }
        // "libfoo1:amd64: /usr/lib/…" — skip diversion lines.
        const line = out.split("\n").find((l) => l && !l.startsWith("diversion"));
        const m = /^([^:\s]+)(?::([^:\s]+))?: /.exec(line ?? "");
        if (!m) continue;
        const name = m[1];
        // ⚠ Section carries the binary's component (`universe/libs`; a plain `libs` is main) — see poolPath.
        const [version, arch, sourceName, sourceVersion, section] = run("dpkg-query", ["-W", "-f=${Version}\\t${Architecture}\\t${source:Package}\\t${source:Version}\\t${Section}", `${name}${m[2] ? `:${m[2]}` : ""}`]).split("\t");
        return { name, version, arch, license: "", sourceName: sourceName || name, sourceVersion: sourceVersion || version, section: (section ?? "").trim() };
      }
      return null;
    },
    licences(pkg) {
      const f = `/usr/share/doc/${pkg.name}/copyright`;
      return exists(f) ? { files: [f], how: "own" } : { files: [], how: "none" };
    },
  };
}

/* -- the hook in tools/tauri-build.mjs -------------------------------------- */

/**
 * Which AppImages a finished `tauri` run must post-process: on Linux, after `build`, every AppImage
 * under a `bundle/appimage/` directory written DURING this run. An older AppImage left in the target
 * directory is not this build's and is not touched; `tauri dev`, `tauri signer …` touch none.
 * @param candidates `[{ path, mtimeMs }]` — the `*.AppImage` files found under `src-tauri/target`
 *
 * ⚠⚠ **Draft asks this whatever `tauri build` EXITED WITH**, where the sibling asks only after a 0.
 * Draft's `tauri build` exits 1 on every build made without the updater key: it signs last, after
 * the AppImage is written, so the unsigned AppImage a local build leaves is complete. Skipping the
 * licences on a non-zero exit would make every local AppImage the uncredited one. The build's exit
 * code is still the build's (`tools/tauri-build.mjs`).
 */
export function appImagesToProcess({ platform, argv, candidates, startedMs }) {
  if (platform !== "linux" || argv[0] !== "build") return [];
  return candidates
    .filter((c) => /\/bundle\/appimage\/[^/]+\.AppImage$/.test(c.path) && c.mtimeMs >= startedMs)
    .map((c) => c.path)
    .sort();
}
