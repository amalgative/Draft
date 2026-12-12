/**
 * The path patterns of `tools/publicSnapshot.json`, as pure functions.
 *
 * ⚠ Their own file because two tools read that manifest: `publicSnapshot.mjs`, which builds
 * the public copy, and `testCensus.mjs`, which must know — when it runs IN that copy, as the
 * public repository's CI gate does — that a test file absent from disk was left out by the
 * manifest rather than lost. `publicSnapshot.mjs` imports a TypeScript module, which plain
 * `node` cannot load, so the census cannot import it; it imports this instead, and so does
 * `publicSnapshot.mjs`, so there is one definition of what a pattern means.
 */

/** A manifest pattern as a RegExp over a repo-relative path: `*` within a segment, `**` across. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Does `pattern` drop `path`? An exact path, a directory above it, or a glob. */
export function patternMatches(pattern, path) {
  const p = pattern.replace(/\/+$/, "");
  return path === p || path.startsWith(`${p}/`) || globToRegExp(p).test(path);
}
