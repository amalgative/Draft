import { describe, expect, it } from "vitest";
// @ts-expect-error a plain .mjs tool module with no types; see commandRegister.test.ts
import { applyFirstParty } from "./noticesFirstParty.mjs";

/**
 * ⚠⚠ **THIS MECHANISM DELETES AN ENTRY BEFORE THE LICENCE AUDIT, so it silences
 * the COPYLEFT verdict as well as the missing-licence one.** A list of names
 * anybody may append to would be a one-line route to shipping a GPL dependency
 * with no notice. Every refusal below is therefore driven, both ways: **a gate
 * that only ever passes is indistinguishable from a gate that is permanently
 * open**, so each test that proves a refusal has a sibling proving the same
 * shape is ACCEPTED when it is genuinely first-party.
 *
 * ⚠ The load-bearing guard is the LicenseRef one, and it is worth saying why it
 * is stronger than the shape first proposed. *"Refuse an entry whose package
 * declares a licence at all"* would exempt a package precisely when we know
 * least about it — and it would have applied to the geometry kernel on the day
 * it declared nothing. **Requiring a `LicenseRef-` string makes copyleft
 * unreachable through this list by construction**, because `GPL-3.0-or-later`
 * is not a `LicenseRef-` string and no config edit can make it one. That is a
 * proof rather than a policy, which is the only kind of guard worth having
 * where the failure ships silently.
 */

/**
 * ⚠ A FIXTURE owner, not the real one (2026-10-18). These tests prove the RULES, and
 * the rules do not care whose name is on the repository; the shipped config is
 * checked against the shipped pin at the end of this file, by reading both. The real
 * owner used to be written here as a literal, which made this file one of five that
 * named the private repository's address, and would have kept it naming that address
 * after the kernel went public — see tools/kernelSwitch.mjs.
 */
const OWNERS = ["github.com/example-owner"];
const REPO = "github.com/example-owner/geometry-kernel";

/** The kernel exactly as `notices.mjs` builds it from `npm ls --long`. */
const KERNEL = {
  name: "@amalgative/geometry-kernel",
  version: "0.0.2",
  license: "LicenseRef-Amalgative-Proprietary",
  text: null,
  source: "npm",
  path: "/repo/node_modules/@amalgative/geometry-kernel",
  resolved: "git+ssh://git@github.com/example-owner/geometry-kernel.git#01e45bb2",
};

const ROW = { reason: "first-party, built for Draft", repository: REPO, read: "2026-09-08" };
/**
 * ⚠ KEY is the FIXTURE's key, derived from it. It used to be written out and to name
 * the real shipped entry as well, so a kernel version bump had to move three things
 * together (measured 2026-09-23 on the 0.0.1 → 0.0.2 move). Since 2026-10-18 the
 * real-config tests at the end of this file read the shipped pin, lock and config
 * instead, and nothing here has to agree with them by hand.
 */
const KEY = `${KERNEL.name}@${KERNEL.version}`;

const tree = (list: Record<string, unknown>[]) =>
  new Map(list.map((e) => [`${e.name}@${e.version}`, e]));

const cfg = (over: Record<string, unknown> = {}) => ({
  firstPartyOwners: OWNERS,
  firstParty: { [KEY]: ROW },
  ...over,
});

/** `private: true`, which is what npm refuses to publish. */
const privatePkg = () => ({ private: true });

describe("⚠ the accepting case — a genuinely first-party package", () => {
  it("exempts it, removes it from the notices, and names what it did", () => {
    const entries = tree([KERNEL]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.problems).toEqual([]);
    expect(out.exempt).toEqual([KEY]);
    // ⚠ DELETED, not annotated. The document is headed "Third-party notices",
    // and the cargo walk has always omitted our own crate rather than listing it.
    expect(entries.has(KEY)).toBe(false);
  });

  /**
   * ⛔⛔ **THE CASE THE FIXTURE ABOVE CANNOT SEE.** `KERNEL.text` is `null`, so
   * "removed from the notices" is asserted against an entry carrying nothing to
   * leak. That assertion passes whether the text is dropped or copied, because
   * there is no text — **a fixture that cannot distinguish the failure it is
   * named for.**
   *
   * ⚠⚠ **This became load-bearing on 2026-09-22.** The kernel's `01e45bb`
   * recorded a deliberate decision NOT to ship a `LICENSE` file, reasoning that
   * `licenseText()` would copy it into the document Draft ships. **That reason
   * expired eleven minutes later** — `c71c160c` at 09:11:19 added the deletion
   * this file tests, against `01e45bb` at 09:00:58 — and both a peer session and
   * I quoted it as current for two weeks afterwards.
   *
   * ▶ So when a `LICENSE` file does land in the kernel, **this deletion becomes
   * the only thing keeping proprietary first-party terms out of a page headed
   * "Third-party notices".** The kernel's side of that contract is a comment in
   * a commit message that is already wrong; the peer session asked for the
   * mechanism to be a test instead, *because a commit message cannot go red.*
   */
  it("⛔⛔ takes its LICENCE TEXT with it — the document must gain no trace", () => {
    const withText = {
      ...KERNEL,
      text: "Copyright (c) 2026 Amalgative LLC. All rights reserved.\n\nThis software is proprietary and is not offered under any public licence.",
    };
    const entries = tree([withText]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.problems).toEqual([]);
    expect(entries.has(KEY)).toBe(false);
    // ⚠ Asserted over what SURVIVES, not over the deleted key. Checking the key
    // is gone says nothing about a copy having been made somewhere else first.
    const survives = JSON.stringify([...entries.values()]);
    expect(survives).not.toContain("proprietary");
    expect(survives).not.toContain("All rights reserved");
    expect(survives).not.toContain("LicenseRef");
  });

  it("⚠ and the text is genuinely present before the call, or the check above is vacuous", () => {
    const withText = { ...KERNEL, text: "proprietary — All rights reserved" };
    const entries = tree([withText]);
    // ⛔ The guard on the guard. If the fixture ever stopped carrying text, the
    // assertions above would pass for the same reason the ORIGINAL fixture did.
    expect(JSON.stringify([...entries.values()])).toContain("All rights reserved");
    applyFirstParty(entries, cfg(), privatePkg);
    expect([...entries.values()]).toEqual([]);
  });

  it("⚠ is inert with no config — the control for every refusal below", () => {
    // Without this, a permanently-refusing implementation would pass every
    // test above and below, and the suite would be measuring nothing.
    const entries = tree([KERNEL]);
    const out = applyFirstParty(entries, {}, privatePkg);
    expect(out).toEqual({ problems: [], exempt: [] });
    expect(entries.get(KEY)).toEqual(KERNEL);
  });
});

describe("⛔ the licence guard — copyleft must be unreachable through this list", () => {
  it("⛔⛔ REFUSES a copyleft package even when everything else is first-party", () => {
    // The attack this mechanism has to survive: a GPL dependency added to the
    // list by someone who wanted a green run. Same owner, same repo, private —
    // and still refused, because GPL is not a LicenseRef- string.
    const entries = tree([{ ...KERNEL, license: "GPL-3.0-or-later" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.exempt).toEqual([]);
    expect(entries.has(KEY)).toBe(true);
    expect(out.problems.join("\n")).toContain("not a LicenseRef- licence");
  });

  it("⛔ REFUSES a permissive package too — that one goes through the normal audit", () => {
    const entries = tree([{ ...KERNEL, license: "MIT" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.exempt).toEqual([]);
    expect(out.problems.join("\n")).toContain("not a LicenseRef- licence");
  });

  it("⛔⛔ REFUSES a package that declares NOTHING — the weaker rule this replaced", () => {
    // ⚠ This is the case the first design would have ACCEPTED. It is the state
    // the kernel was in before release/1.0 declared its terms, and exempting it
    // then would have granted the exemption on no evidence at all.
    const entries = tree([{ ...KERNEL, license: null }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.exempt).toEqual([]);
    expect(out.problems.join("\n")).toContain("declares NO licence");
  });
});

describe("⛔ the provenance guards — a claim config cannot forge", () => {
  it("⛔⛔ REFUSES a package resolved from the npm registry", () => {
    // The strongest single property: a registry package can never be ours, and
    // `resolved` is not config-controlled — faking it means changing where the
    // dependency is FETCHED from, which lands in a package-lock.json diff.
    const entries = tree([{ ...KERNEL, resolved: "https://registry.npmjs.org/x/-/x-1.0.0.tgz" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.exempt).toEqual([]);
    expect(out.problems.join("\n")).toMatch(/no resolvable repository URL|not in `firstPartyOwners`/);
  });

  it("⛔ REFUSES an owner we have not claimed", () => {
    const entries = tree([{ ...KERNEL, resolved: "git+ssh://git@github.com/someone-else/x.git#a" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.problems.join("\n")).toContain("not in `firstPartyOwners`");
  });

  it("⛔ REFUSES when the entry claims one repository and resolves to another", () => {
    const entries = tree([{ ...KERNEL, resolved: "git+ssh://git@github.com/example-owner/some-other-repo.git#a" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.problems.join("\n")).toContain("claims");
  });

  it("⛔ REFUSES a publishable package — npm will not publish `private: true`", () => {
    const entries = tree([KERNEL]);
    const out = applyFirstParty(entries, cfg(), () => ({ private: false }));
    expect(out.exempt).toEqual([]);
    expect(out.problems.join("\n")).toContain('not `"private": true`');
  });

  it("⛔ REFUSES when the installed package.json cannot be read at all", () => {
    // ⚠ Unreadable must not mean waved through. An absent file is the state a
    // half-finished install leaves behind, and it is exactly when a stale
    // node_modules would otherwise answer for the pin.
    const entries = tree([KERNEL]);
    const out = applyFirstParty(entries, cfg(), () => null);
    expect(out.problems.join("\n")).toContain("could not read");
  });

  it("⚠ ACCEPTS the git+https spelling as well as git+ssh", () => {
    // package.json declares git+https; package-lock resolves to git+ssh. A
    // guard that refused one of them would refuse a correct entry, which is how
    // guards get loosened until they stop working.
    const entries = tree([
      { ...KERNEL, resolved: "git+https://github.com/example-owner/geometry-kernel.git#01e45bb2" },
    ]);
    expect(applyFirstParty(entries, cfg(), privatePkg).exempt).toEqual([KEY]);
  });
});

describe("⛔ the bookkeeping guards", () => {
  it("⛔ REFUSES an entry for a package that is not in the tree", () => {
    // An exemption for something absent is a claim about nothing, and it is the
    // kind that survives longest because it offends nobody.
    const out = applyFirstParty(tree([]), cfg(), privatePkg);
    expect(out.problems.join("\n")).toContain("not in the dependency tree");
  });

  it("⛔ REFUSES a cargo package — that walk already skips our own crate", () => {
    const entries = tree([{ ...KERNEL, source: "cargo" }]);
    const out = applyFirstParty(entries, cfg(), privatePkg);
    expect(out.problems.join("\n")).toContain("npm tree only");
  });

  it("⛔ REFUSES a package claimed by two mechanisms at once", () => {
    // Two answers for one dependency is how they come to disagree, and the
    // disagreement is invisible until it matters.
    const entries = tree([KERNEL]);
    const out = applyFirstParty(entries, cfg({ supply: { [KEY]: {} } }), privatePkg);
    expect(out.problems.join("\n")).toContain("must be in exactly one");
  });

  it("⛔ REFUSES an exclude entry for the same package — first-party code IS in the bundle", () => {
    const entries = tree([KERNEL]);
    const out = applyFirstParty(
      entries,
      cfg({ exclude: { "@amalgative/geometry-kernel": "why" } }),
      privatePkg,
    );
    expect(out.problems.join("\n")).toContain("DOES reach the bundle");
  });

  it.each(["reason", "repository", "read"])("⛔ REFUSES an entry with no `%s`", (field) => {
    const row: Record<string, unknown> = { ...ROW };
    delete row[field];
    const out = applyFirstParty(tree([KERNEL]), cfg({ firstParty: { [KEY]: row } }), privatePkg);
    expect(out.problems.join("\n")).toContain(`needs \`${field}\``);
  });
});

/**
 * ⚠⚠ **The config that SHIPS, against the kernel that is pinned — read, not restated.**
 *
 * Until 2026-10-18 this was one test asserting that the real config held exactly the
 * kernel, under a literal owner and repository. That literal named the private
 * repository, and the test would have gone red for the wrong reason on the day the
 * kernel goes public: the switch (`tools/kernelSwitch.mjs`) REMOVES the exemption,
 * because an Apache-2.0 kernel at a public address fails guards 1 and 2 and is
 * audited like any other package. So these read the shipped `package-lock.json`, the
 * installed package and the config, and hold on BOTH sides of the switch:
 *
 *   before  the kernel declares a LicenseRef- licence, resolves to a claimed owner,
 *           and the config exempts it — once
 *   after   it declares Apache-2.0, and the config exempts nothing and claims no owner
 *
 * ⚠ The teeth: a lingering exemption for an Apache-2.0 kernel fails HERE, in the
 * suite, and not only in `notices --check`, which needs the build container. So does
 * an exemption whose owner or repository no longer matches where the lock fetches
 * the kernel from, and an owner left behind with no entry using it.
 */
describe("⚠⚠ the config that actually ships agrees with the kernel that is pinned", () => {
  type LockRow = { version: string; resolved?: string; license?: string };
  const NAME = "@amalgative/geometry-kernel";
  const read = async (p: string) => (await import("node:fs")).readFileSync(p, "utf8") as string;
  const shipped = async () => JSON.parse(await read("tools/notices.config.json"));
  const lockRow = async () =>
    (JSON.parse(await read("package-lock.json")) as { packages: Record<string, LockRow> }).packages[
      `node_modules/${NAME}`
    ];
  const installed = async () => JSON.parse(await read(`node_modules/${NAME}/package.json`));

  it("the exemptions the config declares are exactly the ones the rules grant the pinned kernel", async () => {
    const cfg = await shipped();
    const row = await lockRow();
    expect(row, "package-lock.json has no kernel entry").toBeDefined();
    const pkg = await installed();
    // ⚠ The kernel as notices.mjs builds it: from what is RESOLVED and INSTALLED.
    const entry = {
      name: NAME,
      version: row.version,
      license: pkg.license ?? null,
      text: null,
      source: "npm",
      path: `node_modules/${NAME}`,
      resolved: row.resolved ?? null,
    };
    const out = applyFirstParty(tree([entry]), cfg, () => pkg);
    expect(out.problems).toEqual([]);
    expect(out.exempt).toEqual(Object.keys(cfg.firstParty ?? {}));
  });

  it("⛔ names at most the kernel, none once it is under public terms, and no unused owner", async () => {
    const cfg = await shipped();
    const pkg = await installed();
    const keys = Object.keys(cfg.firstParty ?? {});
    // A second entry appearing here should make somebody read this file.
    expect(keys.filter((k) => !k.startsWith(`${NAME}@`))).toEqual([]);
    expect(keys.length).toBeLessThanOrEqual(1);
    if (!/^LicenseRef-/.test(String(pkg.license))) {
      expect(keys, `the kernel declares ${pkg.license}; its exemption must go (tools/kernelSwitch.mjs)`).toEqual([]);
    }
    // ⚠ The switch empties both lists together; an owner left behind would keep
    // naming a repository nothing is fetched from.
    const repos = Object.values(cfg.firstParty ?? {}).map((r) => String((r as { repository?: unknown }).repository));
    for (const o of (cfg.firstPartyOwners ?? []) as string[]) {
      expect(
        repos.some((r) => r.toLowerCase().startsWith(`${o.toLowerCase()}/`)),
        `firstPartyOwners claims ${o}, and no firstParty entry uses it`,
      ).toBe(true);
    }
  });
});
