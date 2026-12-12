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
  them; that is expected (see "Tests" in `README.md`). Nothing should fail.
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
