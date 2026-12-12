import { describe, expect, it } from "vitest";
import { withBundled, type BundledLicences } from "./bundledNotices";
import type { NoticesModule } from "./core/host.ts";

/**
 * Help ▸ Acknowledgements in a Linux AppImage lists the system libraries that
 * AppImage carries (ruled 2026-10-13: credit them in 0.6.6). The tool writes
 * `notices.json` and the licence files into the AppImage
 * (`tools/bundledLicences.mjs`), `bundled_licences` reads them back, and
 * `withBundled` appends them — these drive that last step with the shape the
 * Rust command returns.
 */

const BASE: NoticesModule = {
  NOTICES: [{ name: "some-npm-package", version: "1.0.0", license: "MIT", textIndex: 0, source: "npm" }],
  LICENSE_TEXTS: ["MIT License\n\nCopyright (c) The authors"],
};

const LGPL = "GNU LESSER GENERAL PUBLIC LICENSE\nVersion 2.1, February 1999";

const index = (notices: unknown[]) => JSON.stringify({ format: 1, distro: "Fedora Linux 44", notices });

const bundled = (over: Partial<BundledLicences> = {}): BundledLicences => ({
  notices: index([
    { name: "cairo-gobject", version: "1.18.4-6.fc44", license: "LGPL-2.1-only OR MPL-1.1", files: ["cairo-gobject/COPYING", "cairo-gobject/COPYING-LGPL-2.1"] },
    { name: "glib2", version: "2.88.3-1.fc44", license: "LGPL-2.1-or-later", files: ["glib2/COPYING"] },
    { name: "libsoup3", version: "3.6.5-1.fc44", license: "LGPL-2.0-or-later", files: ["libsoup3/COPYING"] },
  ]),
  files: {
    "INDEX.tsv": "object\tpackage\n",
    "cairo-gobject/COPYING": "Cairo is free software.\n",
    "cairo-gobject/COPYING-LGPL-2.1": `${LGPL}\n`,
    "cairo-gobject/WHERE-FROM.txt": "This package installs no licence file of its own.\n",
    "glib2/COPYING": `${LGPL}\n`,
    "libsoup3/COPYING": `\n${LGPL}\n\n`,
  },
  ...over,
});

describe("⛔ the AppImage's system libraries in Help ▸ Acknowledgements", () => {
  it("⛔ not an AppImage (null): the generated list, untouched", () => {
    expect(withBundled(BASE, null)).toBe(BASE);
  });

  it("⛔ every package becomes a row after the generated ones, with its version and licence", () => {
    const m = withBundled(BASE, bundled());
    expect(m.NOTICES.slice(0, 1)).toEqual(BASE.NOTICES);
    expect(m.NOTICES.slice(1).map((n) => [n.name, n.version, n.license])).toEqual([
      ["cairo-gobject", "1.18.4-6.fc44", "LGPL-2.1-only OR MPL-1.1"],
      ["glib2", "2.88.3-1.fc44", "LGPL-2.1-or-later"],
      ["libsoup3", "3.6.5-1.fc44", "LGPL-2.0-or-later"],
    ]);
    // The generated texts keep their indices, so the existing rows still open their own text.
    expect(m.LICENSE_TEXTS[0]).toBe(BASE.LICENSE_TEXTS[0]);
  });

  it("⛔ each row opens its package's FULL licence text; several files each under its own name", () => {
    const m = withBundled(BASE, bundled());
    const text = (name: string) => m.LICENSE_TEXTS[m.NOTICES.find((n) => n.name === name)!.textIndex!];
    expect(text("glib2")).toBe(LGPL);
    expect(text("cairo-gobject")).toBe(`── COPYING ──\n\nCairo is free software.\n\n── COPYING-LGPL-2.1 ──\n\n${LGPL}`);
    expect(text("cairo-gobject"), "a WHERE-FROM note is not a licence text").not.toContain("installs no licence file");
  });

  it("⚠ the same text is stored once (glib2 and libsoup3 differ only in surrounding blank lines)", () => {
    const m = withBundled(BASE, bundled());
    const glib = m.NOTICES.find((n) => n.name === "glib2")!;
    const soup = m.NOTICES.find((n) => n.name === "libsoup3")!;
    expect(glib.textIndex).toBe(soup.textIndex);
    expect(m.LICENSE_TEXTS.length).toBe(1 + 2);
  });

  it("⛔⛔ a listed file the AppImage does not hold THROWS — the screen says 'defect', never a shorter list", () => {
    const files = { ...bundled().files };
    delete (files as Record<string, string>)["glib2/COPYING"];
    expect(() => withBundled(BASE, bundled({ files }))).toThrow(/glib2: notices\.json names glib2\/COPYING, which the AppImage does not hold/);
  });

  it("⛔ a package with no licence file, and a malformed or unknown-format index, throw too", () => {
    expect(() => withBundled(BASE, bundled({ notices: index([{ name: "x", version: "1", license: "", files: [] }]) }))).toThrow(/x: the AppImage lists no licence file/);
    expect(() => withBundled(BASE, bundled({ notices: JSON.stringify({ format: 2, notices: [] }) }))).toThrow(/not format 1/);
    expect(() => withBundled(BASE, bundled({ notices: index([{ name: "x", version: 1, license: "", files: [] }]) }))).toThrow(/malformed entry/);
    expect(() => withBundled(BASE, bundled({ notices: "{" }))).toThrow();
  });
});
