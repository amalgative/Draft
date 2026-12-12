import type { Notice, NoticesModule } from "./core/host.ts";

/**
 * Help ▸ Acknowledgements, plus the SYSTEM LIBRARIES a Linux AppImage carries.
 *
 * ⛔ **WHY (ruled 2026-10-13: credit them in 0.6.6).** linuxdeploy copies ~165
 * shared objects from the build machine into the AppImage — GTK, WebKitGTK,
 * cairo, gdk-pixbuf, libgcrypt, flite and more, many LGPL. The generated
 * notices cannot list them: they are written from npm and cargo before the
 * bundle exists, and which libraries linuxdeploy copies depends on the machine
 * that built it (a Fedora container and an Ubuntu runner copy different
 * packages). So `tools/appimage-licences.mjs` writes each package's licence
 * files and a `notices.json` INTO the AppImage, `bundled_licences`
 * (`src-tauri/src/bundled_licences.rs`) reads them back at run time, and this
 * appends them to the screen's list.
 *
 * ⚠ **Host-side, on purpose.** The screen is the vendored licence module's and
 * is not edited here; `LicenseHost.loadNotices` is the seam it already offers,
 * and an AppImage's extra rows are just a longer `NoticesModule`.
 *
 * ⚠ `source: "vendored"` because the module's `Notice` type has three members
 * and this is the nearest — the screen does not show `source`. Widening the
 * union is the module's call, upstream.
 */

/** What `bundled_licences` returns: `notices.json` and every file beside it. */
export interface BundledLicences {
  readonly notices: string;
  readonly files: Readonly<Record<string, string>>;
}

interface BundledEntry {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly files: readonly string[];
}

function parseIndex(json: string): readonly BundledEntry[] {
  const index = JSON.parse(json) as { format?: unknown; notices?: unknown };
  if (index.format !== 1 || !Array.isArray(index.notices)) {
    throw new Error("the AppImage's notices.json is not format 1");
  }
  for (const n of index.notices as BundledEntry[]) {
    if (typeof n?.name !== "string" || typeof n.version !== "string" || typeof n.license !== "string" || !Array.isArray(n.files)) {
      throw new Error(`the AppImage's notices.json has a malformed entry: ${JSON.stringify(n)}`);
    }
  }
  return index.notices as BundledEntry[];
}

/**
 * The generated notices with the AppImage's packages appended, texts
 * deduplicated against the ones already there.
 *
 * ⚠⚠ **It THROWS rather than drops.** An entry naming a file the AppImage does
 * not hold, or one with no licence file at all, is a defect in the build, and
 * the screen's failure message ("a defect rather than an absence of
 * obligations", with the published list's address) is the honest answer. A
 * list that silently loses a library looks like compliance and is not — the
 * same premise as `tools/notices.mjs`.
 */
export function withBundled(mod: NoticesModule, bundled: BundledLicences | null): NoticesModule {
  if (!bundled) return mod;
  const texts = [...mod.LICENSE_TEXTS];
  const at = new Map(texts.map((t, i) => [t, i]));
  const extra: Notice[] = parseIndex(bundled.notices).map((n) => {
    if (!n.files.length) throw new Error(`${n.name}: the AppImage lists no licence file for it`);
    const parts = n.files.map((f) => {
      const body = bundled.files[f];
      if (body === undefined) throw new Error(`${n.name}: notices.json names ${f}, which the AppImage does not hold`);
      // Several files: each under its own name, so a reader can tell COPYING from COPYING.LIB.
      return n.files.length === 1 ? body.trim() : `── ${f.slice(f.indexOf("/") + 1)} ──\n\n${body.trim()}`;
    });
    const text = parts.join("\n\n");
    let i = at.get(text);
    if (i === undefined) {
      i = texts.push(text) - 1;
      at.set(text, i);
    }
    return { name: n.name, version: n.version, license: n.license, textIndex: i, source: "vendored" };
  });
  return { NOTICES: [...mod.NOTICES, ...extra], LICENSE_TEXTS: texts };
}
