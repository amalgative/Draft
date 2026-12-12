#!/usr/bin/env node
/**
 * **The glibc a Linux binary needs — read out of the binary, and declared by its packages.**
 *
 *     node tools/glibcFloor.mjs <elf>            prints the floor, e.g. 2.35
 *     node tools/glibcFloor.mjs <elf> --release  exits 1 if it is above the release floor
 *
 * ⛔⛔ **A `.deb` built on Fedora 44 installed on Ubuntu 22.04 and then could not start**
 * (clean-install test, 2026-10-19): `version 'GLIBC_2.39' not found`. A program
 * linked against a newer glibc than the machine has fails at the dynamic loader,
 * before a line of Draft runs, and nothing in either package said so — Tauri
 * writes no libc dependency and its rpm builder runs no `find-requires`.
 *
 * ▶ **So the packages declare what their binary needs.** `tools/tauri-build.mjs`
 * builds the binary, measures it here, and bundles with the floor injected into
 * `bundle.linux.deb.depends` (`libc6 (>= X)`) and `bundle.linux.rpm.depends`
 * (`libc.so.6(GLIBC_X)(64bit)`). A Fedora build then REFUSES to install on an
 * older system with the package manager's own sentence, instead of installing
 * and failing to start.
 *
 * ▶ **And a release may not need more than `RELEASE_GLIBC_FLOOR`.** The signed
 * Linux build is CI's, on ubuntu-22.04 (`.github/workflows/linux.yml`), whose
 * glibc is 2.35; the README promises Ubuntu 22.04 and Debian 12 on that basis.
 * `tauri-build.mjs` FAILS a CI build whose binary needs more, and says so loudly on
 * any other machine: a package from a newer distribution is honest about what it
 * needs, and is still not a release.
 *
 * ## ⚠ Read by this file, not by `objdump`
 *
 * The floor is the highest `GLIBC_x.y[.z]` in the ELF's version-needs section
 * (`.gnu.version_r`, the same list `objdump -T` and `readelf -V` print). Parsed
 * here because the build must not depend on binutils being installed, and
 * because this is a few dozen lines of a stable format. `glibcFloor.test.ts`
 * holds it against `readelf` on a real binary, as an independent oracle.
 *
 * ⚠⚠ **Versions compare as NUMBERS.** As strings `2.9` sorts above `2.39`, and
 * every glibc binary needs `GLIBC_2.2.5` and some `GLIBC_2.9`.
 *
 * ⛔ **A non-numeric `GLIBC_ABI_*` requirement is REFUSED unless it is known.**
 * `GLIBC_ABI_DT_RELR` (packed relocations) arrived in 2.36 and means "2.36 at
 * least"; ignoring an unknown one could under-declare, which is the defect.
 * `GLIBC_PRIVATE` is glibc's internal interface and no application links it.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * The most glibc a RELEASE binary may need: CI's ubuntu-22.04 runner has 2.35,
 * and the README names the distributions that follow from it.
 */
export const RELEASE_GLIBC_FLOOR = "2.35";

/** What a non-numeric `GLIBC_ABI_*` requirement implies, by the glibc that introduced it. */
const ABI_MARKERS = { GLIBC_ABI_DT_RELR: "2.36" };

const SHT_GNU_VERNEED = 0x6ffffffe;

/** Compare two dotted versions numerically: <0, 0, >0. */
export function compareVersions(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Every version an ELF needs, as `{ file, name }` — `{ file: "libc.so.6", name: "GLIBC_2.34" }`.
 *
 * ⚠ ELF64 little-endian only (x86_64, aarch64): the two architectures Draft
 * builds for Linux. Anything else is refused with a sentence, never guessed at.
 */
export function versionNeeds(buf) {
  if (buf.length < 64 || buf.readUInt32BE(0) !== 0x7f454c46) throw new Error("not an ELF file");
  if (buf[4] !== 2 || buf[5] !== 1) throw new Error("not a 64-bit little-endian ELF file");
  const shoff = Number(buf.readBigUInt64LE(0x28));
  const shentsize = buf.readUInt16LE(0x3a);
  const shnum = buf.readUInt16LE(0x3c);
  const section = (i) => {
    const o = shoff + i * shentsize;
    return {
      type: buf.readUInt32LE(o + 4),
      offset: Number(buf.readBigUInt64LE(o + 24)),
      size: Number(buf.readBigUInt64LE(o + 32)),
      link: buf.readUInt32LE(o + 40),
      info: buf.readUInt32LE(o + 44),
    };
  };
  const cstr = (at) => buf.toString("latin1", at, buf.indexOf(0, at));
  const out = [];
  for (let i = 0; i < shnum; i++) {
    const s = section(i);
    if (s.type !== SHT_GNU_VERNEED) continue;
    const strtab = section(s.link).offset;
    // sh_info is the number of Verneed entries; each points at its own Vernaux list.
    let vn = s.offset;
    for (let n = 0; n < s.info; n++) {
      const cnt = buf.readUInt16LE(vn + 2);
      const file = cstr(strtab + buf.readUInt32LE(vn + 4));
      let aux = vn + buf.readUInt32LE(vn + 8);
      for (let k = 0; k < cnt; k++) {
        out.push({ file, name: cstr(strtab + buf.readUInt32LE(aux + 8)) });
        aux += buf.readUInt32LE(aux + 12);
      }
      const next = buf.readUInt32LE(vn + 12);
      if (next === 0) break;
      vn += next;
    }
  }
  return out;
}

/**
 * The glibc floor of these needs: `{ version, file, name }` for the highest, or
 * `null` for a binary that names no glibc version at all (a static one).
 *
 * ⚠ `file` and `name` are the exact requirement that set it, because that pair is
 * what the `.rpm` must name — glibc provides `libc.so.6(GLIBC_2.39)(64bit)`, and
 * not every number has a node (there is no `GLIBC_2.40`).
 */
export function glibcFloor(needs) {
  let best = null;
  for (const { file, name } of needs) {
    if (!name.startsWith("GLIBC_") || name === "GLIBC_PRIVATE") continue;
    const numeric = /^GLIBC_(\d+(?:\.\d+)+)$/.exec(name)?.[1];
    const version = numeric ?? ABI_MARKERS[name];
    if (!version) {
      throw new Error(
        `the binary needs ${name} from ${file}, which is not a numbered glibc version and is not one ` +
          `this tool can place — add it to ABI_MARKERS with the glibc release that introduced it`,
      );
    }
    if (!best || compareVersions(version, best.version) > 0) {
      // ⚠ An ABI marker sets the deb's number, but the rpm must still name a real
      // NUMBERED node; that is chosen in `declaredDepends`.
      best = { version, file, name: numeric ? name : null };
    }
  }
  return best;
}

/**
 * The `depends` entries that declare `floor`, in each package manager's form.
 *
 * ⚠ The `.rpm` entry is a bare capability name because Tauri passes each `depends`
 * string to its rpm builder as a NAME with no version comparison: `glibc >= 2.35`
 * would be a requirement on a capability literally called that.
 */
export function declaredDepends(floor, needs) {
  const deb = `libc6 (>= ${floor.version})`;
  // The highest NUMBERED requirement, which is a node glibc really provides.
  const numbered = glibcFloor(needs.filter((n) => /^GLIBC_\d/.test(n.name)));
  const rpm = numbered ? `${numbered.file}(${numbered.name})(64bit)` : null;
  return { deb, rpm };
}

/** Is a `libc6 (>= X)` or `libc.so.6(GLIBC_X)…` entry — the one this tool owns? */
export const isGlibcEntry = (entry) => /^libc6 \(>=/.test(entry) || /^[a-z0-9_.-]+\.so\.\d+\(GLIBC_/.test(entry);

/**
 * `depends` with its glibc entry replaced by `entry`, every other entry kept in order.
 *
 * ⚠ Tauri's `--config` merges by JSON merge patch, which REPLACES arrays — so the
 * patch must carry the whole list, not the one entry.
 */
export function withGlibcEntry(depends, entry) {
  const rest = (depends ?? []).filter((d) => !isGlibcEntry(d));
  return entry ? [...rest, entry] : rest;
}

/**
 * The `tauri bundle --config` patch for a binary with these needs, from the
 * Linux block of `tauri.conf.json`. `null` when the binary needs no glibc at all.
 */
export function floorPatch(linuxConf, needs) {
  const floor = glibcFloor(needs);
  if (!floor) return null;
  const { deb, rpm } = declaredDepends(floor, needs);
  return {
    floor: floor.version,
    patch: {
      bundle: {
        linux: {
          deb: { depends: withGlibcEntry(linuxConf?.deb?.depends, deb) },
          rpm: { depends: withGlibcEntry(linuxConf?.rpm?.depends, rpm) },
        },
      },
    },
  };
}

/** Is a floor more than a release may need? */
export const aboveRelease = (version) => compareVersions(version, RELEASE_GLIBC_FLOOR) > 0;

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node tools/glibcFloor.mjs <elf> [--release]");
    process.exit(2);
  }
  const floor = glibcFloor(versionNeeds(readFileSync(file)));
  if (!floor) {
    console.log(`${file}: needs no versioned glibc`);
    process.exit(0);
  }
  console.log(floor.version);
  if (process.argv.includes("--release") && aboveRelease(floor.version)) {
    console.error(
      `glibc-floor: ${file} needs glibc ${floor.version} (${floor.name ?? "an ABI marker"} from ${floor.file}); ` +
        `a release may need at most ${RELEASE_GLIBC_FLOOR}, CI's ubuntu-22.04.`,
    );
    process.exit(1);
  }
}
