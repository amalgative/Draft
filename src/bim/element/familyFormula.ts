/**
 * Safe recursive-descent arithmetic formula evaluator for `.amfam` parametric families.
 *
 * Supports `+`, `-`, `*`, `/`, unary `-`, parentheses, numeric literals, identifiers,
 * and built-in functions (`min`, `max`, `round`, `abs`, `clamp`) with ZERO `eval` / `Function`.
 */

import { failureText } from "../../failureText";

export type FormulaResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: string };

type Token =
  | { kind: "num"; value: number }
  | { kind: "id"; name: string }
  | { kind: "op"; ch: "+" | "-" | "*" | "/" }
  | { kind: "lp" }
  | { kind: "rp" }
  | { kind: "comma" };

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ kind: "op", ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lp" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rp" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma" });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let end = i + 1;
      while (end < expr.length && /[0-9.]/.test(expr[end]!)) end++;
      const n = Number(expr.slice(i, end));
      if (!Number.isFinite(n)) return null;
      tokens.push({ kind: "num", value: n });
      i = end;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < expr.length && /[A-Za-z0-9_]/.test(expr[end]!)) end++;
      tokens.push({ kind: "id", name: expr.slice(i, end) });
      i = end;
      continue;
    }
    return null;
  }
  return tokens;
}

/** Evaluate one arithmetic formula against a map of numeric family parameters. */
export function evaluateFamilyFormula(
  expression: string,
  vars: Readonly<Record<string, number>>,
): FormulaResult {
  const tokens = tokenize(expression.trim());
  if (!tokens || tokens.length === 0) {
    return { ok: false, error: "invalid_syntax" };
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      const tok = peek();
      if (tok?.kind === "op" && (tok.ch === "+" || tok.ch === "-")) {
        eat();
        const right = parseTerm();
        left = tok.ch === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok?.kind === "op" && (tok.ch === "*" || tok.ch === "/")) {
        eat();
        const right = parseUnary();
        if (tok.ch === "/") {
          if (Math.abs(right) < 1e-12) throw new Error("div_by_zero");
          left /= right;
        } else {
          left *= right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    const tok = peek();
    if (tok?.kind === "op" && tok.ch === "-") {
      eat();
      return -parseUnary();
    }
    if (tok?.kind === "op" && tok.ch === "+") {
      eat();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = eat();
    if (!tok) throw new Error("unexpected_end");
    if (tok.kind === "num") return tok.value;
    if (tok.kind === "lp") {
      const v = parseExpr();
      if (eat()?.kind !== "rp") throw new Error("missing_paren");
      return v;
    }
    if (tok.kind === "id") {
      if (peek()?.kind === "lp") {
        eat(); // '('
        const args: number[] = [];
        if (peek()?.kind !== "rp") {
          args.push(parseExpr());
          while (peek()?.kind === "comma") {
            eat();
            args.push(parseExpr());
          }
        }
        if (eat()?.kind !== "rp") throw new Error("missing_paren");
        const fn = tok.name.toLowerCase();
        if (fn === "min" && args.length >= 1) return Math.min(...args);
        if (fn === "max" && args.length >= 1) return Math.max(...args);
        if (fn === "round" && args.length === 1) return Math.round(args[0]!);
        if (fn === "abs" && args.length === 1) return Math.abs(args[0]!);
        if (fn === "clamp" && args.length === 3) {
          return Math.max(args[1]!, Math.min(args[2]!, args[0]!));
        }
        throw new Error(`unknown_fn:${tok.name}`);
      }
      if (Object.prototype.hasOwnProperty.call(vars, tok.name)) {
        return vars[tok.name]!;
      }
      throw new Error(`unknown_var:${tok.name}`);
    }
    throw new Error("unexpected_token");
  };

  try {
    const value = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(value)) {
      return { ok: false, error: "invalid_expression" };
    }
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: failureText(err) };
  }
}

/**
 * Resolve a dictionary of named formulas in dependency order (up to 6 relaxation passes)
 * starting from `seedVars`, returning updated parameter values and any unresolved errors.
 */
export function resolveFamilyFormulas(
  seedVars: Readonly<Record<string, number>>,
  formulas: Readonly<Record<string, string>>,
): {
  readonly values: Record<string, number>;
  readonly errors: Record<string, string>;
} {
  const values: Record<string, number> = { ...seedVars };
  let errors: Record<string, string> = {};
  const entries = Object.entries(formulas);
  for (let pass = 0; pass < 6; pass++) {
    errors = {};
    let progressed = false;
    for (const [key, expr] of entries) {
      const res = evaluateFamilyFormula(expr, values);
      if (res.ok) {
        if (values[key] !== res.value) {
          values[key] = res.value;
          progressed = true;
        }
      } else {
        errors[key] = res.error;
      }
    }
    if (!progressed && Object.keys(errors).length === 0) break;
  }
  return { values, errors };
}
