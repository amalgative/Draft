import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// The REAL rules, not a copy: tools/ is outside tsconfig, so the untyped import needs no annotation.
import { LICENCE_DIR, isBundledObject, resolveSystemPath, collect, writeInto, indexText, sourceOffer, rpmAdapter, dpkgAdapter, appImagesToProcess, dep5Licences, noticesJson, distroPretty, packagingComponents, parseRuntimeVersion, runtimeDigest, RUNTIME_WRITTEN_SECTIONS } from "./bundledLicences.mjs";
import { createHash } from "node:crypto";

/**
 * ⛔ THE LINUX APPIMAGE CARRIES ~165 SYSTEM LIBRARIES — MOSTLY LGPL — AND NOW THEIR LICENCES AND A
 * SOURCE OFFER (ruled 2026-10-13: credit them in 0.6.6). `tools/appimage-licences.mjs` runs after
 * every `npm run tauri:build` that writes an AppImage; these drive its rules with a fake AppDir and
 * fake package managers.
 *
 * ⚠ PORTED from the sibling app that solved this on 2026-10-07, with the same cases, so the two
 * implementations stay one method; Draft's additions (notices.json, DEP-5 names, the wiring) are at
 * the end.
 *
 * ⚠ STATED LIMIT: the real run (the container's rpm, CI's dpkg, a real linuxdeploy repack) cannot
 * happen in `npm test`. It was proved on a real `amdr-build` AppImage on 2026-10-13 — see the
 * CHANGELOG entry — and has to be re-proved by building, not by this file.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type Pkg = { name: string; version: string; arch: string; license: string; sourceName: string; sourceVersion: string; sourceRpm?: string };
const pkg = (name: string, over: Partial<Pkg> = {}): Pkg => ({ name, version: "1.0-1", arch: "x86_64", license: "LGPL-2.1-or-later", sourceName: name, sourceVersion: "1.0-1", ...over });

/** A fake system: AppDir file → system path → package → licence files. */
function fakeIo(over: { paths?: Record<string, string | null>; owners?: Record<string, Pkg | null>; licences?: Record<string, { files: string[]; how: string }> } = {}) {
  const paths: Record<string, string | null> = {
    "usr/lib/libglib-2.0.so.0": "/usr/lib64/libglib-2.0.so.0.8800.3",
    "usr/lib/libgio-2.0.so": "/usr/lib64/libgio-2.0.so.0.8800.3",
    "usr/lib/libsoup-3.0.so.0": "/usr/lib64/libsoup-3.0.so.0.7.0",
    "usr/libexec/webkit2gtk-4.1/WebKitWebProcess": "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess",
    ...over.paths,
  };
  const owners: Record<string, Pkg | null> = {
    "/usr/lib64/libglib-2.0.so.0.8800.3": pkg("glib2"),
    "/usr/lib64/libgio-2.0.so.0.8800.3": pkg("glib2"),
    "/usr/lib64/libsoup-3.0.so.0.7.0": pkg("libsoup3"),
    "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess": pkg("webkit2gtk4.1", { license: "LGPL-2.0-or-later AND BSD-3-Clause" }),
    ...over.owners,
  };
  const licences: Record<string, { files: string[]; how: string }> = {
    glib2: { files: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], how: "own" },
    libsoup3: { files: ["/usr/share/licenses/libsoup3/COPYING"], how: "own" },
    "webkit2gtk4.1": { files: ["/usr/share/licenses/webkit2gtk4.1/COPYING", "/usr/share/licenses/webkit2gtk4.1/LICENSE"], how: "own" },
    ...over.licences,
  };
  return {
    resolve: (rel: string) => paths[rel] ?? null,
    owner: (p: string) => owners[p] ?? null,
    licences: (p: Pkg) => licences[p.name] ?? { files: [], how: "none" },
    files: Object.keys(paths),
  };
}

test("⛔ what counts as bundled: shared objects and libexec helpers — not our binary, not AppRun, not our own output", () => {
  for (const yes of ["usr/lib/libglib-2.0.so.0", "usr/lib/libgio-2.0.so", "usr/lib/libicudata.so.77.1", "usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", "usr/libexec/webkit2gtk-4.1/WebKitNetworkProcess"]) {
    assert.equal(isBundledObject(yes), true, yes);
  }
  for (const no of ["usr/bin/amalgative-draft", "AppRun", "AppRun.wrapped", "usr/share/glib-2.0/schemas/gschemas.compiled", `${LICENCE_DIR}/glib2/libfoo.so`, "usr/lib64/gdk-pixbuf-2.0/2.10.0/loaders.cache", "usr/lib/libfoo.so.txt"]) {
    assert.equal(isBundledObject(no), false, no);
  }
});

test("⛔ the system copy: same path under / first, else the loader's name; a -devel symlink resolves to the runtime file", () => {
  const real = (p: string) => (p === "/usr/lib64/libgio-2.0.so" ? "/usr/lib64/libgio-2.0.so.0.8800.3" : p);
  const io = { exists: (p: string) => p === "/usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", byName: (b: string) => (b === "libgio-2.0.so" ? "/usr/lib64/libgio-2.0.so" : null), realpath: real };
  assert.equal(resolveSystemPath("usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", io), "/usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so");
  assert.equal(resolveSystemPath("usr/lib/libgio-2.0.so", io), "/usr/lib64/libgio-2.0.so.0.8800.3", "followed to the file whose package owns the bytes");
  assert.equal(resolveSystemPath("usr/lib/libnowhere.so.1", io), null);
});

test("⛔ collect: every file attributed to its package, each package once with its licence files", () => {
  const io = fakeIo();
  const r = collect(io.files, io);
  assert.deepEqual(r.problems, []);
  assert.equal(r.rows.length, 4);
  assert.deepEqual([...r.packages.keys()].sort(), ["glib2", "libsoup3", "webkit2gtk4.1"]);
  assert.deepEqual(r.packages.get("glib2").objects, ["usr/lib/libgio-2.0.so", "usr/lib/libglib-2.0.so.0"], "two libraries, one package");
});

test("⛔ FAILS on a library with no system copy, no owning package, or no licence file", () => {
  const nopath = fakeIo({ paths: { "usr/lib/libmystery.so.1": null } });
  const a = collect(nopath.files, nopath);
  assert.equal(a.problems.length, 1);
  assert.match(a.problems[0], /^usr\/lib\/libmystery\.so\.1: no copy of it on this system/);

  const unowned = fakeIo({ paths: { "usr/lib/libhand.so.1": "/usr/local/lib/libhand.so.1" } });
  const b = collect(unowned.files, unowned);
  assert.equal(b.problems.length, 1);
  assert.match(b.problems[0], /libhand\.so\.1: \/usr\/local\/lib\/libhand\.so\.1 is owned by no distribution package/);

  const unlicensed = fakeIo({ licences: { libsoup3: { files: [], how: "none" } } });
  const c = collect(unlicensed.files, unlicensed);
  assert.equal(c.problems.length, 1);
  assert.match(c.problems[0], /package libsoup3 1\.0-1 has no licence file/);
});

test("⚠ a README-only package is refused unless docFallback names it — and a docFallback nothing needs is refused too", () => {
  const io = fakeIo({ licences: { libsoup3: { files: ["/usr/share/doc/libsoup3/README"], how: "doc-fallback" } } });
  assert.match(collect(io.files, io).problems[0], /libsoup3 installs no licence file — only \/usr\/share\/doc\/libsoup3\/README/);
  assert.deepEqual(collect(io.files, io, { docFallback: { libsoup3: "its README states LGPL" } }).problems, []);
  const clean = fakeIo();
  const stale = collect(clean.files, clean, { docFallback: { hyphen: "reason" } });
  assert.deepEqual(stale.problems, ["docFallback names hyphen, which no bundled object needs — remove it"]);
});

test("⛔ written into a fake AppDir: licence files per package, the index, the offer with the EULA's contact", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundled-licences-"));
  try {
    const sys = join(dir, "sys");
    mkdirSync(sys);
    const files: Record<string, string> = {};
    for (const [name, text] of [["glib2-LGPL", "GNU LESSER GENERAL PUBLIC LICENSE 2.1"], ["soup-COPYING", "soup copying"], ["wk-COPYING", "webkit copying"], ["wk-LICENSE", "webkit bsd"]]) {
      writeFileSync(join(sys, name), text);
      files[name] = join(sys, name);
    }
    // A second file with the SAME name (a package's own + another directory's) must not overwrite the first.
    mkdirSync(join(sys, "other"));
    writeFileSync(join(sys, "other", "wk-COPYING"), "webkit third-party copying");
    files["other/wk-COPYING"] = join(sys, "other", "wk-COPYING");
    const io = fakeIo({
      licences: {
        glib2: { files: [files["glib2-LGPL"]], how: "own" },
        libsoup3: { files: [files["soup-COPYING"]], how: "the libsoup3-common package" },
        "webkit2gtk4.1": { files: [files["wk-COPYING"], files["wk-LICENSE"], files["other/wk-COPYING"]], how: "own" },
      },
    });
    const r = collect(io.files, io);
    const appDir = join(dir, "App.AppDir");
    mkdirSync(appDir);
    const meta = { product: "Amalgative Draft", version: "0.6.6", holder: "Amalgative LLC", contact: "support@amalgative.com", distro: { id: "fedora", pretty: "Fedora Linux 44" } };
    const { copied } = writeInto(appDir, r, meta, { mkdir: (p: string) => mkdirSync(p, { recursive: true }), copy: (a: string, b: string) => copyFileSync(a, b), write: (p: string, t: string) => writeFileSync(p, t) });
    assert.equal(copied, 5);
    const root = join(appDir, LICENCE_DIR);
    assert.deepEqual(readdirSync(root).sort(), ["INDEX.tsv", "README.txt", "SOURCE-OFFER.txt", "glib2", "libsoup3", "notices.json", "webkit2gtk4.1"]);
    // Draft's addition: the screen's index names exactly the files that were COPIED, with their de-duplicated names.
    const nj = JSON.parse(readFileSync(join(root, "notices.json"), "utf8"));
    assert.equal(nj.format, 1);
    assert.equal(nj.distro, "Fedora Linux 44");
    assert.deepEqual(nj.notices.map((n: { name: string }) => n.name), ["glib2", "libsoup3", "webkit2gtk4.1"], "one entry per PACKAGE, sorted");
    assert.deepEqual(nj.notices[2], { name: "webkit2gtk4.1", version: "1.0-1", license: "LGPL-2.0-or-later AND BSD-3-Clause", files: ["webkit2gtk4.1/wk-COPYING", "webkit2gtk4.1/wk-LICENSE", "webkit2gtk4.1/wk-COPYING.2"] });
    assert.deepEqual(nj.notices[1].files, ["libsoup3/soup-COPYING"], "WHERE-FROM.txt is a note, not a licence file, and is not listed");
    for (const n of nj.notices) for (const f of n.files) assert.ok(existsSync(join(root, f)), `${f} is listed and not written`);
    assert.equal(readFileSync(join(root, "glib2", "glib2-LGPL"), "utf8"), "GNU LESSER GENERAL PUBLIC LICENSE 2.1");
    assert.deepEqual(readdirSync(join(root, "webkit2gtk4.1")).sort(), ["wk-COPYING", "wk-COPYING.2", "wk-LICENSE"]);
    assert.equal(readFileSync(join(root, "webkit2gtk4.1", "wk-COPYING.2"), "utf8"), "webkit third-party copying");
    assert.match(readFileSync(join(root, "libsoup3", "WHERE-FROM.txt"), "utf8"), /from the libsoup3-common package/, "a sibling's licence says so");
    assert.ok(!existsSync(join(root, "glib2", "WHERE-FROM.txt")), "a package's own licence needs no note");

    const index = readFileSync(join(root, "INDEX.tsv"), "utf8").trim().split("\n");
    assert.equal(index.length, 5, "header + one line per bundled file");
    assert.ok(index.includes("usr/lib/libgio-2.0.so\tglib2\t1.0-1\tx86_64\tLGPL-2.1-or-later\tglib2\t1.0-1\t/usr/lib64/libgio-2.0.so.0.8800.3"));

    const offer = readFileSync(join(root, "SOURCE-OFFER.txt"), "utf8");
    assert.match(offer, /^Amalgative Draft 0\.6\.6 — Linux AppImage\nSOURCE CODE FOR THE BUNDLED LIBRARIES\n/);
    assert.match(offer, /for at least three years[\s\S]*Amalgative LLC[\s\S]*Write to: support@amalgative\.com/);
    assert.match(offer, /Packages \(3\):/);
    assert.match(offer, /webkit2gtk4\.1 1\.0-1 \(x86_64\) — LGPL-2\.0-or-later AND BSD-3-Clause/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* -- the source offer: the distribution's archive FIRST, the written offer as the fallback ----------- */
/**
 * ⛔ Decided 2026-10-07: point to the distributions' sources. The PRIMARY route to each bundled package's source is
 * the distribution's own archive, for the exact source package and version, derived from the package
 * manager at build time; the three-year written offer stays, worded as the FALLBACK. These drive it
 * end to end — a fake `rpm` and a fake `dpkg`, through the adapters, `collect`, the offer and the index.
 */

const META = { product: "Amalgative Draft", version: "0.6.6", holder: "Amalgative LLC", contact: "support@amalgative.com" };

/** The package block for `name` in an offer: its line and the indented lines under it. */
const block = (offer: string, name: string) => {
  const lines = offer.split("\n");
  const at = lines.findIndex((l) => l.startsWith(`${name} `));
  assert.ok(at >= 0, `${name} is not in the offer`);
  const out = [lines[at]];
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("    ")) break;
    out.push(l);
  }
  return out.join("\n");
};

test("⛔ the offer: the distribution's archive is the PRIMARY route, the written offer the FALLBACK — in that order, and saying so", () => {
  const packages = new Map([["glib2", { pkg: pkg("glib2", { version: "2.88.3-1.fc44", sourceRpm: "glib2-2.88.3-1.fc44.src.rpm", sourceVersion: "2.88.3-1.fc44" }) }]]);
  const offer = sourceOffer({ ...META, distro: { id: "fedora", pretty: "Fedora Linux 44" }, packages });
  const primary = offer.indexOf("1. FROM Fedora Linux 44 ITSELF (the primary route)");
  const fallback = offer.indexOf("2. WRITTEN OFFER (the fallback, if you cannot obtain it there)");
  const list = offer.indexOf("Packages (1):");
  assert.ok(primary > 0 && fallback > primary && list > fallback, `primary ${primary}, fallback ${fallback}, list ${list}`);
  assert.match(offer.slice(primary, fallback), /published by\nFedora Linux 44 in its own source archive\. Each package is listed with the exact source\npackage and version it was built from/);
  assert.match(offer.slice(fallback, list), /^2\. WRITTEN OFFER[^\n]*\n\nIf the distribution's copy is not available to you, then for at least three years from the\ndate you received this AppImage, Amalgative LLC will give anyone who asks a complete\nmachine-readable copy[\s\S]*Write to: support@amalgative\.com\n/);
});

test("⛔ Fedora, from a fake rpm: each package names its source RPM, Koji's copy of it, its dist-git and the download command", () => {
  const run = (cmd: string, args: string[]) => {
    assert.equal(cmd, "rpm");
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libcairo-gobject.so.2.11804.4") return "cairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo-1.18.4-6.fc44.src.rpm\n";
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libglib-2.0.so.0.8800.3") return "glib2\t2.88.3-1.fc44\tx86_64\tLGPL-2.1-or-later\tglib2-2.88.3-1.fc44.src.rpm\n";
    if (args[0] === "-qL") return `/usr/share/licenses/${args[1]}/COPYING\n`;
    throw new Error(`unexpected rpm ${args.join(" ")}`);
  };
  const a = rpmAdapter(run);
  const paths: Record<string, string> = { "usr/lib/libcairo-gobject.so.2": "/usr/lib64/libcairo-gobject.so.2.11804.4", "usr/lib/libglib-2.0.so.0": "/usr/lib64/libglib-2.0.so.0.8800.3" };
  const r = collect(Object.keys(paths), { resolve: (rel: string) => paths[rel], owner: (p: string) => a.owner(p), licences: (p: { name: string }) => a.licences(p) });
  assert.deepEqual(r.problems, []);
  const offer = sourceOffer({ ...META, distro: { id: "fedora", pretty: "Fedora Linux 44" }, packages: r.packages });
  assert.equal(
    block(offer, "cairo-gobject"),
    [
      "cairo-gobject 1.18.4-6.fc44 (x86_64) — LGPL-2.1-only OR MPL-1.1",
      "    source: source RPM cairo-1.18.4-6.fc44.src.rpm",
      "            https://kojipkgs.fedoraproject.org/packages/cairo/1.18.4/6.fc44/src/cairo-1.18.4-6.fc44.src.rpm",
      "            https://src.fedoraproject.org/rpms/cairo",
      "            dnf download --source cairo-1.18.4-6.fc44",
    ].join("\n"),
    "a subpackage points at the SOURCE RPM it was built from, not at its own name",
  );
  assert.match(block(offer, "glib2"), /kojipkgs\.fedoraproject\.org\/packages\/glib2\/2\.88\.3\/1\.fc44\/src\/glib2-2\.88\.3-1\.fc44\.src\.rpm/);
  const index = indexText(r.rows).split("\n");
  assert.ok(index.includes("usr/lib/libcairo-gobject.so.2\tcairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo\t1.18.4-6.fc44\t/usr/lib64/libcairo-gobject.so.2.11804.4"), "INDEX.tsv records the source package and its version");
});

test("⛔ Ubuntu, from a fake dpkg: the source package on Launchpad, its .dsc in the pool for a package in main, and apt-get source", () => {
  const db: Record<string, { pkg: string; q: string }> = {
    "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4": { pkg: "libglib2.0-0:amd64", q: "2.72.4-0ubuntu2.6\tamd64\tglib2.0\t2.72.4-0ubuntu2.6\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libzstd.so.1.4.8": { pkg: "libzstd1:amd64", q: "1.4.8+dfsg-3build1\tamd64\tlibzstd\t1.4.8+dfsg-3build1\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libnss3.so": { pkg: "libnss3:amd64", q: "2:3.98-0ubuntu0.22.04.2\tamd64\tnss\t2:3.98-0ubuntu0.22.04.2\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libayatana-appindicator3.so.1.0.0": { pkg: "libayatana-appindicator3-1:amd64", q: "0.5.90-7ubuntu2\tamd64\tlibayatana-appindicator\t0.5.90-7ubuntu2\tuniverse/libs" },
  };
  const run = (cmd: string, args: string[]) => {
    if (cmd === "dpkg" && db[args[1]]) return `${db[args[1]].pkg}: ${args[1]}\n`;
    if (cmd === "dpkg-query") {
      assert.equal(args[1], "-f=${Version}\\t${Architecture}\\t${source:Package}\\t${source:Version}\\t${Section}");
      const hit = Object.values(db).find((d) => d.pkg === args[2]);
      if (hit) return hit.q;
    }
    throw new Error(`unexpected ${cmd} ${args.join(" ")}`);
  };
  const a = dpkgAdapter(run, () => true);
  const rels = Object.fromEntries(Object.keys(db).map((p) => [`usr/lib/${p.slice(p.lastIndexOf("/") + 1)}`, p]));
  const r = collect(Object.keys(rels), { resolve: (rel: string) => rels[rel], owner: (p: string) => a.owner(p), licences: (p: { name: string }) => a.licences(p) });
  assert.deepEqual(r.problems, []);
  const offer = sourceOffer({ ...META, distro: { id: "ubuntu", pretty: "Ubuntu 22.04.5 LTS" }, packages: r.packages });
  assert.match(offer, /1\. FROM Ubuntu 22\.04\.5 LTS ITSELF \(the primary route\)/);
  assert.equal(
    block(offer, "libglib2.0-0"),
    [
      "libglib2.0-0 2.72.4-0ubuntu2.6 (amd64)",
      "    source: source package glib2.0 2.72.4-0ubuntu2.6",
      "            https://launchpad.net/ubuntu/+source/glib2.0/2.72.4-0ubuntu2.6",
      "            http://archive.ubuntu.com/ubuntu/pool/main/g/glib2.0/glib2.0_2.72.4-0ubuntu2.6.dsc",
      "            apt-get source glib2.0=2.72.4-0ubuntu2.6",
    ].join("\n"),
  );
  assert.match(block(offer, "libzstd1"), /\n {12}http:\/\/archive\.ubuntu\.com\/ubuntu\/pool\/main\/libz\/libzstd\/libzstd_1\.4\.8\+dfsg-3build1\.dsc\n/, "a lib… source lives under pool/main/lib<letter>/");
  const nss = block(offer, "libnss3");
  assert.match(nss, /https:\/\/launchpad\.net\/ubuntu\/\+source\/nss\/2:3\.98-0ubuntu0\.22\.04\.2\n/, "Launchpad names the version WITH its epoch");
  assert.match(nss, /pool\/main\/n\/nss\/nss_3\.98-0ubuntu0\.22\.04\.2\.dsc\n/, "a pool file name carries no epoch");
  const aya = block(offer, "libayatana-appindicator3-1");
  assert.match(aya, /https:\/\/launchpad\.net\/ubuntu\/\+source\/libayatana-appindicator\/0\.5\.90-7ubuntu2/);
  assert.doesNotMatch(aya, /pool\//, "a binary in universe may come from a source in main — no pool path is guessed");
  assert.match(aya, /apt-get source libayatana-appindicator=0\.5\.90-7ubuntu2$/);
  const index = indexText(r.rows).split("\n");
  assert.ok(index.includes("usr/lib/libnss3.so\tlibnss3\t2:3.98-0ubuntu0.22.04.2\tamd64\t(see the package's copyright file)\tnss\t2:3.98-0ubuntu0.22.04.2\t/usr/lib/x86_64-linux-gnu/libnss3.so"), "INDEX.tsv records the source package and its version");
  assert.equal(indexText([]), "object\tpackage\tversion\tarch\tlicence\tsource package\tsource version\tcopied from\n");
});

test("⛔ dpkg: owner from `dpkg -S` (trying the usr-merged spelling), licence = /usr/share/doc/<pkg>/copyright", () => {
  const calls: string[] = [];
  const run = (cmd: string, args: string[]) => {
    calls.push(`${cmd} ${args.join(" ")}`);
    if (cmd === "dpkg" && args[1] === "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4") throw new Error("dpkg-query: no path found");
    if (cmd === "dpkg" && args[1] === "/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4") return "diversion by x from: y\nlibglib2.0-0:amd64: /lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4\n";
    if (cmd === "dpkg-query") return "2.72.4-0ubuntu2.6\tamd64\tglib2.0\t2.72.4-0ubuntu2.6\tlibs";
    throw new Error("unexpected");
  };
  const a = dpkgAdapter(run, (f: string) => f === "/usr/share/doc/libglib2.0-0/copyright");
  const p = a.owner("/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4");
  assert.deepEqual(p, { name: "libglib2.0-0", version: "2.72.4-0ubuntu2.6", arch: "amd64", license: "", sourceName: "glib2.0", sourceVersion: "2.72.4-0ubuntu2.6", section: "libs" });
  assert.ok(calls.some((c) => c.startsWith("dpkg-query") && c.endsWith("libglib2.0-0:amd64")), "the arch-qualified name is queried");
  assert.deepEqual(a.licences(p), { files: ["/usr/share/doc/libglib2.0-0/copyright"], how: "own" });
  assert.deepEqual(a.licences({ ...p, name: "nolicence" }), { files: [], how: "none" });
  assert.equal(dpkgAdapter(() => { throw new Error("not owned"); }, () => true).owner("/opt/x.so"), null);
});

test("⛔ rpm: own %license files, else its docs, else a sibling from the same source RPM, else README (doc-fallback)", () => {
  const db: Record<string, { L: string[]; d: string[] }> = {
    glib2: { L: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], d: [] },
    libXau: { L: [], d: ["/usr/share/doc/libXau/COPYING", "/usr/share/doc/libXau/README"] },
    "cairo-gobject": { L: [], d: [] },
    cairo: { L: ["/usr/share/licenses/cairo/COPYING", "/usr/share/licenses/cairo/COPYING-LGPL-2.1"], d: [] },
    "cairo-devel": { L: [], d: [] },
    hyphen: { L: [], d: ["/usr/share/doc/hyphen/AUTHORS", "/usr/share/doc/hyphen/README", "/usr/share/doc/hyphen/ChangeLog"] },
  };
  const run = (cmd: string, args: string[]) => {
    if (args[0] === "-qL") return (db[args[1]]?.L ?? ["(contains no files)"]).join("\n") + "\n";
    if (args[0] === "-qd") return db[args[1]].d.join("\n") + "\n";
    if (args[0] === "-qa") return "cairo-devel\tcairo-1.18.4-6.fc44.src.rpm\ncairo\tcairo-1.18.4-6.fc44.src.rpm\ncairo-gobject\tcairo-1.18.4-6.fc44.src.rpm\nglib2\tglib2-2.88.3-1.fc44.src.rpm\n";
    if (args[0] === "-qf") {
      if (args[3] === "/usr/lib64/libcairo-gobject.so.2.11804.4") return "cairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo-1.18.4-6.fc44.src.rpm\n";
      return "file /x is not owned by any package\n";
    }
    throw new Error(`unexpected ${cmd} ${args}`);
  };
  const a = rpmAdapter(run);
  const cg = a.owner("/usr/lib64/libcairo-gobject.so.2.11804.4");
  assert.deepEqual(cg, { name: "cairo-gobject", version: "1.18.4-6.fc44", arch: "x86_64", license: "LGPL-2.1-only OR MPL-1.1", sourceRpm: "cairo-1.18.4-6.fc44.src.rpm", sourceName: "cairo", sourceVersion: "1.18.4-6.fc44" });
  assert.equal(a.owner("/x"), null, "not owned");
  assert.deepEqual(a.licences({ name: "glib2" }), { files: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], how: "own" });
  assert.deepEqual(a.licences({ name: "libXau" }), { files: ["/usr/share/doc/libXau/COPYING"], how: "own" }, "a COPYING in the docs is the package's own");
  assert.deepEqual(a.licences(cg), { files: ["/usr/share/licenses/cairo/COPYING", "/usr/share/licenses/cairo/COPYING-LGPL-2.1"], how: "the cairo package" }, "the sibling that HAS licence files, not cairo-devel");
  assert.deepEqual(a.licences({ name: "hyphen", sourceRpm: "hyphen-2.8.8-28.fc44.src.rpm" }), { files: ["/usr/share/doc/hyphen/AUTHORS", "/usr/share/doc/hyphen/README"], how: "doc-fallback" });
});

test("⛔ the tauri-build.mjs hook: only a Linux `build`, only AppImages written during this run", () => {
  const candidates = [
    { path: "/r/src-tauri/target/release/bundle/appimage/App_0.6.4_amd64.AppImage", mtimeMs: 2000 },
    { path: "/r/src-tauri/target/release/bundle/appimage/App_0.6.2_amd64.AppImage", mtimeMs: 500 },
    { path: "/r/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/App_0.6.4_amd64.AppImage", mtimeMs: 1000 },
    { path: "/r/src-tauri/target/release/bundle/appimage/.licences-work/repacked.AppImage", mtimeMs: 3000 },
  ];
  const fresh = ["/r/src-tauri/target/release/bundle/appimage/App_0.6.4_amd64.AppImage", "/r/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/App_0.6.4_amd64.AppImage"].sort();
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["build"], candidates, startedMs: 1000 }), fresh);
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["build", "--bundles", "appimage"], candidates, startedMs: 1000 }), fresh);
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["dev"], candidates, startedMs: 1000 }), [], "not dev");
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["signer", "sign", "x"], candidates, startedMs: 1000 }), [], "not signer");
  assert.deepEqual(appImagesToProcess({ platform: "darwin", argv: ["build"], candidates, startedMs: 1000 }), [], "not off Linux");
});

/* -- Draft's additions ------------------------------------------------------------------------------ */

test("⚠ DEP-5: a machine-readable copyright file's License names, unique and in order; free text gives none", () => {
  const dep5 = [
    "Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/",
    "Upstream-Name: glib",
    "",
    "Files: *",
    "Copyright: 1995-2022 The GLib authors",
    "License: LGPL-2.1+",
    "",
    "Files: gio/gdbus-2.0/codegen/*",
    "License: LGPL-2.1+",
    "",
    "Files: debian/*",
    "License: LGPL-2.1+ or GPL-2+  ",
    "",
    "License: LGPL-2.1+",
    " This library is free software; you can redistribute it and/or",
    " License: an indented continuation line is licence TEXT, not a field",
  ].join("\n");
  assert.equal(dep5Licences(dep5), "LGPL-2.1+, LGPL-2.1+ or GPL-2+");
  assert.equal(dep5Licences("This package was debianized by someone.\n\nLicense: GPL\n"), "", "no Format: line, so not DEP-5 — no guess");
});

test("⚠ a dpkg package (no licence field) gets its DEP-5 names in notices.json; an rpm package keeps its own", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundled-licences-dep5-"));
  try {
    const copyright = join(dir, "copyright");
    writeFileSync(copyright, "Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/\n\nFiles: *\nLicense: LGPL-2.1+\n");
    const io = fakeIo({
      owners: { "/usr/lib64/libglib-2.0.so.0.8800.3": pkg("libglib2.0-0", { license: "" }), "/usr/lib64/libgio-2.0.so.0.8800.3": pkg("libglib2.0-0", { license: "" }) },
      licences: { "libglib2.0-0": { files: [copyright], how: "own" }, libsoup3: { files: [copyright], how: "own" }, "webkit2gtk4.1": { files: [copyright], how: "own" } },
    });
    const r = collect(io.files, io);
    assert.deepEqual(r.problems, []);
    const appDir = join(dir, "App.AppDir");
    const fsIo = { mkdir: (p: string) => mkdirSync(p, { recursive: true }), copy: (a: string, b: string) => copyFileSync(a, b), write: (p: string, t: string) => writeFileSync(p, t), read: (p: string) => readFileSync(p, "utf8") };
    writeInto(appDir, r, { ...META, distro: { id: "ubuntu", pretty: "Ubuntu 22.04.5 LTS" } }, fsIo);
    const nj = JSON.parse(readFileSync(join(appDir, LICENCE_DIR, "notices.json"), "utf8"));
    const by = Object.fromEntries(nj.notices.map((n: { name: string; license: string }) => [n.name, n.license]));
    assert.equal(by["libglib2.0-0"], "LGPL-2.1+", "read from the copyright file the AppImage carries");
    assert.equal(by.libsoup3, "LGPL-2.1-or-later", "a package-manager licence field wins over the file");
    // Without `read` there is no guess either.
    const bare = noticesJson(r, new Map([["libglib2.0-0", ["libglib2.0-0/copyright"]]]), { pretty: "x" });
    assert.equal(JSON.parse(bare).notices.find((n: { name: string }) => n.name === "libglib2.0-0").license, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⚠ the distribution is named without the container image's variant", () => {
  assert.equal(distroPretty({ ID: "fedora", PRETTY_NAME: "Fedora Linux 44 (Toolbx Container Image)", VARIANT: "Toolbx Container Image" }), "Fedora Linux 44");
  assert.equal(distroPretty({ ID: "ubuntu", PRETTY_NAME: "Ubuntu 22.04.5 LTS" }), "Ubuntu 22.04.5 LTS");
  assert.equal(distroPretty({ ID: "fedora", PRETTY_NAME: "Fedora Linux 44 (Workstation Edition)", VARIANT: "Something Else" }), "Fedora Linux 44 (Workstation Edition)", "only its OWN variant is removed");
  assert.equal(distroPretty({ ID: "x" }), "x");
});

test("⛔ the CLI finds the source offer's holder (NOTICE) and contact (the licensing module) in THIS repository", () => {
  // Driven for real, over an EMPTY AppDir in --dry-run: it reads both before anything else and refuses
  // without them. ⚠ The distribution-dependent half (a docFallback no bundled file needs is refused on
  // Fedora) is not asserted: this is about the two reads, which happen first on every distribution.
  const dir = mkdtempSync(join(tmpdir(), "appimage-holder-"));
  try {
    const r = spawnSync(process.execPath, [join(REPO, "tools/appimage-licences.mjs"), dir, "--dry-run"], { encoding: "utf8" });
    const out = `${r.stdout}${r.stderr}`;
    assert.doesNotMatch(out, /could not read/, out);
    assert.match(out, /appimage-licences: 0 bundled files → 0 attributed/, out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Source with block and line comments removed, so a guard reads code and not prose about it. */
const code = (path: string) =>
  readFileSync(join(REPO, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

test("⛔⛔ the wiring: tauri:build runs the tool on every fresh AppImage, whatever tauri exited with", async () => {
  const pkgJson = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  assert.equal(pkgJson.scripts["tauri:build"], "node tools/tauri-build.mjs");
  const src = code("tools/tauri-build.mjs");
  assert.match(src, /appImagesToProcess\(/, "the hook asks which AppImages");
  assert.match(src, /new URL\("\.\/appimage-licences\.mjs", import\.meta\.url\)/, "and runs THIS tool on them");
  assert.match(src, /\[tool, "--appimage", file\]/);
  // ⚠ Not behind a `status === 0`: a build without the updater key exits 1 with a complete AppImage.
  assert.match(src, /process\.exit\(buildExit\(r\.status, bundledLicences\(/, "the hook runs before the exit, unconditionally");
  const { buildExit } = await import("./tauri-build.mjs");
  assert.equal(buildExit(0, 0), 0);
  assert.equal(buildExit(0, 1), 1, "a licence failure fails a build that otherwise passed");
  assert.equal(buildExit(1, 0), 1, "the unsigned local build still exits 1, as it always has");
  assert.equal(buildExit(101, 1), 101, "tauri's own failure code is kept");
  assert.equal(buildExit(null, 0), 1, "killed by a signal is a failure");
});

/**
 * ⚠ Since 2026-10-27 the workflows are PUBLISHED with the snapshot (the public repository is
 * CI's home), so this runs in every copy. Until then `.github/` was internal and it skipped
 * in the public one.
 */
test("⛔⛔ the signed build (linux.yml) goes through tauri:build, not around it", () => {
  // Comment lines stripped: the workflow's own prose names `npx tauri build`.
  const yml = readFileSync(join(REPO, ".github/workflows/linux.yml"), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(yml, /npm run tauri:build -- --bundles appimage,deb,rpm/);
  assert.doesNotMatch(yml, /npx tauri build/, "a bare tauri build writes an AppImage with no bundled-library licences");
});

/* -- what the PACKAGING TOOLS put in: the runtime and AppRun ------------------------------------------ */
/**
 * ⛔⛔ Every AppImage begins with the type2-runtime — a static binary with libfuse (LGPL-2.1), squashfuse,
 * zstd, zlib, musl and mimalloc in it — and carries AppImageKit's AppRun as `AppRun.wrapped`. No package
 * manager attributes either, so until 2026-10-13 neither was credited. These drive the rules that
 * identify them BY THEIR BYTES and refuse what nobody has recorded.
 */

/** A minimal little-endian ELF64: a section-name table, some "code", and the four sections appimagetool writes. */
function fakeRuntime(fill: Record<string, number> = {}, code = 0x11): Buffer {
  const names = ["", ".shstrtab", ".text", ...RUNTIME_WRITTEN_SECTIONS];
  const strtab = Buffer.from(names.join("\0") + "\0", "latin1");
  const nameOff = names.map((_, i) => names.slice(0, i).reduce((n, x) => n + x.length + 1, 0));
  const sizes = [0, strtab.length, 64, 16, 32, 32, 64];
  let at = 64;
  const offs = sizes.map((sz) => ((at += sz), at - sz));
  const shoff = at;
  const buf = Buffer.alloc(shoff + names.length * 64);
  buf.writeUInt32BE(0x7f454c46, 0);
  buf[4] = 2;
  buf[5] = 1;
  buf.writeBigUInt64LE(BigInt(shoff), 0x28);
  buf.writeUInt16LE(64, 0x3a);
  buf.writeUInt16LE(names.length, 0x3c);
  buf.writeUInt16LE(1, 0x3e);
  strtab.copy(buf, offs[1]);
  buf.fill(code, offs[2], offs[2] + sizes[2]);
  names.forEach((n, i) => {
    const o = shoff + i * 64;
    buf.writeUInt32LE(nameOff[i], o);
    buf.writeBigUInt64LE(BigInt(offs[i]), o + 0x18);
    buf.writeBigUInt64LE(BigInt(sizes[i]), o + 0x20);
    if (fill[n] !== undefined) buf.fill(fill[n], offs[i], offs[i] + sizes[i]);
  });
  return buf;
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

test("⛔ the runtime's identity: the commit it reports, and its bytes with appimagetool's own sections zeroed", () => {
  assert.equal(parseRuntimeVersion("AppImage runtime version: https://github.com/AppImage/type2-runtime/commit/8f39b89\n"), "8f39b89");
  assert.equal(parseRuntimeVersion("no runtime here"), null);
  const released = fakeRuntime();
  // ⚠ Every pack writes its own MD5 into .digest_md5, so the raw prefix NEVER equals the release.
  const packed = fakeRuntime({ ".digest_md5": 0xab, ".upd_info": 0x55 });
  assert.notEqual(sha(packed), sha(released), "the fixture must differ where a pack writes");
  assert.equal(runtimeDigest(packed, sha)!.digest, sha(released), "a pack's own digest does not change which runtime it is");
  assert.equal(runtimeDigest(released, sha)!.digest, sha(released));
  assert.notEqual(runtimeDigest(fakeRuntime({}, 0x22), sha)!.digest, sha(released), "different CODE is a different runtime");
  assert.equal(runtimeDigest(Buffer.from("#!/bin/sh\necho not an ELF\n" + "x".repeat(64)), sha), null);
});

const T = { lgpl: "t/LGPL2.txt", fuseLicence: "t/fuse-LICENSE", appRunLicence: "t/AppRun-LICENSE" };
const APPRUN_SHA = "a".repeat(64);
const PACKAGING = {
  runtime: {
    "8f39b89": {
      commit: "8f39b89e2ac31e1640b3d3f7e9a5108e6ce805fa",
      built: "a CI build",
      digest: { x86_64: "D1" },
      source: "https://example.test/type2-runtime/tree/8f39b89",
      read: "2026-10-13",
      components: [
        { dir: "runtime-libfuse", name: "libfuse", version: "3.15.0", license: "LGPL-2.1-only", texts: [T.fuseLicence, T.lgpl], from: "its tag", sourceCode: ["https://example.test/fuse-3.15.0.tar.xz", "patched with mount.c.diff"] },
      ],
    },
  },
  appRun: {
    [APPRUN_SHA]: { arch: "x86_64", dir: "apprun-AppImageKit", name: "AppImageKit AppRun", sourceName: "AppImageKit", version: "continuous (5735cc5)", license: "MIT", built: "a mirror", texts: [T.appRunLicence], from: "its LICENSE", sourceCode: ["https://example.test/AppRun.c"] },
  },
};
const FOUND = { arch: "x86_64", runtime: { commit: "8f39b89", digest: "D1", offset: 944632 }, appRun: { rel: "AppRun.wrapped", sha256: APPRUN_SHA } };
const pio = (over: { exists?: (t: string) => boolean; taken?: string[] } = {}) => ({ exists: over.exists ?? (() => true), text: (t: string) => `/repo/${t}`, taken: new Set(over.taken ?? ["glib2"]) });

test("⛔ a recorded runtime and AppRun become licence entries and index rows", () => {
  const r = packagingComponents(FOUND, PACKAGING, pio());
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.components.map((c: { name: string }) => c.name), ["libfuse", "AppImageKit AppRun"]);
  assert.deepEqual(r.components[0].files, ["/repo/t/fuse-LICENSE", "/repo/t/LGPL2.txt"]);
  assert.deepEqual(r.rows[0], { rel: "runtime (the AppImage's first 944632 bytes)", system: "a CI build", name: "libfuse", version: "3.15.0", arch: "x86_64", license: "LGPL-2.1-only", sourceName: "type2-runtime", sourceVersion: "8f39b89" });
  assert.equal(r.rows[1].rel, "AppRun.wrapped");
  // An AppDir has no runtime bytes yet: the commit is checked, the digest cannot be.
  assert.deepEqual(packagingComponents({ ...FOUND, runtime: { commit: "8f39b89", digest: null } }, PACKAGING, pio()).problems, []);
});

test("⛔⛔ what nobody recorded FAILS: an unknown runtime, other bytes, an unread version, an unknown AppRun, a missing text", () => {
  const problems = (found: object, io = pio(), packaging: object = PACKAGING) => packagingComponents(found, packaging, io).problems.join("\n");
  assert.match(problems({ ...FOUND, runtime: { commit: "1234567", digest: "D9" } }), /type2-runtime 1234567, which tools\/appimage-licences\.config\.json does not record/);
  assert.match(problems({ ...FOUND, runtime: { commit: "8f39b89", digest: "OTHER" } }), /its bytes are not that build/);
  assert.match(problems({ ...FOUND, runtime: null }), /runtime's version could not be read/);
  assert.match(problems({ ...FOUND, arch: "aarch64" }), /records no digest for aarch64/);
  assert.match(problems({ ...FOUND, appRun: { rel: "AppRun.wrapped", sha256: "b".repeat(64) } }), /is no AppRun that packaging\.appRun records/);
  // ⛔ THE GUARD: a component whose licence text is not in the repository is not credited, and FAILS.
  const gone = packagingComponents(FOUND, PACKAGING, pio({ exists: (t) => t !== T.lgpl }));
  assert.match(gone.problems.join("\n"), /licence text\(s\) missing from the repository: t\/LGPL2\.txt/);
  assert.ok(!gone.components.some((c: { name: string }) => c.name === "libfuse"), "a component with a missing text was credited anyway");
  // …and so does one that names no text at all.
  const noTexts = structuredClone(PACKAGING);
  noTexts.runtime["8f39b89"].components[0].texts = [];
  assert.match(problems(FOUND, pio(), noTexts), /components\[0\] needs texts/);
  assert.match(problems(FOUND, pio({ taken: ["runtime-libfuse"] })), /already used by a bundled package/);
});

test("⛔ written into a fake AppDir: a directory per component, index rows, section 3 of the offer, notices.json entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "bundled-packaging-"));
  try {
    const repo = join(dir, "repo");
    for (const [t, body] of [[T.fuseLicence, "libfuse LICENSE"], [T.lgpl, "GNU LESSER GENERAL PUBLIC LICENSE 2.1"], [T.appRunLicence, "MIT AppRun"]]) {
      mkdirSync(dirname(join(repo, t)), { recursive: true });
      writeFileSync(join(repo, t), body);
    }
    const io = fakeIo({ licences: { glib2: { files: [join(repo, T.lgpl)], how: "own" }, libsoup3: { files: [join(repo, T.lgpl)], how: "own" }, "webkit2gtk4.1": { files: [join(repo, T.lgpl)], how: "own" } } });
    const result = collect(io.files, io);
    result.packaging = packagingComponents(FOUND, PACKAGING, { exists: (t: string) => existsSync(join(repo, t)), text: (t: string) => join(repo, t), taken: new Set(result.packages.keys()) });
    assert.deepEqual(result.packaging.problems, []);
    const appDir = join(dir, "App.AppDir");
    mkdirSync(appDir);
    const meta = { product: "Amalgative Draft", version: "0.6.6", holder: "Amalgative LLC", contact: "support@amalgative.com", distro: { id: "fedora", pretty: "Fedora Linux 44" } };
    writeInto(appDir, result, meta, { mkdir: (p: string) => mkdirSync(p, { recursive: true }), copy: (a: string, b: string) => copyFileSync(a, b), write: (p: string, t: string) => writeFileSync(p, t), read: (p: string) => readFileSync(p, "utf8") });
    const root = join(appDir, LICENCE_DIR);
    assert.deepEqual(readdirSync(join(root, "runtime-libfuse")).sort(), ["LGPL2.txt", "WHERE-FROM.txt", "fuse-LICENSE"]);
    assert.equal(readFileSync(join(root, "runtime-libfuse", "LGPL2.txt"), "utf8"), "GNU LESSER GENERAL PUBLIC LICENSE 2.1");
    assert.match(readFileSync(join(root, "runtime-libfuse", "WHERE-FROM.txt"), "utf8"), /its tag[\s\S]*fuse-3\.15\.0\.tar\.xz/);
    const index = readFileSync(join(root, "INDEX.tsv"), "utf8").trim().split("\n");
    assert.ok(index.includes("runtime (the AppImage's first 944632 bytes)\tlibfuse\t3.15.0\tx86_64\tLGPL-2.1-only\ttype2-runtime\t8f39b89\ta CI build"));
    assert.ok(index.some((l) => l.startsWith("AppRun.wrapped\tAppImageKit AppRun\t")));
    const offer = readFileSync(join(root, "SOURCE-OFFER.txt"), "utf8");
    const s3 = offer.indexOf("3. THE APPIMAGE RUNTIME AND AppRun");
    assert.ok(s3 > offer.indexOf("2. WRITTEN OFFER"), "section 3 follows the written offer it relies on");
    assert.match(offer.slice(s3), /The first 944632 bytes of this AppImage are the AppImage runtime, type2-runtime commit 8f39b89e2ac31e1640b3d3f7e9a5108e6ce805fa/);
    assert.match(offer.slice(s3), /relinked against a modified libfuse:\n {4}https:\/\/example\.test\/type2-runtime\/tree\/8f39b89/);
    assert.match(offer.slice(s3), /libfuse 3\.15\.0 \(x86_64\) — LGPL-2\.1-only, in the runtime\n {4}source: https:\/\/example\.test\/fuse-3\.15\.0\.tar\.xz\n {12}patched with mount\.c\.diff/);
    const nj = JSON.parse(readFileSync(join(root, "notices.json"), "utf8"));
    const fuse = nj.notices.find((n: { name: string }) => n.name === "libfuse");
    assert.deepEqual(fuse, { name: "libfuse", version: "3.15.0", license: "LGPL-2.1-only", files: ["runtime-libfuse/fuse-LICENSE", "runtime-libfuse/LGPL2.txt"] });
    for (const n of nj.notices) {
      assert.ok(n.files.length, `${n.name} is listed with no licence file`);
      for (const f of n.files) assert.ok(existsSync(join(root, f)), `${f} is listed and not written`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * ⛔⛔ THE REAL RECORD: every runtime and AppRun it names resolves, with every component's licence text in
 * the repository. Deleting a text — or a component's `texts` — fails here, in the plain suite, rather than
 * at the end of a 15-minute container build.
 */
test("⛔⛔ the recorded runtime and AppRun: every component carries licence texts that are in the repository", () => {
  const config = JSON.parse(readFileSync(join(REPO, "tools/appimage-licences.config.json"), "utf8"));
  const io = { exists: (t: string) => existsSync(join(REPO, t)), text: (t: string) => join(REPO, t), taken: new Set<string>() };
  const runtimes = Object.entries(config.packaging.runtime) as [string, { digest: Record<string, string>; components: unknown[] }][];
  const appRuns = Object.entries(config.packaging.appRun) as [string, { arch: string }][];
  assert.ok(runtimes.length && appRuns.length);
  const used = new Set<string>();
  for (const [commit, r] of runtimes) {
    for (const [arch, digest] of Object.entries(r.digest)) {
      const appRun = appRuns.find(([, a]) => a.arch === arch);
      const got = packagingComponents({ arch, runtime: { commit, digest, offset: 1 }, appRun: appRun ? { rel: "AppRun.wrapped", sha256: appRun[0] } : null }, config.packaging, io);
      assert.deepEqual(got.problems, [], `runtime ${commit} (${arch})`);
      assert.equal(got.components.length, r.components.length + (appRun ? 1 : 0), "a component was dropped");
      for (const c of got.components) for (const t of c.texts) used.add(t);
    }
  }
  // An orphan text is a claim about nothing; it is also the half a deleted component leaves behind.
  const walk = (d: string): string[] => readdirSync(join(REPO, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  assert.deepEqual(walk("tools/appimage-texts").filter((f) => !used.has(f)), []);
});
