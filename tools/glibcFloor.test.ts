import { describe, expect, it } from "vitest";
import { runUnless } from "../src/testing/privateFixtures";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  RELEASE_GLIBC_FLOOR,
  aboveRelease,
  compareVersions,
  declaredDepends,
  floorPatch,
  glibcFloor,
  isGlibcEntry,
  versionNeeds,
  withGlibcEntry,
} from "./glibcFloor.mjs";

/**
 * ⛔⛔ **A package built on Fedora 44 installed on Ubuntu 22.04 and could not
 * start** — `version 'GLIBC_2.39' not found` — because nothing declared what
 * the binary needs. `glibcFloor.mjs` reads it out of the ELF, and
 * `tauri-build.mjs` writes it into both packages' dependencies.
 */

/**
 * A minimal ELF64 little-endian file whose only content is a `.gnu.version_r`
 * section and the string table it names — enough for `versionNeeds`, and every
 * number in it chosen by the test.
 */
function elfNeeding(files: Record<string, string[]>): Buffer {
  const strs: string[] = [""];
  const at = (s: string) => {
    let off = 0;
    for (const x of strs) {
      if (x === s) return off;
      off += Buffer.byteLength(x) + 1;
    }
    strs.push(s);
    return off;
  };
  const entries = Object.entries(files);
  const verneed: Buffer[] = [];
  entries.forEach(([file, names], i) => {
    const vn = Buffer.alloc(16);
    vn.writeUInt16LE(1, 0);
    vn.writeUInt16LE(names.length, 2);
    vn.writeUInt32LE(at(file), 4);
    vn.writeUInt32LE(16, 8); // the aux list follows this entry directly
    vn.writeUInt32LE(i === entries.length - 1 ? 0 : 16 + 16 * names.length, 12);
    verneed.push(vn);
    names.forEach((name, k) => {
      const aux = Buffer.alloc(16);
      aux.writeUInt32LE(0x1234, 0);
      aux.writeUInt32LE(at(name), 8);
      aux.writeUInt32LE(k === names.length - 1 ? 0 : 16, 12);
      verneed.push(aux);
    });
  });
  const strtab = Buffer.concat(strs.map((s) => Buffer.from(`${s}\0`, "latin1")));
  const vr = Buffer.concat(verneed);
  const head = Buffer.alloc(64);
  head.writeUInt32BE(0x7f454c46, 0);
  head[4] = 2; // ELFCLASS64
  head[5] = 1; // little-endian
  const strOff = 64, vrOff = strOff + strtab.length, shOff = vrOff + vr.length;
  head.writeBigUInt64LE(BigInt(shOff), 0x28);
  head.writeUInt16LE(64, 0x3a);
  head.writeUInt16LE(3, 0x3c);
  const sh = (type: number, offset: number, size: number, link: number, info: number) => {
    const b = Buffer.alloc(64);
    b.writeUInt32LE(type, 4);
    b.writeBigUInt64LE(BigInt(offset), 24);
    b.writeBigUInt64LE(BigInt(size), 32);
    b.writeUInt32LE(link, 40);
    b.writeUInt32LE(info, 44);
    return b;
  };
  return Buffer.concat([
    head,
    strtab,
    vr,
    sh(0, 0, 0, 0, 0),
    sh(3, strOff, strtab.length, 0, 0), // SHT_STRTAB
    sh(0x6ffffffe, vrOff, vr.length, 1, entries.length), // SHT_GNU_verneed
  ]);
}

describe("⛔ the glibc floor, read out of the binary", () => {
  it("⚠ versions compare as NUMBERS — as strings 2.9 sorts above 2.39", () => {
    expect(compareVersions("2.9", "2.39")).toBeLessThan(0);
    expect(compareVersions("2.2.5", "2.3")).toBeLessThan(0);
    expect(compareVersions("2.35", "2.35")).toBe(0);
    expect(compareVersions("2.36", "2.35")).toBeGreaterThan(0);
  });

  it("⛔ every need is read, and the floor is the highest — the fixture a string sort gets wrong", () => {
    const needs = versionNeeds(
      elfNeeding({ "libc.so.6": ["GLIBC_2.2.5", "GLIBC_2.9", "GLIBC_2.34"], "libgcc_s.so.1": ["GCC_3.0"] }),
    );
    expect(needs).toEqual([
      { file: "libc.so.6", name: "GLIBC_2.2.5" },
      { file: "libc.so.6", name: "GLIBC_2.9" },
      { file: "libc.so.6", name: "GLIBC_2.34" },
      { file: "libgcc_s.so.1", name: "GCC_3.0" },
    ]);
    expect(glibcFloor(needs)).toEqual({ version: "2.34", file: "libc.so.6", name: "GLIBC_2.34" });
  });

  /**
   * ⚠ The highest requirement may come from a library that is not libc, and the
   * `.rpm` must name THAT one: glibc provides `libm.so.6(GLIBC_2.38)(64bit)`.
   */
  it("⚠ the floor names the library that set it", () => {
    const needs = versionNeeds(elfNeeding({ "libc.so.6": ["GLIBC_2.34"], "libm.so.6": ["GLIBC_2.38"] }));
    expect(glibcFloor(needs)).toEqual({ version: "2.38", file: "libm.so.6", name: "GLIBC_2.38" });
    expect(declaredDepends(glibcFloor(needs)!, needs)).toEqual({
      deb: "libc6 (>= 2.38)",
      rpm: "libm.so.6(GLIBC_2.38)(64bit)",
    });
  });

  /**
   * ⛔ `GLIBC_ABI_DT_RELR` is how a binary with packed relocations says "2.36":
   * `/usr/bin/ls` on Fedora 44 carries it. The `.deb` floor rises to 2.36, and
   * the `.rpm` still names a real numbered node, because glibc provides no
   * versioned capability for the marker.
   */
  it("⛔ an ABI marker raises the floor, and the rpm still names a numbered node", () => {
    const needs = versionNeeds(elfNeeding({ "libc.so.6": ["GLIBC_2.34", "GLIBC_ABI_DT_RELR"] }));
    const floor = glibcFloor(needs)!;
    expect(floor.version).toBe("2.36");
    expect(declaredDepends(floor, needs)).toEqual({ deb: "libc6 (>= 2.36)", rpm: "libc.so.6(GLIBC_2.34)(64bit)" });
  });

  it("⛔ an UNKNOWN non-numeric requirement is refused, never ignored — ignoring it could under-declare", () => {
    const needs = versionNeeds(elfNeeding({ "libc.so.6": ["GLIBC_2.34", "GLIBC_ABI_SOMETHING_NEW"] }));
    expect(() => glibcFloor(needs)).toThrow(/GLIBC_ABI_SOMETHING_NEW/);
  });

  it("⚠ GLIBC_PRIVATE and other libraries' versions are not glibc floors", () => {
    const needs = versionNeeds(elfNeeding({ "libc.so.6": ["GLIBC_2.17", "GLIBC_PRIVATE"], "libz.so.1": ["ZLIB_1.2.9"] }));
    expect(glibcFloor(needs)?.version).toBe("2.17");
    expect(glibcFloor(versionNeeds(elfNeeding({ "libz.so.1": ["ZLIB_1.2.9"] })))).toBeNull();
  });

  it("⚠ a file that is not a 64-bit little-endian ELF is refused with a sentence", () => {
    expect(() => versionNeeds(Buffer.from("#!/bin/sh\necho hi\n".padEnd(80)))).toThrow(/not an ELF/);
    const elf32 = elfNeeding({ "libc.so.6": ["GLIBC_2.0"] });
    elf32[4] = 1;
    expect(() => versionNeeds(elf32)).toThrow(/64-bit/);
  });

  /**
   * ✅ **An independent instrument agrees, on a real binary.** `readelf` is
   * binutils' reader; this file's is its own. Skipped where binutils is absent.
   */
  const real = ["/usr/bin/ls", "/bin/ls"].find((p) => existsSync(p));
  let readelf = "";
  try {
    if (real) readelf = execFileSync("readelf", ["-V", "--wide", real], { encoding: "utf8" });
  } catch {
    readelf = "";
  }
  runUnless((!real || !readelf) && "binutils' readelf, or a system binary for it to read, is not on this machine").it("✅ on a real binary, the same needs readelf prints", () => {
    const theirs = [...readelf.matchAll(/Name: (GLIBC_[A-Z0-9_.]+)/g)].map((m) => m[1]).sort();
    const ours = versionNeeds(readFileSync(real!))
      .map((n: { name: string }) => n.name)
      .filter((n: string) => n.startsWith("GLIBC_"))
      .sort();
    expect(theirs.length, "vacuity: readelf found versions to compare").toBeGreaterThan(3);
    expect(ours).toEqual(theirs);
  });
});

describe("⛔ the floor goes into BOTH packages' dependencies", () => {
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const linux = conf.bundle.linux;

  it("⚠ the entries tauri.conf.json carries are the ones this tool replaces", () => {
    expect(linux.deb.depends.filter(isGlibcEntry)).toEqual(["libc6 (>= 2.35)"]);
    expect(linux.rpm.depends.filter(isGlibcEntry)).toEqual(["libc.so.6(GLIBC_2.35)(64bit)"]);
    // ⚠ And they say the release floor, not some other number.
    expect(linux.deb.depends[0]).toBe(`libc6 (>= ${RELEASE_GLIBC_FLOOR})`);
  });

  /**
   * ⚠ Tauri's `--config` merges by JSON merge patch, which REPLACES an array —
   * so the patch carries every entry, with only the glibc one changed.
   */
  it("⛔ the patch replaces the glibc entry and keeps every other one, in order", () => {
    expect(withGlibcEntry(["libfoo1", "libc6 (>= 2.35)", "libbar2"], "libc6 (>= 2.39)")).toEqual([
      "libfoo1",
      "libbar2",
      "libc6 (>= 2.39)",
    ]);
    const needs = versionNeeds(elfNeeding({ "libc.so.6": ["GLIBC_2.39"] }));
    const r = floorPatch(linux, needs)!;
    expect(r.floor).toBe("2.39");
    expect(r.patch.bundle.linux.deb.depends).toEqual(["libc6 (>= 2.39)"]);
    expect(r.patch.bundle.linux.rpm.depends).toEqual(["libc.so.6(GLIBC_2.39)(64bit)"]);
  });

  it("⛔ a release may need 2.35 at most — CI's ubuntu-22.04 — and 2.39 is above it", () => {
    expect(RELEASE_GLIBC_FLOOR).toBe("2.35");
    expect(aboveRelease("2.35")).toBe(false);
    expect(aboveRelease("2.34")).toBe(false);
    expect(aboveRelease("2.39")).toBe(true);
    expect(aboveRelease("2.4")).toBe(false);
  });
});
