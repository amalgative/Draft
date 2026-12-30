#!/usr/bin/env node
/**
 * Build FUSE-free Arch Linux (`.pkg.tar.zst`) and single-file Flatpak (`.flatpak`)
 * packages from a built, licence-packed Amalgative Draft AppImage.
 *
 * Usage:
 *   node tools/linux-extra-packages.mjs --arch <x86_64|aarch64>
 *                                       [--bundle-dir src-tauri/target/release/bundle]
 *                                       [--skip-flatpak]
 *
 * Because both packages unpack the finished AppImage (after `appimage-licences.mjs`
 * has added every bundled system library's licence files, INDEX.tsv, SOURCE-OFFER.txt,
 * and notices.json), both Arch and Flatpak packages carry the exact glibc <= 2.35
 * binary and full third-party licence attribution.
 */
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const APP_ID = "com.amalgative.draft";
export const PKG_NAME = "amalgative-draft";
export const PRODUCT_NAME = "Amalgative Draft";
export const GNOME_RUNTIME_VERSION = "48";

/** Output filenames matching `tools/releaseLayout.mjs` (`SAFE_ASSET_NAME`) and amalgative.com's downloader. */
export function archPackageFileName(version, arch) {
  return `${PKG_NAME}-${version}-1-${arch}.pkg.tar.zst`;
}

export function flatpakBundleFileName(version, arch) {
  return `Amalgative-Draft-${version}-${arch}.flatpak`;
}

export function desktopEntry({ execPath, iconName }) {
  return [
    "[Desktop Entry]",
    `Name=${PRODUCT_NAME}`,
    "Comment=2D drafting, 3D modeling, architectural BIM, rendering, and fabrication",
    `Exec=${execPath} %F`,
    `Icon=${iconName}`,
    "Terminal=false",
    "Type=Application",
    "Categories=Graphics;2DGraphics;3DGraphics;Engineering;",
    "MimeType=application/vnd.amalgative.draft;application/vnd.amalgative.draft.template;application/vnd.amalgative.draft.system;",
    "StartupWMClass=amalgative-draft",
    "",
  ].join("\n");
}

export function metainfoXml({ version, releasedOn, desktopId }) {
  const dateAttr = releasedOn ? ` date="${releasedOn}"` : "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<component type="desktop-application">',
    `  <id>${APP_ID}</id>`,
    `  <name>${PRODUCT_NAME}</name>`,
    "  <summary>2D drafting, 3D modeling, architectural BIM, rendering, and fabrication</summary>",
    "  <metadata_license>CC0-1.0</metadata_license>",
    "  <project_license>Apache-2.0</project_license>",
    '  <developer id="com.amalgative">',
    "    <name>Amalgative</name>",
    "  </developer>",
    "  <description>",
    "    <p>",
    "      Amalgative Draft is an open-source 2D drafting, 3D modeling, architectural BIM,",
    "      rendering, specification, and fabrication studio. It runs offline with no telemetry",
    "      and no subscriptions.",
    "    </p>",
    "  </description>",
    `  <launchable type="desktop-id">${desktopId}</launchable>`,
    "  <categories>",
    "    <category>Graphics</category>",
    "    <category>2DGraphics</category>",
    "    <category>3DGraphics</category>",
    "    <category>Engineering</category>",
    "  </categories>",
    "  <provides>",
    `    <binary>${PKG_NAME}</binary>`,
    "  </provides>",
    '  <content_rating type="oars-1.1" />',
    '  <url type="homepage">https://amalgative.com/software/draft/</url>',
    '  <url type="bugtracker">https://github.com/amalgative/Draft/issues</url>',
    "  <releases>",
    `    <release version="${version}"${dateAttr} />`,
    "  </releases>",
    "</component>",
    "",
  ].join("\n");
}

export function archPkgInfo({ version, arch, sizeBytes, buildDate }) {
  return [
    `pkgname = ${PKG_NAME}`,
    `pkgbase = ${PKG_NAME}`,
    `pkgver = ${version}-1`,
    "pkgdesc = Open-source 2D drafting, 3D modeling, architectural BIM, rendering, and fabrication studio",
    "url = https://github.com/amalgative/Draft",
    `builddate = ${buildDate}`,
    "packager = Amalgative <support@amalgative.com>",
    `size = ${sizeBytes}`,
    `arch = ${arch}`,
    "license = Apache-2.0",
    `provides = ${PKG_NAME}`,
    `conflicts = ${PKG_NAME}-appimage`,
    "depend = glibc",
    "depend = gtk3",
    "depend = webkit2gtk-4.1",
    "depend = dbus",
    "depend = zlib",
    "depend = hicolor-icon-theme",
    "",
  ].join("\n");
}

export function flatpakManifestYaml() {
  return [
    `app-id: ${APP_ID}`,
    "runtime: org.gnome.Platform",
    `runtime-version: '${GNOME_RUNTIME_VERSION}'`,
    "sdk: org.gnome.Sdk",
    `command: ${PKG_NAME}`,
    "appstream-compose: false",
    "build-options:",
    "  strip: false",
    "  no-debuginfo: true",
    "finish-args:",
    "  - --share=ipc",
    "  - --share=network",
    "  - --socket=wayland",
    "  - --socket=fallback-x11",
    "  - --device=dri",
    "  - --filesystem=home",
    "  - --talk-name=org.freedesktop.Notifications",
    "modules:",
    `  - name: ${PKG_NAME}`,
    "    buildsystem: simple",
    "    build-commands:",
    `      - mkdir -p /app/opt/${PKG_NAME} /app/bin`,
    `      - cp -a squashfs-root/. /app/opt/${PKG_NAME}/`,
    `      - chmod 755 /app/opt/${PKG_NAME}/AppRun /app/opt/${PKG_NAME}/usr/bin/${PKG_NAME}`,
    `      - ln -s /app/opt/${PKG_NAME}/AppRun /app/bin/${PKG_NAME}`,
    `      - install -Dm644 ${APP_ID}.metainfo.xml /app/share/metainfo/${APP_ID}.metainfo.xml`,
    `      - install -Dm644 ${APP_ID}.desktop /app/share/applications/${APP_ID}.desktop`,
    `      - install -Dm644 icon.png /app/share/icons/hicolor/256x256/apps/${APP_ID}.png`,
    "    sources:",
    "      - type: dir",
    "        path: squashfs-root",
    "        dest: squashfs-root",
    "      - type: file",
    `        path: ${APP_ID}.metainfo.xml`,
    "      - type: file",
    `        path: ${APP_ID}.desktop`,
    "      - type: file",
    "        path: icon.png",
    "",
  ].join("\n");
}

function dirSizeBytes(dir) {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) total += dirSizeBytes(p);
    else total += st.size;
  }
  return total;
}

/**
 * Build `amalgative-draft-<version>-1-<arch>.pkg.tar.zst` from an extracted AppImage `squashfs-root`.
 */
export function buildArchPackage({
  squashfsRoot,
  outPkg,
  version,
  arch,
  repoRoot = DEFAULT_REPO_ROOT,
  releasedOn = "",
  buildDate = Math.floor(Date.now() / 1000),
}) {
  const work = mkdtempSync(join(tmpdir(), "draft-arch-pkg-"));
  try {
    const stage = join(work, "pkg");
    const optDir = join(stage, "opt", PKG_NAME);
    mkdirSync(optDir, { recursive: true });
    mkdirSync(join(stage, "usr/bin"), { recursive: true });
    mkdirSync(join(stage, "usr/share/applications"), { recursive: true });
    mkdirSync(join(stage, "usr/share/icons/hicolor/256x256/apps"), { recursive: true });
    mkdirSync(join(stage, "usr/share/icons/hicolor/512x512/apps"), { recursive: true });
    mkdirSync(join(stage, "usr/share/metainfo"), { recursive: true });
    mkdirSync(join(stage, "usr/share/licenses", PKG_NAME), { recursive: true });

    cpSync(squashfsRoot, optDir, { recursive: true, verbatimSymlinks: true });
    const appRun = join(optDir, "AppRun");
    if (existsSync(appRun)) chmodSync(appRun, 0o755);
    const bin = join(optDir, "usr/bin", PKG_NAME);
    if (existsSync(bin)) chmodSync(bin, 0o755);
    symlinkSync(`/opt/${PKG_NAME}/AppRun`, join(stage, "usr/bin", PKG_NAME));

    writeFileSync(
      join(stage, "usr/share/applications", `${PKG_NAME}.desktop`),
      desktopEntry({ execPath: `/usr/bin/${PKG_NAME}`, iconName: PKG_NAME }),
    );
    writeFileSync(
      join(stage, "usr/share/metainfo", `${APP_ID}.metainfo.xml`),
      metainfoXml({ version, releasedOn, desktopId: `${PKG_NAME}.desktop` }),
    );

    const icon256 = join(repoRoot, "src-tauri/icons/256x256.png");
    const icon512 = join(repoRoot, "src-tauri/icons/512x512.png");
    if (existsSync(icon256)) {
      copyFileSync(icon256, join(stage, "usr/share/icons/hicolor/256x256/apps", `${PKG_NAME}.png`));
    }
    if (existsSync(icon512)) {
      copyFileSync(icon512, join(stage, "usr/share/icons/hicolor/512x512/apps", `${PKG_NAME}.png`));
    }
    for (const doc of ["LICENSE", "NOTICE"]) {
      const src = join(repoRoot, doc);
      if (existsSync(src)) copyFileSync(src, join(stage, "usr/share/licenses", PKG_NAME, doc));
    }

    const sizeBytes = dirSizeBytes(stage);
    writeFileSync(
      join(stage, ".PKGINFO"),
      archPkgInfo({ version, arch, sizeBytes, buildDate }),
    );

    mkdirSync(dirname(outPkg), { recursive: true });
    execFileSync(
      "tar",
      ["--numeric-owner", "--owner=0", "--group=0", "--zstd", "-cf", resolve(outPkg), ".PKGINFO", "opt", "usr"],
      { cwd: stage, stdio: "inherit" },
    );
    return resolve(outPkg);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Build single-file `Amalgative-Draft-<version>-<arch>.flatpak` from an extracted AppImage `squashfs-root`.
 */
export function buildFlatpakBundle({
  squashfsRoot,
  outFlatpak,
  version,
  arch,
  repoRoot = DEFAULT_REPO_ROOT,
  releasedOn = "",
}) {
  const work = mkdtempSync(join(tmpdir(), "draft-flatpak-"));
  try {
    cpSync(squashfsRoot, join(work, "squashfs-root"), { recursive: true, verbatimSymlinks: true });
    writeFileSync(join(work, `${APP_ID}.yml`), flatpakManifestYaml());
    writeFileSync(
      join(work, `${APP_ID}.metainfo.xml`),
      metainfoXml({ version, releasedOn, desktopId: `${APP_ID}.desktop` }),
    );
    writeFileSync(
      join(work, `${APP_ID}.desktop`),
      desktopEntry({ execPath: PKG_NAME, iconName: APP_ID }),
    );
    const icon256 = join(repoRoot, "src-tauri/icons/256x256.png");
    if (!existsSync(icon256)) {
      throw new Error(`missing icon: ${icon256}`);
    }
    copyFileSync(icon256, join(work, "icon.png"));

    const repoDir = join(work, "repo");
    const buildDir = join(work, "build");
    execFileSync(
      "flatpak-builder",
      [
        "--user",
        "--force-clean",
        "--disable-rofiles-fuse",
        `--arch=${arch}`,
        `--repo=${repoDir}`,
        buildDir,
        join(work, `${APP_ID}.yml`),
      ],
      { cwd: work, stdio: "inherit" },
    );
    mkdirSync(dirname(outFlatpak), { recursive: true });
    execFileSync(
      "flatpak",
      ["build-bundle", `--arch=${arch}`, repoDir, resolve(outFlatpak), APP_ID],
      { cwd: work, stdio: "inherit" },
    );
    return resolve(outFlatpak);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function findAppImageForArch(appimageDir, arch) {
  if (!existsSync(appimageDir)) return null;
  const suffix = arch === "aarch64" ? /_aarch64\.AppImage$/ : /_(amd64|x86_64)\.AppImage$/;
  const files = readdirSync(appimageDir)
    .filter((f) => suffix.test(f))
    .sort();
  return files.length ? join(appimageDir, files[0]) : null;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const args = process.argv.slice(2);
  const argOf = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const arch = argOf("--arch") ?? (process.arch === "arm64" ? "aarch64" : "x86_64");
  if (arch !== "x86_64" && arch !== "aarch64") {
    console.error(`linux-extra-packages: unsupported --arch "${arch}" (expected x86_64 or aarch64)`);
    process.exit(2);
  }
  const bundleDir = resolve(argOf("--bundle-dir") ?? join(DEFAULT_REPO_ROOT, "src-tauri/target/release/bundle"));
  const skipFlatpak = args.includes("--skip-flatpak");

  const versionJson = JSON.parse(readFileSync(join(DEFAULT_REPO_ROOT, "version.json"), "utf8"));
  const version = String(versionJson.version);
  const releasedOn = String(versionJson.releasedOn ?? "");

  const appImage = findAppImageForArch(join(bundleDir, "appimage"), arch);
  if (!appImage) {
    console.error(`linux-extra-packages: no ${arch} AppImage found under ${join(bundleDir, "appimage")}`);
    process.exit(1);
  }

  const extractWork = mkdtempSync(join(tmpdir(), "draft-appimage-extract-"));
  try {
    chmodSync(appImage, 0o755);
    execFileSync(appImage, ["--appimage-extract"], {
      cwd: extractWork,
      stdio: "inherit",
      env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1" },
    });
    const squashfsRoot = join(extractWork, "squashfs-root");
    if (!existsSync(squashfsRoot)) {
      console.error(`linux-extra-packages: --appimage-extract did not create ${squashfsRoot}`);
      process.exit(1);
    }

    const outArch = join(bundleDir, "arch", archPackageFileName(version, arch));
    buildArchPackage({ squashfsRoot, outPkg: outArch, version, arch, repoRoot: DEFAULT_REPO_ROOT, releasedOn });
    console.log(`linux-extra-packages: built ${outArch}`);

    if (!skipFlatpak) {
      const outFlatpak = join(bundleDir, "flatpak", flatpakBundleFileName(version, arch));
      buildFlatpakBundle({ squashfsRoot, outFlatpak, version, arch, repoRoot: DEFAULT_REPO_ROOT, releasedOn });
      console.log(`linux-extra-packages: built ${outFlatpak}`);
    }
  } finally {
    rmSync(extractWork, { recursive: true, force: true });
  }
}
