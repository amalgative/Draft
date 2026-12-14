import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { execFileSync } from "node:child_process";

/**
 * ⛔⛔ **THE `.deb` AND `.rpm` SHIPPED TWICE WITH EMPTY METADATA, AND NOTHING
 * COULD SEE IT.**
 *
 * They were published with 0.6.0 B1 and 0.6.1 B and **installed by nobody** —
 * the AppImage is the only Linux artefact anyone had ever run. Installing them on
 * 2026-09-16 found six defects in under an hour, none of which 10,838 tests could
 * reach, because a package's metadata is not code:
 *
 * | | was |
 * |---|---|
 * | RPM `License:` | **empty** |
 * | DEB `Maintainer:` | `Amalgative` — no email, a Debian policy violation |
 * | DEB long description | the literal string `(none)` |
 * | desktop `Categories=` | **empty** — the app appears under NO menu category |
 * | `/usr/share/doc/…/copyright` | absent |
 * | `fileAssociations` | absent — a `.amdr` does not open Draft |
 *
 * ⚠ The good news is the half that was actually unknown: **both packages install
 * cleanly, their dependencies resolve, and the binary runs** — verified by
 * installing the RPM in Fedora and the DEB in a throwaway Debian container, with
 * `ldd` reporting zero unresolved libraries in each.
 *
 * ⚠⚠ **`publisher` in `tauri.conf.json` does NOT set the Debian Maintainer when
 * `Cargo.toml` has an author** — the schema says so, and setting `publisher`
 * alone left `Maintainer: Amalgative` in a REBUILT package. That is why this
 * checks `Cargo.toml` rather than only the Tauri config: the field a reader
 * expects to be authoritative is not.
 */

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  bundle?: Record<string, unknown>;
};
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8");

describe("⛔ the Linux packages carry the metadata an installer shows", () => {
  const bundle = conf.bundle ?? {};

  /** ⚠ Vacuity first: every assertion below reads this object. */
  it("⚠ the bundle block is really being read", () => {
    expect(Object.keys(bundle).length, "no bundle config found").toBeGreaterThan(3);
  });

  const required: [string, RegExp][] = [
    // ⛔ Empty on the RPM until 2026-09-16. A package with no licence is one an
    // administrator cannot evaluate. ⚠ It read "Proprietary" while Draft shipped
    // under the beta EULA; Draft is Apache-2.0 from 0.6.6 (2026-10-10), and this
    // field IS the RPM `License:` header, so it must name exactly that.
    ["license", /^Apache-2\.0$/],
    // ⛔ The DEB's long description was the literal `(none)`.
    ["longDescription", /drafting/i],
    ["shortDescription", /\S/],
    // ⛔ Empty `Categories=` puts the app in no application-menu category at all.
    ["category", /^GraphicsAndDesign$/],
    // ⚠ Without "All rights reserved" (2026-10-13): reserving every right contradicts the
    // licence the same package ships in /usr/share/doc.
    ["copyright", /^Copyright © \d{4} Amalgative LLC$/],
    ["homepage", /^https:\/\//],
    /**
     * ⛔⛔ **THIS REQUIRED `<`, AND `<` IS WHAT BREAKS THE WINDOWS INSTALLER.**
     * It read `/</` — enforcing a `Name <email>` shape — and WiX puts
     * `publisher` into an XML attribute, where `<` is invalid: `candle.exe`
     * fails with CNDL0104. Every Windows build had to override it by hand.
     *
     * ⚠⚠ **And the docblock above already said this guard was on the wrong
     * field:** *"`publisher` does NOT set the Debian Maintainer when
     * `Cargo.toml` has an author"*. It has one — `Amalgative LLC
     * <support@amalgative.com>` — and the test below asserts it. **So the email
     * was never needed here; the guard was enforcing a Debian requirement
     * against a field that does not satisfy it, on a value that broke a
     * different platform.**
     *
     * ▶ Now it asserts the opposite and for a reason: a publisher a reader
     * recognises, with **no XML metacharacter** in it.
     */
    ["publisher", /^[^<>&"']+$/],
  ];

  for (const [key, shape] of required) {
    it(`⛔ bundle.${key} is set and looks right`, () => {
      const v = bundle[key];
      expect(typeof v, `bundle.${key} is missing — an installer shows a blank`).toBe("string");
      expect(String(v)).toMatch(shape);
    });
  }

  /**
   * ⛔⛔ **THE ONE THAT `tauri.conf.json` CANNOT FIX.** `bundle.publisher` maps to
   * the Debian Maintainer **only when `Cargo.toml` has no author**. It has one, so
   * the author is what ships — and Debian policy wants `Name <email>`. Setting
   * `publisher` alone left `Maintainer: Amalgative` in a rebuilt package, which is
   * how this was found: by rebuilding and re-reading rather than by believing the
   * config.
   */
  it("⛔⛔ Cargo's author carries an EMAIL — it, not `publisher`, becomes the Maintainer", () => {
    const m = /^authors\s*=\s*\[([^\]]*)\]/m.exec(cargo);
    expect(m, "no authors in Cargo.toml — this guard is now blind").not.toBeNull();
    expect(
      m![1],
      "a bare name is a Debian policy violation, and 0.6.2 shipped with one",
    ).toMatch(/<[^@>]+@[^>]+>/);
  });
});

/**
 * ✅ **BOTH GAPS CLOSED 2026-09-17.** These two tests read *"if this is set, delete
 * this test"* — so they were deleted, and replaced by assertions on what now ships.
 *
 * ⚠ A pinned gap is only worth pinning while it is a gap; leaving the old tests
 * green by weakening them is how a pin outlives its subject.
 */
describe("✅ the copyright file, GENERATED and never committed", () => {
  /**
   * ⛔⛔ **The licence must not exist twice.** Debian policy wants
   * `/usr/share/doc/<pkg>/copyright` and `licenseFile` produces it. Until 0.6.6 it
   * was built from the beta agreement in `src/licensing/eula.ts`; since Draft went
   * open source (2026-10-10) it is built from the repository's own `LICENSE` and
   * `NOTICE`, so a committed copy would be a second licence text to drift.
   *
   * ▶ `tools/genPackaging.mjs` writes it at build time into a GITIGNORED directory,
   * and **checks `LICENSE` against the official Apache-2.0 hash before writing**. A
   * generator that only copies is a copy with extra steps; the check is what makes
   * it not one.
   */
  it("⛔ licenseFile points into the generated, gitignored directory", () => {
    expect(conf.bundle?.licenseFile).toBe("gen/copyright");
  });

  it("⛔⛔ the generated file is NOT committed — it would be a second licence text", () => {
    const ignored = readFileSync(".gitignore", "utf8");
    expect(ignored, "src-tauri/gen/ must stay ignored or the copy gets committed").toMatch(
      /^src-tauri\/gen\/$/m,
    );
  });

  it("⚠ the build generates them — a path pointing at nothing bundles nothing", () => {
    const conf2 = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
      build?: { beforeBuildCommand?: string };
    };
    expect(conf2.build?.beforeBuildCommand ?? "").toContain("packaging");
  });

  /**
   * ⛔⛔ **`licenseFile` ALONE SHIPS NOTHING ON LINUX — measured in a built `.deb`.**
   *
   * Setting `bundle.licenseFile` produced **no** `/usr/share/doc/<pkg>/copyright`
   * at all; Tauri's schema says "the appropriate bundles" and deb is not one of
   * them. The file arrives through `linux.deb.files` / `linux.rpm.files` instead,
   * and `licenseFile` is kept only because it is right for the platforms that do
   * honour it.
   *
   * ⚠ This is the same shape as `bundle.publisher` not setting the Debian
   * Maintainer: **a bundle config key that looks authoritative and is inert.**
   * Neither was caught by reading the config, and both were caught by building the
   * package and reading it back.
   */
  /**
   * ⚠ **VERIFIED IN BOTH PACKAGES, 2026-09-17.** The `.deb` was read back when this
   * landed; the `.rpm` was configured identically and **assumed** for a few hours,
   * which is the same shape as the three inert keys that made this change
   * necessary. It was then built and listed:
   *
   * | | deb | rpm |
   * |---|---|---|
   * | `/usr/share/doc/amalgative-draft/copyright` | ✓ | ✓ |
   * | `/usr/share/mime/packages/amalgative-draft.xml` | ✓ | ✓ |
   * | `.desktop` MimeType | ✓ | ✓ |
   *
   * ⚠ The RPM header then read `License: Proprietary`, which was EMPTY before the
   * metadata fix — so that fix was confirmed in the rpm path too, not just the deb.
   * It reads `License: Apache-2.0` from 0.6.6; the NOTICE row joined the same day
   * (2026-10-13) and has not yet been read back out of a built package.
   */
  it("⛔⛔ the copyright ships through deb.files — licenseFile alone did NOT", () => {
    const lin = (conf.bundle as { linux?: Record<string, { files?: Record<string, string> }> })
      ?.linux;
    /**
     * ⚠⚠ **`appimage` was MISSING from this list until 2026-09-17**, and the
     * AppImage is the artefact testers actually run — the only Linux artefact
     * anyone had run at all before the deb and rpm were first installed. Wiring
     * `deb.files` and `rpm.files` and stopping there is the same
     * verified-one-path-assumed-the-rest shape the rpm nearly shipped with.
     *
     * ⛔ **What the AppImage PROVES and what it does not.** Measured: both files
     * are inside the bundle (214 → 216 files), and the `.desktop` carries its
     * `MimeType=` line — Tauri writes that regardless of bundler. **Whether the
     * mime definition is ever REGISTERED with the desktop is not proven**: an
     * AppImage is not installed, and integration tools like `appimaged` or
     * AppImageLauncher extract the `.desktop` and icons without necessarily
     * installing mime packages. So on the AppImage the copyright genuinely ships
     * and the association may still not bind. Shipping it is right either way —
     * it is inert if unused and correct if used — but it is not the same claim as
     * the deb and rpm, where the file lands in a real system path.
     */
    /**
     * ⚠ **Three shapes since 2026-10-19, one per artefact.** The AppImage keeps
     * the full text and the full NOTICE; the `.deb` refers to Debian's own copy
     * of the licence and drops the AppImage paragraph; the `.rpm` ships LICENSE
     * where Fedora keeps licences (`/usr/share/licenses/<name>/`). See
     * `genPackaging.mjs`. Each still carries a licence AND the NOTICE.
     */
    const expected: Record<string, Record<string, string>> = {
      deb: {
        "/usr/share/doc/amalgative-draft/copyright": "gen/pkg/copyright",
        "/usr/share/doc/amalgative-draft/NOTICE": "gen/pkg/NOTICE",
        "/usr/share/metainfo/com.amalgative.draft.metainfo.xml": "gen/com.amalgative.draft.metainfo.xml",
      },
      rpm: {
        "/usr/share/licenses/amalgative-draft/LICENSE": "../LICENSE",
        "/usr/share/licenses/amalgative-draft/NOTICE": "gen/pkg/NOTICE",
        "/usr/share/metainfo/com.amalgative.draft.metainfo.xml": "gen/com.amalgative.draft.metainfo.xml",
      },
      appimage: {
        "/usr/share/doc/amalgative-draft/copyright": "gen/copyright",
        "/usr/share/doc/amalgative-draft/NOTICE": "gen/NOTICE",
        "/usr/share/metainfo/Amalgative Draft.appdata.xml": "gen/com.amalgative.draft.metainfo.xml",
      },
    };
    for (const pkg of ["deb", "rpm", "appimage"]) {
      const files = lin?.[pkg]?.files ?? {};
      for (const [dest, src] of Object.entries(expected[pkg]!)) {
        // ⛔ Apache-2.0 §4(a) and §4(d): a redistribution carries the licence AND the NOTICE.
        expect(files[dest], `${pkg} does not ship ${dest}`).toBe(src);
      }
      expect(
        files["/usr/share/mime/packages/amalgative-draft.xml"],
        `${pkg} ships no mime definition, so the OS cannot map .amdr to anything`,
      ).toBe("gen/amalgative-draft.xml");
    }
  });
});

/**
 * ⛔ **What the generated files SAY, read after running the generator.** The config half above
 * says where they go; this says the copyright file is the licence and NOTICE, not the beta
 * agreement it was built from until 0.6.6, and that no line of it reserves every right.
 */
describe("⛔ the packaged copyright and NOTICE are Apache-2.0's, from LICENSE and NOTICE", () => {
  /**
   * ⚠ Caught rather than left to throw: the generator REFUSES on a bad input (a reflowed
   * LICENSE, a `bundle.license` that is not Apache-2.0), and a throw at collection time takes
   * the whole file down as "no tests" — hiding the config assertions above, which say why.
   */
  let refused = "";
  try {
    execFileSync(process.execPath, ["--import", "tsx", "tools/genPackaging.mjs"], {
      stdio: ["ignore", "ignore", "pipe"],
    });
  } catch (e) {
    refused = String((e as { stderr?: unknown }).stderr ?? e);
  }
  const readOr = (p: string): string => {
    try {
      return readFileSync(p, "utf8") as string;
    } catch {
      return "";
    }
  };
  const copyright = readOr("src-tauri/gen/copyright");
  const notice = readOr("src-tauri/gen/NOTICE");
  const LICENSE = readOr("LICENSE");
  const NOTICE = readOr("NOTICE");

  it("⛔ the generator runs — it refuses on a licence it cannot vouch for", () => {
    expect(refused, "tools/genPackaging.mjs refused, so nothing below describes this tree").toBe("");
  });

  it("⚠ vacuity — the licence and the notice are really there", () => {
    expect(LICENSE).toContain("Apache License");
    expect(LICENSE.length).toBeGreaterThan(10_000);
    expect(NOTICE).toMatch(/Copyright \d{4} Amalgative LLC/);
  });

  it("⛔ the copyright file carries LICENSE verbatim and NOTICE verbatim", () => {
    expect(copyright.endsWith(LICENSE), "the licence is not the tail of the copyright file, byte for byte").toBe(true);
    expect(copyright.startsWith(NOTICE.trimEnd()), "the copyright file does not open with the NOTICE").toBe(true);
    expect(copyright).toMatch(/^License: Apache-2\.0$/m);
  });

  it("⛔⛔ and nothing of the beta agreement or the old metadata is left in it", () => {
    for (const gone of ["BETA TEST LICENSE AGREEMENT", "All rights reserved", "Proprietary", "Licensor:", "expire"]) {
      expect(copyright, `the copyright file still says "${gone}"`).not.toContain(gone);
    }
  });

  it("⛔ the shipped NOTICE is the repository's NOTICE", () => {
    expect(notice).toBe(NOTICE);
  });

  it("⛔ the long description no longer says the build expires", () => {
    expect(String(conf.bundle?.longDescription)).not.toMatch(/expire/i);
  });

  const pkgNotice = readOr("src-tauri/gen/pkg/NOTICE");
  const debCopyright = readOr("src-tauri/gen/pkg/copyright");

  /**
   * ⛔ **The `.deb` and `.rpm` said "the Linux AppImage also carries shared
   * libraries"** (clean install, 2026-10-19) — a paragraph about a different
   * artefact. A system package links the distribution's own libraries.
   */
  it("⛔ the .deb and .rpm NOTICE leaves out the AppImage paragraph, and only that", () => {
    expect(NOTICE, "vacuity: the repository NOTICE has the paragraph to leave out").toMatch(/AppImage/);
    expect(pkgNotice).not.toMatch(/AppImage/i);
    expect(pkgNotice).toMatch(/Copyright \d{4} Amalgative LLC/);
    for (const para of NOTICE.trimEnd().split(/\n\s*\n/).filter((p) => !/AppImage/.test(p))) {
      expect(pkgNotice, "a paragraph that is not about the AppImage went missing").toContain(para);
    }
  });

  /**
   * ⚠ **The `.deb` points at Debian's copy of the licence** — lintian reports a
   * full Apache-2.0 text in a copyright file as two errors. Every Debian system
   * has `/usr/share/common-licenses/Apache-2.0` (base-files).
   */
  it("⚠ the .deb copyright names Apache-2.0 and Debian's common-licenses copy", () => {
    expect(debCopyright).toMatch(/^License: Apache-2\.0$/m);
    expect(debCopyright).toContain("/usr/share/common-licenses/Apache-2.0");
    expect(debCopyright.startsWith(pkgNotice.trimEnd())).toBe(true);
    expect(debCopyright, "the full text is the AppImage's and the rpm's, not the deb's").not.toContain(
      "TERMS AND CONDITIONS FOR USE",
    );
  });

  it("⛔ the generated AppStream metainfo XML matches tauri.conf.json and MIME associations", () => {
    const metainfo = readOr("src-tauri/gen/com.amalgative.draft.metainfo.xml");
    expect(metainfo.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    for (const tag of [
      "<id>com.amalgative.draft</id>",
      '<launchable type="desktop-id">Amalgative Draft.desktop</launchable>',
      "<metadata_license>CC0-1.0</metadata_license>",
      "<project_license>Apache-2.0</project_license>",
      "<name>Amalgative Draft</name>",
      "<summary>2D/3D drafting</summary>",
      '<developer id="com.amalgative">',
      "<name>Amalgative LLC</name>",
      "<mediatype>application/vnd.amalgative.draft</mediatype>",
      "<mediatype>application/vnd.amalgative.draft.template</mediatype>",
      "<mediatype>application/vnd.amalgative.draft.system</mediatype>",
    ]) {
      expect(metainfo, `missing ${tag}`).toContain(tag);
    }
    for (const gone of ["expire", "Proprietary", "All rights reserved"]) {
      expect(metainfo, `metainfo still says "${gone}"`).not.toContain(gone);
    }
  });
});

/**
 * ⛔⛔ **WHAT THE 2026-10-19 CLEAN-INSTALL TEST FOUND** (Debian 12/13, Ubuntu
 * 22.04/24.04, Fedora 44), each pinned on the config Tauri reads. Whether a
 * built package really carries it is a separate claim, read out of the
 * packages themselves after a build.
 */
describe("⛔ the .deb and .rpm a clean install found wanting", () => {
  const linux = (conf.bundle as { linux?: Record<string, Record<string, unknown>> })?.linux ?? {};
  const deb = linux.deb ?? {};
  const rpm = linux.rpm ?? {};

  /**
   * ⛔⛔ **The `.desktop` started Draft with no file.** Its MimeType line said
   * Draft handles `.amdr`, and `Exec=` carried no field code, so Open With and
   * a double-click opened an empty window. `%F` is what hands the files over.
   */
  it("⛔⛔ the .desktop's Exec carries %F, in the template both packages use", () => {
    expect(deb.desktopTemplate).toBe("linux/main.desktop");
    expect(rpm.desktopTemplate).toBe("linux/main.desktop");
    const template = readFileSync("src-tauri/linux/main.desktop", "utf8");
    const body = template.replace(/\{\{!--[\s\S]*?--\}\}/g, "");
    expect(body).toMatch(/^Exec=\{\{exec\}\} %F$/m);
    // ⚠ StartupWMClass is the binary name, as Tauri's own template has it — the
    // class the window reports. A literal here would drift from the binary.
    expect(body).toMatch(/^StartupWMClass=\{\{exec\}\}$/m);
    // ⚠ Tauri's own fields are all still there, so the template is Tauri's plus %F.
    for (const field of ["Categories={{categories}}", "Icon={{icon}}", "Name={{name}}", "MimeType={{mime_type}}", "Type=Application"]) {
      expect(body, field).toContain(field);
    }
  });

  it("⛔ both packages RECOMMEND xdg-utils and cups-client — Show in Folder and printing need them", () => {
    expect(deb.recommends).toEqual(["xdg-utils", "cups-client"]);
    expect(rpm.recommends).toEqual(["xdg-utils", "cups-client"]);
  });

  it("⚠ the .deb has a Section", () => {
    expect(deb.section).toBe("graphics");
  });

  /**
   * ⛔⛔ **A binary built on Fedora 44 needs glibc 2.39, and on Ubuntu 22.04 it
   * INSTALLED and then could not start.** Nothing declared a floor. These are
   * the RELEASE floor — the most a build on CI's ubuntu-22.04 can need — and
   * `npm run tauri:build` replaces them with what the binary it has just built
   * actually needs (`tools/glibcFloor.mjs`), so a package never promises less
   * than its own binary requires.
   *
   * ⚠ The `.rpm` names a SYMBOL VERSION, not `glibc >= 2.35`: Tauri hands each
   * entry to the rpm builder as a bare NAME, so `glibc >= 2.35` would require a
   * capability literally called that, which nothing provides.
   */
  it("⛔⛔ both packages declare the glibc floor, in the form each package manager reads", () => {
    expect(deb.depends).toEqual(["libc6 (>= 2.35)"]);
    expect(rpm.depends).toEqual(["libc.so.6(GLIBC_2.35)(64bit)"]);
  });

  /**
   * ⚠ Debian policy and rpmlint both want description lines under 80 columns,
   * and Tauri writes `longDescription` one line per line of the string.
   */
  it("⚠ the long description is wrapped under 80 columns", () => {
    const lines = String(conf.bundle?.longDescription).split("\n");
    expect(lines.length, "vacuity: it is wrapped at all").toBeGreaterThan(1);
    for (const l of lines) expect(l.length, l).toBeLessThan(80);
  });

  /**
   * ⛔ **The `.rpm` left its doc directory behind, empty.** Tauri's rpm builder
   * adds files, never the directories holding them, so nothing owned it.
   */
  it("⛔ the .rpm removes its licence directory on erase, and only on erase", () => {
    expect(rpm.postRemoveScript).toBe("linux/rpm-postun.sh");
    const script = readFileSync("src-tauri/linux/rpm-postun.sh", "utf8");
    const code = script.split("\n").filter((l: string) => !l.trim().startsWith("#")).join("\n");
    expect(code).toMatch(/if \[ "\$1" -eq 0 \]; then/);
    expect(code).toContain("rmdir /usr/share/licenses/amalgative-draft");
    // ⚠ Every path the .rpm installs under /usr/share/licenses is in that directory.
    const rpmFiles = Object.keys((rpm.files ?? {}) as Record<string, string>).filter((f) => f.startsWith("/usr/share/licenses/"));
    expect(rpmFiles.length).toBeGreaterThan(0);
    for (const f of rpmFiles) expect(f.startsWith("/usr/share/licenses/amalgative-draft/"), f).toBe(true);
  });
});

describe("✅ file associations — NATIVE ONLY, by ruling", () => {
  const fa = (conf.bundle?.fileAssociations ?? []) as { ext: string[]; role?: string }[];

  it("⚠ vacuity — associations exist at all", () => {
    expect(fa.length).toBeGreaterThan(0);
  });

  /**
   * ⚠ `.amsys` joined 2026-10-02 — Draft's OWN system definition (*System
   * Definition Spec* §2), the same container as `.amdr`, so claiming it takes
   * nothing from any other program. ⚠ The ruling below says adding one needs
   * the owner's sign-off: this one is put to the owner with the branch, not assumed.
   */
  it("⛔ claims Draft's OWN drawing, template and system definition", () => {
    expect(fa.flatMap((a) => a.ext).sort()).toEqual(["amdr", "amdt", "amsys"]);
  });

  /**
   * ⛔⛔ **AND NOTHING ELSE, which is the ruling rather than an oversight.**
   * Registering an extension TAKES it from whatever opens it today. `.dwg` and
   * `.3dm` belong to the reference application and the 3DM authoring application
   * on a professional's machine, and Draft can only READ them — claiming a format
   * it cannot write would be hostile. `.dwt` is the reference application's own
   * template extension; Draft reads it and does not claim it.
   * Ruled 2026-09-17. **Adding one here needs a new ruling, not a rebase.**
   */
  /**
   * ⛔⛔ **EVERY association needs `mimeType`, and this is measured.** A build with
   * `fileAssociations` and no `mimeType` emitted **no `MimeType=` line in the
   * `.desktop` at all** — the association silently did nothing. Adding it produced
   * the line. Read out of the built `.deb`, twice.
   */
  it("⛔⛔ every association carries a mimeType — without one Tauri emits nothing", () => {
    for (const a of fa as { ext: string[]; mimeType?: string }[]) {
      expect(a.mimeType, `${a.ext} has no mimeType, so its association is inert`).toBeTruthy();
    }
  });

  it("⛔⛔ claims NO interchange format — not dxf, dwg, 3dm, step or dwt", () => {
    const claimed = fa.flatMap((a) => a.ext);
    for (const foreign of ["dxf", "dwg", "3dm", "step", "stp", "svg", "dwt", "pdf"]) {
      expect(claimed, `${foreign} would be taken from whatever opens it today`).not.toContain(
        foreign,
      );
    }
  });
});
