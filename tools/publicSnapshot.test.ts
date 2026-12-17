import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  EXIT,
  OUT_MARKER,
  classifyTopLevel,
  contextFor,
  droppedFiles,
  gateRefusal,
  homePathsIn,
  manifestProblems,
  marksIn,
  outRefusal,
  parseArgs,
  overridesOf,
  patternMatches,
  readMarks,
  scanTree,
  secretFileName,
  SECRET_PATTERNS,
} from "./publicSnapshot.mjs";
import { BINARY_PENDING, FORBIDDEN, PRIVATE_ACCOUNTS, VENDORED_CEILING, sha256 } from "../src/testing/publicGuards.ts";
import { REQUIRED_STEPS } from "./gateVerdict.mjs";

/**
 * `tools/publicSnapshot.mjs` — the tool that builds and checks the public snapshot.
 *
 * ⚠ Every refusal is proved twice over: it FIRES on a planted case, and a CONTROL
 * that must not fire does not — a blind detector passes the real check. The words,
 * marks, logins and account used here are INVENTED (`plinth`, `acme`, `quill`,
 * `quillacct`), hashed or built at run time where the real detector would otherwise
 * find this file's own source: this file is published too, and is scanned like the rest.
 *
 * The end-to-end half runs the REAL script against a small fixture repository with
 * `--checks-only`, so the classification, the gate and the exit codes are pinned on
 * the wiring rather than on the helpers alone.
 */

const TOOL = resolve(__dirname, "publicSnapshot.mjs");

/* -- the synthetic scan context ------------------------------------------------ */

const PLINTH = new Set([sha256("plinth")]);
const QUILLACCT = new Set([sha256("quillacct")]);

const baseCtx = () => ({
  forbidden: PLINTH,
  privateAccounts: QUILLACCT,
  pending: {} as Record<string, number>,
  vendored: {},
  marks: ["acme", "widget pro"],
  exemptStrings: ["Acme Binary Sentinel"],
  tmAllowFiles: new Set(["tools/audit.mjs"]),
  tmScoped: [{ string: "AcmeModule", files: ["src/loader.ts"], reason: "a dependency's type name" }],
  placeholders: new Set(["me", "someone"]),
  ownHomes: [] as string[],
  needles: null as string[] | null,
  allowPending: false,
  allowPrivateAddress: false,
});

/** Write `files` under a fresh folder and scan them; returns the scan and the folder. */
function scan(files: Record<string, string | Uint8Array>, over: Partial<ReturnType<typeof baseCtx>> = {}) {
  const root = mkdtempSync(join(tmpdir(), "public-snapshot-scan-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  try {
    return scanTree(root, Object.keys(files), { ...baseCtx(), ...over });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const rules = (r: { refusals: { rule: string; path: string }[] }) => r.refusals.map((x) => `${x.rule} ${x.path}`);

/** `text` as 8-bit bytes between binary noise with NULs in it, optionally `shift` bits late. */
function blob(text: string, shift = 0): Uint8Array {
  const body = Uint8Array.from([0x00, 0xff, 0x13, 0x00, ...[...text].map((c) => c.charCodeAt(0)), 0x00, 0x9c, 0x00]);
  if (!shift) return body;
  const out = new Uint8Array(body.length + 1);
  for (let i = 0; i < body.length; i++) {
    out[i] = out[i]! | (body[i]! >> shift);
    out[i + 1] = (body[i]! << (8 - shift)) & 0xff;
  }
  return out;
}

describe("the manifest's patterns", () => {
  it("an exact path, a directory, and globs within and across segments", () => {
    expect(patternMatches("STATUS.md", "STATUS.md")).toBe(true);
    expect(patternMatches(".github", ".github/workflows/gate.yml")).toBe(true);
    expect(patternMatches("NEXT_SESSION*.md", "NEXT_SESSION_PROMPT.md")).toBe(true);
    expect(patternMatches("*SESSION_PROMPT*.md", "PLOT_SESSION_PROMPT.md")).toBe(true);
    expect(patternMatches("docs/REVIEW_LIST*", "docs/REVIEW_LIST_2026-09-24.md")).toBe(true);
    expect(patternMatches("src/**/x.md", "src/a/b/x.md")).toBe(true);
  });

  it("⚠ CONTROL — `*` stays inside one segment, and a prefix is not a directory", () => {
    expect(patternMatches("tools/*.md", "tools/appimage-texts/x/README.md")).toBe(false);
    expect(patternMatches("tools/*.md", "tools/instruments.md")).toBe(true);
    expect(patternMatches("STATUS.md", "STATUS.md.bak")).toBe(false);
    expect(patternMatches("deploy", "deployment.md")).toBe(false);
    expect(patternMatches("PHASE*.md", "src/PHASE6.md")).toBe(false);
  });

  it("a manifest without a reason for an exclusion is refused", () => {
    expect(manifestProblems({ published: { src: "source" }, excluded: [{ path: "TODO.md", reason: "" }] })).toHaveLength(1);
    expect(manifestProblems({ published: { "src/x": "nested" }, excluded: [] })).toHaveLength(1);
    expect(manifestProblems({ published: { src: "source" }, excluded: [{ path: "TODO.md", reason: "an internal backlog" }] })).toEqual([]);
  });
});

describe("⛔ every top-level entry is classified", () => {
  const manifest = {
    published: { src: "source", "README.md": "named by the ruling" },
    excluded: [
      { path: "NEXT_SESSION*.md", reason: "session handoff" },
      { path: "src/notes.md", reason: "a nested internal note" },
    ],
  };

  it("⛔ an entry in NEITHER list is refused — the new internal document", () => {
    const c = classifyTopLevel(["src", "README.md", "NEXT_SESSION.md", "PLANNING_NOTES.md"], manifest);
    expect(c.unclassified).toEqual(["PLANNING_NOTES.md"]);
  });

  it("⛔ an entry in BOTH lists is refused", () => {
    const both = { ...manifest, excluded: [...manifest.excluded, { path: "README*", reason: "contradiction" }] };
    expect(classifyTopLevel(["src", "README.md"], both).both).toHaveLength(1);
  });

  it("⛔ a published name the commit does not hold is stale", () => {
    expect(classifyTopLevel(["src"], manifest).stale).toEqual(["README.md"]);
  });

  it("⚠ CONTROL — a fully classified top level has no problem, and a nested exclusion does not classify a top-level entry", () => {
    const c = classifyTopLevel(["src", "README.md", "NEXT_SESSION.md"], manifest);
    expect([c.unclassified, c.both, c.stale]).toEqual([[], [], []]);
    expect(classifyTopLevel(["src", "README.md", "notes.md"], manifest).unclassified).toEqual(["notes.md"]);
  });

  it("drops every file under an excluded pattern, with its reason", () => {
    const d = droppedFiles(["src/a.ts", "src/notes.md", "NEXT_SESSION.md", "README.md"], manifest);
    expect([...d.keys()]).toEqual(["src/notes.md", "NEXT_SESSION.md"]);
    expect(d.get("NEXT_SESSION.md")?.reason).toBe("session handoff");
  });
});

describe("⛔ the gate: only a gated commit is published", () => {
  const SHA = "a".repeat(40);
  const good = {
    commit: SHA,
    started: "2026-10-18T00:00:00.000Z",
    ok: true,
    complete: true,
    dirty: false,
    steps: Object.fromEntries(REQUIRED_STEPS.map((s: string) => [s, "ok"])),
  };

  it("passes a verdict that is ok, complete and for exactly this commit", () => {
    expect(gateRefusal(good, SHA)).toBeNull();
  });

  it("⛔ refuses no verdict, another commit's, a failed one and an incomplete one", () => {
    expect(gateRefusal(null, SHA)).toMatch(/no gate-verdict/);
    expect(gateRefusal({ ...good, commit: "b".repeat(40) }, SHA)).toMatch(/another tree/);
    expect(gateRefusal({ ...good, ok: false, steps: { ...good.steps, test: "fail" } }, SHA)).toMatch(/FAILED/);
    expect(gateRefusal({ ...good, complete: false, steps: { ...good.steps, rust: "skipped" } }, SHA)).toMatch(/INCOMPLETE/);
  });

  it("⛔ refuses a verdict from a dirty tree, unless each dirty path is named", () => {
    const dirty = { ...good, dirty: true, dirtyPaths: ["pm-gate-main.exit"] };
    expect(gateRefusal(dirty, SHA)).toMatch(/changes this release did not make/);
    expect(gateRefusal(dirty, SHA, { allowDirty: ["pm-gate-main.exit"] })).toBeNull();
  });
});

describe("⛔ personal words — by hash, in text, in names and in binaries", () => {
  it("⛔ a word in a text file, and in a file NAME", () => {
    expect(rules(scan({ "src/a.ts": "// per Plinth's ruling\n" }))).toEqual(["personal-word src/a.ts"]);
    expect(rules(scan({ "fixtures/plinth-library.json": "{}\n" }))).toEqual(["personal-word fixtures/plinth-library.json"]);
  });

  it("⛔ a word in a binary, at a bit offset a byte search cannot see", () => {
    for (const s of [0, 3, 7]) expect(rules(scan({ "fixtures/a.dwg": blob("/Users/me/plinth/Downloads", s) })), `${s} bits`).toEqual(["personal-word fixtures/a.dwg"]);
  });

  it("⛔ a pending binary is refused unless --allow-pending, and never above its ceiling", () => {
    const pending = { "fixtures/p.dwg": 1 };
    const file = { "fixtures/p.dwg": blob("plinth") };
    expect(rules(scan(file, { pending }))).toEqual(["pending-binary fixtures/p.dwg"]);
    const allowed = scan(file, { pending, allowPending: true });
    expect(allowed.refusals).toEqual([]);
    expect(allowed.overridden.map((r) => r.rule)).toEqual(["pending-binary"]);
    expect(rules(scan({ "fixtures/p.dwg": blob("plinth plinth") }, { pending, allowPending: true }))).toEqual(["personal-word fixtures/p.dwg"]);
  });

  it("⚠ CONTROL — not inside a longer word, and a clean binary passes", () => {
    expect(rules(scan({ "src/a.ts": "plinths and subplinth\n", "fixtures/b.dwg": blob("plinthy") }))).toEqual([]);
  });
});

describe("⛔ home paths — any login that is not an invented placeholder", () => {
  const who = "quill";

  it("⛔ a real-looking login under /home, /var/home, /Users and C:\\Users, masked in the report", () => {
    for (const p of [`/home/${who}/x`, `/var/home/${who}/x`, `/Users/${who}/x`, `C:\\Users\\${who}\\x`]) {
      const got = homePathsIn(p, new Set(["me"]));
      expect(got, p).toHaveLength(1);
      expect(got[0], "the login itself must not be printed").not.toContain(who);
    }
    expect(rules(scan({ "src/a.test.ts": `const p = "/home/${who}/plans/a.dxf";\n` }))).toEqual(["home-path src/a.test.ts"]);
  });

  it("⛔ the running user's own home in any spelling", () => {
    expect(homePathsIn(`see /var/home/${who}/Dev`, new Set([who]), [`/var/home/${who}/`])).toHaveLength(1);
  });

  it("⚠ CONTROL — the placeholders pass, and a template is not a login", () => {
    expect(homePathsIn("/home/me/plans and /var/home/someone/x and `/home/${login}/`", new Set(["me", "someone"]))).toEqual([]);
  });
});

describe("⛔ watched product names — as words, outside the files and strings allowed", () => {
  it("matches a word, a camelCase hump and a digit boundary", () => {
    const m = ["acme"];
    expect(marksIn("exported from Acme", m)).toEqual(["Acme"]);
    expect(marksIn("AcmePreview and myAcme and acme3d", m)).toEqual(["Acme", "Acme", "acme"]);
  });

  it("⚠ CONTROL — not inside a longer word, which is a different word (`brevity` is not a product)", () => {
    expect(marksIn("placmes, acmes, macme", ["acme"])).toEqual([]);
  });

  it("⛔ a mark in a file nobody allowed is refused; the audit's exempt strings, an allowed file and a scoped string pass", () => {
    expect(rules(scan({ "src/a.ts": "// opens files from Acme\n" }))).toEqual(["trademark src/a.ts"]);
    expect(rules(scan({ "src/b.ts": "const S = \"Acme Binary Sentinel\";\n" }))).toEqual([]);
    expect(rules(scan({ "tools/audit.mjs": "trademarks: [\"acme\"]\n" }))).toEqual([]);
    expect(rules(scan({ "src/loader.ts": "// returns an AcmeModule\n" }))).toEqual([]);
    // ⚠ a scoped string is allowed ONLY in its own files
    expect(rules(scan({ "src/other.ts": "// returns an AcmeModule\n" }))).toEqual(["trademark src/other.ts"]);
  });

  it("reads the watched list from the audit with the held marks in comments left out", () => {
    const src = 'const cfg = {\n  trademarks: [\n    "acme", "widget pro",\n    /* held: "gizmo" */\n  ],\n};\n';
    expect(readMarks(src)).toEqual(["acme", "widget pro"]);
    expect(readMarks("no list here")).toBeNull();
  });
});

describe("⛔ real drawings, the private address and secrets", () => {
  it("⛔ a real-drawing extract's name under fixtures/", () => {
    expect(rules(scan({ "fixtures/dwg-lines-real.json": "{}\n" }))).toEqual(["real-extract fixtures/dwg-lines-real.json"]);
    expect(rules(scan({ "samples/dwg-lines-real.json": "{}\n" }))).toEqual([]);
  });

  it("⛔ a string the private record forbids, in text or inside base64 — and the needle is not printed", () => {
    const needles = ["quillfeather"];
    const r = scan({ "src/a.ts": `const b = "${btoa("QuillFeather residence")}";\n` }, { needles });
    expect(rules(r)).toEqual(["private-name src/a.ts"]);
    expect(JSON.stringify(r)).not.toContain("quillfeather");
  });

  it("⛔ the private account, by hash, in a dependency pin and in a binary; overridable only by --allow-private-address", () => {
    const pin = { "package.json": '{ "k": "git+https://github.com/quillacct/kernel.git#abc" }\n' };
    expect(rules(scan(pin))).toEqual(["private-address package.json"]);
    expect(rules(scan({ "fixtures/a.bin": blob("github.com/quillacct/x") }))).toEqual(["private-address fixtures/a.bin"]);
    const over = scan(pin, { allowPrivateAddress: true });
    expect(over.refusals).toEqual([]);
    expect(over.overridden.map((x) => x.rule)).toEqual(["private-address"]);
    // ⚠ CONTROL
    expect(rules(scan({ "package.json": '{ "k": "github.com/quillacctx/kernel" }\n' }))).toEqual([]);
  });

  it("⛔ secret-looking files and content", () => {
    expect(secretFileName(".env")).not.toBeNull();
    expect(secretFileName("src-tauri/keys/release.key")).not.toBeNull();
    expect(secretFileName("id_ed25519")).not.toBeNull();
    const body = "M".repeat(64);
    const pem = ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ") + `\n${body}\n`;
    expect(rules(scan({ "tools/k.txt": pem }))).toEqual(["secret tools/k.txt"]);
    expect(rules(scan({ "a.txt": `${"AKIA"}${"Q".repeat(16)}\n` }))).toEqual(["secret a.txt"]);
    // ⚠ Assembled from a variable: written whole, this line is itself the secret's header,
    // and the snapshot refused this very file on it.
    const signer = "rsign";
    expect(rules(scan({ "a.txt": `untrusted comment: ${signer} encrypted secret key\nRWRTY0Iy\n` }))).toEqual(["secret a.txt"]);
    expect(rules(scan({ "a.txt": `${btoa(`untrusted comment: ${signer} encrypted secret key`)}\n` }))).toEqual(["secret a.txt"]);
  });

  it("⚠ CONTROL — a detector's own label, a placeholder key and an example env file are not secrets", () => {
    expect(secretFileName(".env.example")).toBeNull();
    expect(secretFileName("src/keymap.md")).toBeNull();
    const label = ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" ");
    expect(rules(scan({ "a.ts": `const k = "${label}";\nconst KEY = "sk-ant-not-a-real-key-000000";\n` }))).toEqual([]);
    expect(SECRET_PATTERNS.length).toBeGreaterThan(5);
  });
});

describe("⚠ the wiring — the tool scans with the REAL lists", () => {
  it("contextFor hands the scan the same word lists the suite guards with", () => {
    const tree = mkdtempSync(join(tmpdir(), "public-snapshot-ctx-"));
    try {
      mkdirSync(join(tree, "tools"));
      writeFileSync(join(tree, "tools/bundle-audit.mjs"), 'const cfg = {\n  trademarks: [\n    "acme",\n  ],\n};\n');
      const o = parseArgs(["HEAD", "--allow-pending", "--allow-private-address"], { HOME: "/home/me" });
      const { problems, ctx } = contextFor(tree, { published: {}, excluded: [] }, o, { HOME: "/home/me" });
      expect(problems).toEqual([]);
      expect(ctx.forbidden).toBe(FORBIDDEN);
      expect(ctx.privateAccounts).toBe(PRIVATE_ACCOUNTS);
      expect(ctx.pending).toBe(BINARY_PENDING);
      expect(ctx.vendored).toBe(VENDORED_CEILING);
      expect(ctx.marks).toEqual(["acme"]);
      expect(ctx.allowPending).toBe(true);
      expect(ctx.allowPrivateAddress).toBe(true);
      expect(ctx.ownHomes).toEqual(["/home/me/", "/var/home/me/"]);
      // ✅ nothing is pending since 2026-10-18: the one entry, the 2007 library save, moved to the
      // private root. ⚠ A new entry is an item the cut waits on again — make it a decision, here.
      expect(BINARY_PENDING).toEqual({});
      expect(PRIVATE_ACCOUNTS.size).toBe(1);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });

  it("⛔ a tree without the audit's list is refused — a scan with no marks would pass everything", () => {
    const tree = mkdtempSync(join(tmpdir(), "public-snapshot-ctx-"));
    try {
      const { problems } = contextFor(tree, { published: {}, excluded: [] }, parseArgs(["HEAD"]), { HOME: "/home/me" });
      expect(problems.join()).toMatch(/watched product names/);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });
});

/**
 * ⛔ **This repository, scanned as the snapshot will scan it — at every gate, not only
 * at the cut.** Until 2026-10-20 the snapshot's own rules ran only when somebody ran
 * the tool, and the suite guarded a NARROWER rule (this machine's home, in
 * `personalNamesOut.test.ts`). So a test written on 10-19 with an invented login that is
 * not one of the manifest's placeholders (`launch.rs`) passed a complete gate and would
 * have been REFUSED on cut day, the one day nothing else may change. The same scan, the
 * same context, over the files a snapshot of this tree would publish.
 *
 * ⚠ The private repository's address is the one refusal the cut expects until the kernel
 * is public, so it is allowed HERE in the files that pin the kernel today, and only
 * there — the tool itself still refuses it without `--allow-private-address`.
 */
describe("⛔ this tree passes the snapshot's scan", () => {
  const ROOT = resolve(__dirname, "..");
  /** Where the private kernel is pinned until `tools/kernelSwitch.mjs` moves it. */
  const KERNEL_PIN_FILES = new Set(["package.json", "package-lock.json", "tools/notices.config.json"]);

  /** Every tracked path, or — in a copy without `.git`, as the snapshot's own test run is — every file on disk. */
  function filesHere(): string[] {
    try {
      const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const files = out.split("\0").filter((f) => f && existsSync(join(ROOT, f)));
      if (files.length) return files;
    } catch {
      /* not a git checkout: walk the disk instead */
    }
    const out: string[] = [];
    const walk = (rel: string) => {
      for (const name of readdirSync(join(ROOT, rel))) {
        if (name === "node_modules" || name === ".git" || name === "dist" || name === "target") continue;
        const path = rel ? `${rel}/${name}` : name;
        if (statSync(join(ROOT, path)).isDirectory()) walk(path);
        else out.push(path);
      }
    };
    walk("");
    return out;
  }

  it(
    "⛔ no file a snapshot would publish is refused, except the kernel's private address where the pin lives",
    () => {
      const manifest = JSON.parse(readFileSync(join(ROOT, "tools/publicSnapshot.json"), "utf8"));
      const all = filesHere();
      const dropped = droppedFiles(all, manifest);
      const published = all.filter((f) => !dropped.has(f));
      // ⚠ Vacuity: a scan of nothing passes. The snapshot publishes about 2,300 files.
      expect(published.length).toBeGreaterThan(1000);
      const o = parseArgs(["HEAD", "--allow-private-address"]);
      const { problems, ctx } = contextFor(ROOT, manifest, o);
      expect(problems).toEqual([]);
      const r = scanTree(ROOT, published, ctx);
      expect(r.refusals.map((x) => `${x.rule}  ${x.path}: ${x.detail}`)).toEqual([]);
      const elsewhere = r.overridden.filter((x) => x.rule !== "private-address" || !KERNEL_PIN_FILES.has(x.path));
      expect(elsewhere.map((x) => `${x.rule}  ${x.path}: ${x.detail}`)).toEqual([]);
    },
    120_000,
  );

  /**
   * ⛔ A published document must not send its reader to a file the snapshot leaves
   * out (decided 2026-10-27: spec.md, plan.md and docs/internal stay private, and
   * the README had told every newcomer to read the first two). Code comments are
   * not held to this; a document a reader is pointed at is.
   */
  /**
   * ⛔ Every manifest the copy publishes says the licence LICENSE says. Found
   * 2026-10-27: `mcp-server/package.json` said UNLICENSED in a folder the
   * snapshot publishes, contradicting LICENSE and the root package.
   */
  it("⛔ every published package manifest is Apache-2.0", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "tools/publicSnapshot.json"), "utf8"));
    const all = filesHere();
    const dropped = droppedFiles(all, manifest);
    const manifests = all.filter(
      (f) => !dropped.has(f) && !f.startsWith("fixtures/") && /(^|\/)(package\.json|Cargo\.toml)$/.test(f),
    );
    expect(manifests).toEqual(expect.arrayContaining(["package.json", "mcp-server/package.json", "src-tauri/Cargo.toml"]));
    const wrong = manifests.filter((f) => {
      const text = readFileSync(join(ROOT, f), "utf8");
      const declared = f.endsWith(".json")
        ? (JSON.parse(text) as { license?: string }).license
        : /^license\s*=\s*"([^"]+)"/m.exec(text)?.[1];
      return declared !== "Apache-2.0";
    });
    expect(wrong).toEqual([]);
  });

  it("⛔ no published Markdown file points at a private one", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "tools/publicSnapshot.json"), "utf8"));
    const all = filesHere();
    const dropped = droppedFiles(all, manifest);
    const published = all.filter((f) => !dropped.has(f) && f.endsWith(".md"));
    expect(published.length).toBeGreaterThan(5);
    // The private names: every dropped Markdown file (a root one by its bare name too), and
    // every excluded exact `.md` or `docs/` path, so a copy without the files still knows them.
    const tokens = new Set<string>();
    for (const f of dropped.keys()) if (f.endsWith(".md")) tokens.add(f);
    for (const e of manifest.excluded as { path: string }[]) {
      if (e.path.endsWith(".md") && !e.path.includes("*")) tokens.add(e.path);
      if (e.path.startsWith("docs/") && !e.path.includes("*")) tokens.add(`${e.path.replace(/\/+$/, "")}/`);
    }
    expect(tokens.has("spec.md") && tokens.has("plan.md") && tokens.has("docs/internal/")).toBe(true);
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hits: string[] = [];
    for (const f of published) {
      const lines = readFileSync(join(ROOT, f), "utf8").split("\n");
      for (const t of tokens) {
        const re = new RegExp(`(^|[^\\w./-])${esc(t)}`);
        lines.forEach((l, i) => {
          if (re.test(l)) hits.push(`${f}:${i + 1} names ${t}`);
        });
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("⛔ the output folder — rebuilt, so never a repository", () => {
  it("refuses a folder holding .git, a foreign non-empty folder, the repository and the home", () => {
    const base = mkdtempSync(join(tmpdir(), "public-snapshot-out-"));
    const repo = join(base, "repo");
    mkdirSync(repo);
    try {
      const withGit = join(base, "clone");
      mkdirSync(join(withGit, ".git"), { recursive: true });
      writeFileSync(join(withGit, OUT_MARKER), "");
      expect(outRefusal(withGit, repo, { HOME: base })).toMatch(/\.git/);
      const foreign = join(base, "foreign");
      mkdirSync(foreign);
      writeFileSync(join(foreign, "keep.txt"), "x");
      expect(outRefusal(foreign, repo, { HOME: base })).toMatch(/was not built by this tool/);
      expect(outRefusal(join(repo, "out"), repo, { HOME: base })).toMatch(/inside the repository/);
      expect(outRefusal(base, repo, { HOME: base })).toMatch(/not a folder this tool may rebuild/);
      // ⚠ CONTROL
      expect(outRefusal(join(base, "fresh"), repo, { HOME: base })).toBeNull();
      const ours = join(base, "ours");
      mkdirSync(ours);
      writeFileSync(join(ours, OUT_MARKER), "");
      writeFileSync(join(ours, "summary.txt"), "");
      expect(outRefusal(ours, repo, { HOME: base })).toBeNull();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

/* -- end to end: the real script on a fixture repository ------------------------- */

describe("end to end — the real script against a fixture repository", () => {
  let base = "";
  let repo = "";
  let sha = "";
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (p: string, body: string) => {
    mkdirSync(join(repo, p, ".."), { recursive: true });
    writeFileSync(join(repo, p), body);
  };
  const manifest = {
    published: { ".gitignore": "build hygiene", "README.md": "named by the ruling", src: "source", tools: "tools" },
    excluded: [
      { path: "STATUS.md", reason: "internal status log" },
      { path: "src/internal-notes.md", reason: "an internal working note" },
    ],
    trademarks: { allowFiles: { "tools/bundle-audit.mjs": "the audit lists the marks" }, allowStrings: [] },
    homePaths: { placeholders: ["me"] },
  };
  const commitAll = (msg: string) => {
    git("add", "--all", ".");
    git("commit", "-q", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  const runTool = (...args: string[]) =>
    spawnSync(process.execPath, [TOOL, ...args, "--repo", repo, "--out", join(base, "out"), "--checks-only", "--private-root", join(base, "no-root")], {
      encoding: "utf8",
      env: { ...process.env, HOME: base },
    });
  const verdict = (commit: string, extra: object = {}) =>
    writeFileSync(
      join(repo, "gate-verdict.json"),
      JSON.stringify({ commit, started: "2026-10-18T00:00:00.000Z", ok: true, complete: true, dirty: false, steps: Object.fromEntries(REQUIRED_STEPS.map((s: string) => [s, "ok"])), ...extra }),
    );

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), "public-snapshot-e2e-"));
    repo = join(base, "repo");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q", repo]);
    write(".gitignore", "gate-verdict.json\n");
    write("README.md", "# Fixture\n");
    write("STATUS.md", "internal\n");
    write("src/a.ts", "export const a = 1;\n");
    write("src/internal-notes.md", "internal\n");
    write("tools/bundle-audit.mjs", 'const cfg = {\n  trademarks: [\n    "acme",\n  ],\n};\n');
    write("tools/publicSnapshot.json", JSON.stringify(manifest, null, 2));
    sha = commitAll("fixture");
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it("publishes a gated commit: exit 0, the excluded files dropped with their reasons", () => {
    verdict(sha);
    const r = runTool(sha);
    expect(r.status, r.stdout + r.stderr).toBe(EXIT.PASS);
    const tree = join(base, "out/tree");
    expect(existsSync(join(tree, "src/a.ts"))).toBe(true);
    expect(existsSync(join(tree, "STATUS.md"))).toBe(false);
    expect(existsSync(join(tree, "src/internal-notes.md"))).toBe(false);
    const dropped = JSON.parse(readFileSync(join(base, "out/dropped.json"), "utf8"));
    expect(dropped.dropped.map((d: { path: string }) => d.path).sort()).toEqual(["STATUS.md", "src/internal-notes.md"]);
    expect(r.stdout).toContain('git config user.email "support@amalgative.com"');
    expect(r.stdout).toContain("rsync -a --delete --exclude .git");
    expect(r.stdout).not.toMatch(/git config --global/);
  });

  it("⛔ refuses an ungated commit, and another commit's verdict", () => {
    rmSync(join(repo, "gate-verdict.json"), { force: true });
    expect(runTool(sha).stderr).toMatch(/is not gated: the gate wrote no gate-verdict/);
    verdict("f".repeat(40));
    const r = runTool(sha);
    expect(r.status).toBe(EXIT.FAIL);
    expect(r.stderr).toMatch(/describes another tree/);
  });

  it("⚠ --allow-ungated is a REHEARSAL: it exits 2, never 0", () => {
    rmSync(join(repo, "gate-verdict.json"), { force: true });
    const r = runTool(sha, "--allow-ungated");
    expect(r.status).toBe(EXIT.REHEARSAL);
    expect(r.stdout).toMatch(/REHEARSAL/);
  });

  it("⛔ exports the COMMIT, not the working tree", () => {
    verdict(sha);
    write("src/a.ts", "export const a = 'uncommitted';\n");
    try {
      expect(runTool(sha).status).toBe(EXIT.PASS);
      expect(readFileSync(join(base, "out/tree/src/a.ts"), "utf8")).toBe("export const a = 1;\n");
    } finally {
      git("checkout", "--", "src/a.ts");
    }
  });

  it("⛔ refuses a commit whose top level holds an UNCLASSIFIED entry", () => {
    write("PLANNING_NOTES.md", "a new internal document\n");
    const next = commitAll("a new doc");
    try {
      verdict(next);
      const r = runTool(next);
      expect(r.status).toBe(EXIT.FAIL);
      expect(r.stderr).toMatch(/UNCLASSIFIED top-level entry: PLANNING_NOTES\.md/);
      expect(existsSync(join(base, "out/summary.json")), "nothing may be scanned or summarised past this").toBe(false);
    } finally {
      git("reset", "-q", "--hard", sha);
    }
  });

  it("⛔ refuses a watched mark in the published tree, through the real context", () => {
    write("src/b.ts", "// exported from Acme\n");
    const next = commitAll("a mark");
    try {
      verdict(next);
      const r = runTool(next);
      expect(r.status).toBe(EXIT.FAIL);
      expect(r.stderr).toMatch(/trademark {2}src\/b\.ts/);
    } finally {
      git("reset", "-q", "--hard", sha);
    }
  });

  it("⛔ refuses to rebuild an output folder that holds a repository", () => {
    verdict(sha);
    mkdirSync(join(base, "out/.git"), { recursive: true });
    try {
      const r = runTool(sha);
      expect(r.status).toBe(EXIT.FAIL);
      expect(r.stderr).toMatch(/a repository lives there/);
    } finally {
      rmSync(join(base, "out/.git"), { recursive: true, force: true });
    }
  });

  it("uses configurable --author-name / --author-email and PUBLIC_AUTHOR_* env overrides", () => {
    verdict(sha);
    const r = runTool(sha, "--author-name", "amalgative-dev", "--author-email", "dev@example.com");
    expect(r.status, r.stdout + r.stderr).toBe(EXIT.PASS);
    expect(r.stdout).toContain('git config user.name "amalgative-dev"');
    expect(r.stdout).toContain('git config user.email "dev@example.com"');
    expect(r.stdout).toContain("# expect: amalgative-dev <dev@example.com>");

    const fromEnv = parseArgs([sha], {
      HOME: "/home/me",
      PUBLIC_AUTHOR_NAME: "env-dev",
      PUBLIC_AUTHOR_EMAIL: "env@example.com",
    });
    expect(fromEnv.problems).toEqual([]);
    expect(fromEnv.authorName).toBe("env-dev");
    expect(fromEnv.authorEmail).toBe("env@example.com");

    const bad = parseArgs([sha, "--author-name", 'bad"quote']);
    expect(bad.problems.some((p) => p.includes("unsupported shell characters"))).toBe(true);

    const skipped = parseArgs([sha, "--skip-vitest"]);
    expect(skipped.problems).toEqual([]);
    expect(skipped.skipVitest).toBe(true);
    expect(overridesOf(skipped)).toEqual([]);
  });
});
