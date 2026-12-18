# Contributing to Amalgative Draft

Pull requests are welcome from anyone.

## Licence of contributions

Amalgative Draft is released under the Apache License 2.0 (see `LICENSE` and
`NOTICE`). By submitting a contribution you agree that it is licensed under the
same terms, as section 5 of the licence describes. No separate contributor
licence agreement is needed.

The names and logos "Amalgative" and "Amalgative Draft" are trademarks of
Amalgative LLC and are not licensed by the Apache License (section 6).

## Before you open a pull request

- **Discuss larger changes first.** Open an issue describing what you want to
  change and why, so the design can be agreed before you spend time on it. Small
  fixes can go straight to a pull request.
- **Run the checks yourself.** Every pull request runs the gate
  (`.github/workflows/gate.yml`: `npm run gate`, which builds, typechecks, runs
  the test suite, the Rust tests and the file-format checks), but it takes a
  while, so run the quick part before submitting:

      npm ci
      npx tsc --noEmit -p .
      npx vitest run

  Some test suites need private test drawings and skip, with a reason, without
  them; that is expected (see "Tests, private fixtures and the release gate"
  below). Nothing should fail.
  The gate needs no secrets, so it runs the same on a pull request from a fork.
- **Add a test for what you change.** A fix comes with a test that fails without
  it. A new behaviour comes with tests that pin it.
- **Keep the existing style.** Files are formatted by hand; please do not run a
  code formatter over files you did not otherwise change.
- **Write for the person using Draft.** Messages a drafter reads go through the
  translation catalogue (`src/i18n/`), never as literal English in code.

## Reporting a problem

Use Help ▸ Open an Issue on GitHub… in the app, or open an issue here. GitHub
issues are public: please do not include project names, drawings or anything
private. For anything private, use Help ▸ Report an Issue…, which sends an email.

## Building desktop bundles

You need Node.js 22, a Rust toolchain, and the system packages Tauri 2 needs on
your platform. On a Linux distribution that uses `apt`, those are
`libwebkit2gtk-4.1-dev`, `libjavascriptcoregtk-4.1-dev`, `libgtk-3-dev`,
`libayatana-appindicator3-dev` and `librsvg2-dev`, plus `patchelf`, `file`,
`desktop-file-utils` and `rpm` for the bundles (`.github/workflows/linux.yml`
installs the same list on release builds).

```sh
npm ci
npm run tauri:build
```

`npm ci` also installs `@amalgative/geometry-kernel` from the git repository
and commit named in `package.json`. Bundles are written under
`src-tauri/target/release/bundle/`.

- **Linux AppImage notices:** `npm run tauri:build` runs
  `tools/appimage-licences.mjs` to collect licence files and source offers for
  the ~165 bundled shared libraries into
  `usr/share/licenses/amalgative-draft-bundled/` (`INDEX.tsv`, per-package
  licence files, and `SOURCE-OFFER.txt`), and fails if any package licence cannot
  be resolved. Run on the target distribution; a bare `npx tauri build` skips
  this step.
- **glibc floor:** `npm run tauri:build` checks `tools/glibcFloor.mjs` against
  the compiled binary so `.deb`/`.rpm` dependencies match. Released packages
  require glibc 2.35 at most.
- **Updater signing:** signing update packages requires
  `TAURI_SIGNING_PRIVATE_KEY`. To build unsigned local bundles without updater
  artifacts, pass:

```sh
npm run tauri:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

## Installing on Linux and macOS

The released Linux packages need glibc 2.35 or later and WebKitGTK 4.1 (Debian
12+, Ubuntu 22.04+, or Fedora with `webkit2gtk4.1`), and recommend `xdg-utils`
and `cups-client` for Show in Folder and printing. Opening `.amdr`, `.ambd`,
`.amsys`, `.amdt`, DWG, DXF, or other supported files from a file manager or the
CLI opens them directly in the running window.

GitHub Releases provides unsigned macOS disk images (`_aarch64.dmg` and
`_x64.dmg`) with updater-key signatures for in-app updates (`.github/workflows/macos.yml`);
signed macOS builds are distributed through the Mac App Store. On first launch
of an unsigned `.app` bundle, right-click the app in Applications and choose
**Open** (or allow it in **System Settings → Privacy & Security → Open Anyway**).

## Tests, private fixtures and the release gate

**Tests that need private drawings skip.** Drawings from real jobs live in a
separate private directory (`$AMDR_PRIVATE_FIXTURES`, or `~/Dev/Test files`
when unset — see `src/testing/privateRoot.ts`). Without it, dependent suites
skip with an explicit reason and nothing fails. Public substitutes live under
`fixtures/dwg/` and `samples/` (documented in
`src/io/realDrawingsOutCoverage.test.ts` and `fixtures/dwg/PROVENANCE.md`).

**Sibling repository checks skip when absent.** Tests comparing shared modules
with sibling Amalgative repos (`READERS` in `tools/siblingFetch.mjs`) read each
checked-out sibling's `origin/main` when present and skip otherwise.

**Release gate (`npm run gate`):** fetches checked-out siblings, runs the full
build, Vitest suite, bundle audit, test census, WebKitGTK checks, DXF/PDF
oracles, Rust tests, and `npm run notices` (`src/generated/notices.ts`),
writing `gate-verdict.json`. Run it on a host with `cargo`, `python3` (WebKit2
4.1 + `xvfb-run`), `ezdxf`, and `poppler`. The same gate runs on GitHub Actions
(`.github/workflows/gate.yml`), and web builds deploy to
<https://draft.amalgative.com> on `main` (`.github/workflows/web-deploy.yml`).

**Public snapshot:** `tools/publicSnapshot.mjs` + `tools/publicSnapshot.json`
publish the code, tests, and user-facing documentation from gate-passing commits
without internal session or runbook notes.
