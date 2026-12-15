# Amalgative Draft

Amalgative Draft is a cross-platform desktop application for 2D and 3D
drafting: drawing, editing, layers, annotation, sheets and plotting, with DXF
and DWG import and export. It is built for experienced drafters, who should be
productive within minutes without being taught: a command line with aliases
and keyword prompts, object snaps, ortho and polar tracking, grips, and window
and crossing selection. It is a Tauri 2 application with a React
and TypeScript interface; 2D drawing renders on Canvas 2D and 3D on three.js.
`docs/keymap.md` is the keymap,
`docs/AMDR_FORMAT.md` the native file format, and `docs/formats/` holds a
document for each foreign format Draft reads or writes, starting with
`docs/formats/FORMATS.md`.

## Building

You need Node.js 22, a Rust toolchain, and the system packages Tauri 2 needs on
your platform. On a Linux distribution that uses `apt`, those are
`libwebkit2gtk-4.1-dev`, `libjavascriptcoregtk-4.1-dev`, `libgtk-3-dev`,
`libayatana-appindicator3-dev` and `librsvg2-dev`, plus `patchelf`, `file`,
`desktop-file-utils` and `rpm` for the bundles. `.github/workflows/linux.yml`
installs the same list on the build that is released.

```sh
npm ci
npm run tauri:build
```

`npm ci` also installs the geometry kernel, `@amalgative/geometry-kernel`, from
the git repository and commit that `package.json` names, so it needs network
access to that repository.

The bundles are written under `src-tauri/target/release/bundle/`.
`npm run dev` serves the interface alone in a browser for development.

On Linux the AppImage carries about 165 shared libraries that the packaging
step copies from the build machine (GTK, WebKitGTK and their dependencies).
After bundling, `npm run tauri:build` runs `tools/appimage-licences.mjs`, which
asks the build machine's package manager (rpm or dpkg) which package each one
came from, copies that package's licence files into the AppImage, and writes an
index and a statement of where their source code is published. It fails the
build if any library's package or licence cannot be found. Run the build on the
distribution whose libraries you mean to ship; a bare `npx tauri build` skips
this step.

On Linux, `npm run tauri:build` builds the program first, reads the newest
glibc symbol version it needs (`tools/glibcFloor.mjs`), and only then makes the
packages, so the `.deb` depends on `libc6 (>= that version)` and the `.rpm`
requires that glibc symbol version. A build on a newer distribution therefore
makes packages that need that distribution's glibc, and they refuse to install
on an older one instead of failing to start. Released packages need glibc 2.35
at most; a build that needs more says it is not a release, and fails on CI.

The build also signs update packages, which needs the release signing key in
`TAURI_SIGNING_PRIVATE_KEY`. Without it the bundles are still written, but the
command ends with an error at the signing step. To build without update
packages, pass:

```sh
npm run tauri:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

## Installing on Linux

The released Linux packages need glibc 2.35 or later and WebKitGTK 4.1:

- the `.deb`: Debian 12 or later, Ubuntu 22.04 or later;
- the `.rpm`: a distribution with glibc 2.35 or later and the `webkit2gtk4.1`
  package, such as Fedora (tested on Fedora 44);
- the AppImage carries its own GTK and WebKitGTK, and needs the same glibc, so
  it runs on the same distributions.

The packages recommend `xdg-utils`, which Show in Folder uses, and
`cups-client`, which printing uses; Draft says so in a sentence when either
is missing. A package built from source on a newer distribution needs that
distribution's glibc (see Building), and on an older one the package manager
refuses it.

Opening a file from the file manager, or running `amalgative-draft` with file
names, opens each one: a `.amdr` drawing or `.amsys` system definition opens in
its own tab, a `.amdt` template starts a new drawing from it, and a DWG, DXF or
any other format Draft reads is imported into a new tab, as IMPORT does. A file
of a kind Draft does not read is refused with a sentence. When Draft is already
running, the files open in that window rather than a second one.

## Installing on macOS

GitHub Releases provides unsigned macOS disk images for both Apple Silicon
(`_aarch64.dmg`) and Intel (`_x64.dmg`), built on every release tag by
`.github/workflows/macos.yml` with updater-key signatures for in-app updates.
Signed macOS builds are distributed separately through the Mac App Store. Because
the GitHub Releases `.app` bundle is not Apple-notarized, macOS Gatekeeper may
warn on first launch: right-click the app in Applications and choose **Open**
(or allow it in **System Settings → Privacy & Security → Open Anyway**).

## Tests

```sh
npx vitest run
npx tsc --noEmit -p .
```

Run both: vitest does not type-check, so a file with a type error can pass the
tests and still break the build. `npm test` runs both, after checking that the
version files agree.

**Tests that need private drawings skip.** Many of Draft's tests were written
against real drawings from real jobs. Those drawings, and the extracts cut from
them, carry other people's names, addresses and contact details, so they are
not in this repository. They live in a separate private folder, the *private
fixtures root*: `$AMDR_PRIVATE_FIXTURES`, or `~/Dev/Test files` when that
variable is unset (`src/testing/privateRoot.ts`). Without it, each suite that
needs a missing file reports one skipped test whose name gives the reason and
the variable to set, and nothing fails. To see exactly what a clone without the
folder sees on a machine that has it, point the variable at an empty directory:

```sh
AMDR_PRIVATE_FIXTURES=$(mktemp -d) npx vitest run
```

What still runs without the folder, and what could not be given a public
substitute, is listed in `src/io/realDrawingsOutCoverage.test.ts` and in
`fixtures/dwg/PROVENANCE.md`. The known gaps in a public clone:

- **No 2007-format (AC1021) DWG.** The only one moved to the private folder on
  2026-10-18, so the 2007 reader is checked only on hand-built data: there is
  no real 2007 file to read its container, its object format or its solids
  from (`docs/formats/DWG_R2007.md`).
- **Real drawings.** Imports of whole real drawings, the comparisons of DWG
  and DXF readings of the same drawing, and the full-size saves of the library
  model run only where the folder is. The public substitutes are chiefly the
  DWG files committed under `fixtures/dwg/` and the drawings in `samples/`.

**Tests that compare shared code with sibling repositories skip too.** A few
tests check that code Draft shares with Amalgative's other applications has not
drifted from their copies. They read each sibling at its `origin/main` when it
is checked out beside this repository, and skip when it is not; the list is
`READERS` in `tools/siblingFetch.mjs`.

`npm run gate` is the whole check that a release requires, with one verdict in
`gate-verdict.json`. Before the tests it fetches every sibling repository that
is checked out beside this one, and refuses to continue when one of them
cannot be fetched (a sibling that is not there is skipped, not refused). It
then runs the build, the tests, the bundle audit, the test census, the
WebKitGTK checks, the DXF and PDF oracles, the Rust tests and the notices
check. It needs `cargo`, `python3` with WebKit2 4.1 and `xvfb-run`, ezdxf and
poppler, and it exits with 2, which is not a pass, when any step could not run.
Run it on the host rather than in a container: the WebKitGTK checks and the
sibling fetch both need the host.

The same gate runs on GitHub Actions for every push to `main` and every pull
request (`.github/workflows/gate.yml`), with each of those installed, and its
verdict is kept as the run's `gate-verdict` artifact. It reads no secrets, so a
pull request from a fork is checked the same way.

## Releases and updates

Installers are published on this repository's
[Releases](https://github.com/amalgative/Draft/releases) page, one release per
version, tagged `v<version>` (betas are marked as pre-releases). Pushing such a
tag builds the Linux, macOS (`aarch64` and `x64`), and Windows packages
(`.github/workflows/linux.yml`, `macos.yml`, and `windows.yml`; Linux and
Windows installers are signed, while GitHub Releases macOS builds are unsigned
with updater signatures and signed macOS builds go to the Mac App Store) and,
once the gate has passed on the tagged commit, uploads them with
`tools/publish.mjs`. An installed copy checks for updates at the update feed of
its channel: a standing pre-release named `updates-beta` (or `updates-rc`,
`updates-release`) whose files `tools/publish.mjs` replaces at each release;
`tools/releaseLayout.mjs` has the addresses. The web version is deployed to
GitHub Pages at https://draft.amalgative.com after the gate passes on `main`
(`.github/workflows/web-deploy.yml`).

## Licences of the components Draft ships

`npm run notices` writes `src/generated/notices.ts`, the list Help ▸
Acknowledgements shows, from the npm and Cargo dependency trees. It fails if a
component's licence cannot be determined, if a component is under a copyleft
licence, or if a component has no licence text. Where a package does not
include its licence file, the text is supplied from `tools/notices-texts/`
with a note of where it was read (`tools/noticesSupply.mjs`). A component's
`NOTICE` file is shown after its licence.

## About this repository

This repository is a snapshot of the source Draft is developed in, published
without its history. `tools/publicSnapshot.mjs` builds it from a commit that has
passed `npm run gate`, and `tools/publicSnapshot.json` lists what it publishes
and what it leaves out, with a reason for each. The code, the tests and the
documents a user or contributor needs are published; the internal working
documents (release runbooks, session notes, review lists, scoping notes) are
not. Some published documents still cite those by name, as the history of a
decision; a citation of a file that is not here is one of them.

`tools/kernelSwitch.mjs` is a one-time step of the 0.6.6 release: it moves the
geometry kernel's pin in `package.json` to the kernel's public repository.

## Licence

Amalgative Draft is licensed under the Apache License, Version 2.0; see
[`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Third-party components keep their
own licences, which are listed in the application under Help ▸ Acknowledgements
and in `src/generated/notices.ts`. The system libraries bundled in the Linux
AppImage are listed under Help ▸ Acknowledgements when it runs from that
AppImage, and inside it under `usr/share/licenses/amalgative-draft-bundled/`
(`INDEX.tsv`, each package's licence files, and `SOURCE-OFFER.txt`), together
with the AppImage runtime and AppRun that the packaging tools add.

Amalgative and Amalgative Draft are trademarks of Amalgative LLC and are not
licensed under the Apache License; see section 6.
