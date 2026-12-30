import { describe, expect, it } from "vitest";
import { runUnless } from "../src/testing/privateFixtures";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  APP_ID,
  archPackageFileName,
  archPkgInfo,
  buildArchPackage,
  desktopEntry,
  flatpakBundleFileName,
  flatpakManifestYaml,
  metainfoXml,
} from "./linux-extra-packages.mjs";
import { SAFE_ASSET_NAME } from "./releaseLayout.mjs";

const hasZstd = spawnSync("zstd", ["--version"], { stdio: "ignore" }).status === 0;

describe("linux-extra-packages (Arch .pkg.tar.zst and Flatpak .flatpak)", () => {
  it("produces asset filenames matching SAFE_ASSET_NAME and amalgative.com downloader patterns", () => {
    for (const arch of ["x86_64", "aarch64"] as const) {
      const archPkg = archPackageFileName("0.9.42", arch);
      const fpPkg = flatpakBundleFileName("0.9.42", arch);
      expect(archPkg).toMatch(SAFE_ASSET_NAME);
      expect(fpPkg).toMatch(SAFE_ASSET_NAME);
      expect(archPkg).toMatch(/\.pkg\.tar\.zst$/);
      expect(fpPkg).toMatch(/\.flatpak$/);
      expect(archPkg).toContain(arch);
      expect(fpPkg).toContain(arch);
    }
  });

  it("renders valid .PKGINFO, Flatpak YAML, desktop entry, and AppStream metainfo", () => {
    const info = archPkgInfo({ version: "0.9.42", arch: "aarch64", sizeBytes: 123456, buildDate: 1735560000 });
    expect(info).toContain("pkgname = amalgative-draft");
    expect(info).toContain("pkgver = 0.9.42-1");
    expect(info).toContain("arch = aarch64");
    expect(info).toContain("license = Apache-2.0");
    expect(info).toContain("packager = Amalgative <support@amalgative.com>");

    const yaml = flatpakManifestYaml();
    expect(yaml).toContain(`app-id: ${APP_ID}`);
    expect(yaml).toContain("runtime: org.gnome.Platform");
    expect(yaml).toContain("command: amalgative-draft");
    expect(yaml).toContain("appstream-compose: false");
    expect(yaml).toContain("--device=dri");

    const desktop = desktopEntry({ execPath: "/usr/bin/amalgative-draft", iconName: "amalgative-draft" });
    expect(desktop).toContain("Exec=/usr/bin/amalgative-draft %F");
    expect(desktop).toContain("MimeType=application/vnd.amalgative.draft;");

    const xml = metainfoXml({ version: "0.9.42", releasedOn: "2026-12-30", desktopId: `${APP_ID}.desktop` });
    expect(xml).toContain(`<id>${APP_ID}</id>`);
    expect(xml).toContain('<project_license>Apache-2.0</project_license>');
    expect(xml).toContain('<release version="0.9.42" date="2026-12-30" />');
  });

  runUnless(!hasZstd && "zstd is not installed on this machine").it("packs a real FUSE-free Arch .pkg.tar.zst archive with .PKGINFO and launcher symlink", () => {
    const work = mkdtempSync(join(tmpdir(), "draft-arch-test-"));
    try {
      const squashfs = join(work, "squashfs-root");
      mkdirSync(join(squashfs, "usr/bin"), { recursive: true });
      writeFileSync(join(squashfs, "AppRun"), "#!/bin/sh\nexec \"$@\"\n");
      writeFileSync(join(squashfs, "usr/bin/amalgative-draft"), "binary");
      const outPkg = join(work, "out", archPackageFileName("0.9.42", "x86_64"));
      buildArchPackage({
        squashfsRoot: squashfs,
        outPkg,
        version: "0.9.42",
        arch: "x86_64",
        releasedOn: "2026-12-30",
        buildDate: 1735560000,
      });
      const entries = execFileSync("tar", ["--zstd", "-tf", outPkg], { encoding: "utf8" })
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      expect(entries).toContain(".PKGINFO");
      expect(entries).toContain("usr/bin/amalgative-draft");
      expect(entries).toContain("opt/amalgative-draft/AppRun");
      expect(entries).toContain("usr/share/applications/amalgative-draft.desktop");
      expect(entries).toContain("usr/share/metainfo/com.amalgative.draft.metainfo.xml");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
