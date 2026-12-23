type Token =
  | { kind: "number"; value: number }
  | { kind: "ident"; value: string }
  | { kind: "op"; value: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "comma" };

const SAFE_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: (...args) => (args.length > 0 ? Math.min(...args) : NaN),
  max: (...args) => (args.length > 0 ? Math.max(...args) : NaN),
  abs: (x = NaN) => Math.abs(x),
  ceil: (x = NaN) => Math.ceil(x),
  floor: (x = NaN) => Math.floor(x),
  round: (x = NaN) => Math.round(x),
  sqrt: (x = NaN) => Math.sqrt(x),
  log2: (x = NaN) => Math.log2(x),
  log10: (x = NaN) => Math.log10(x),
  ln: (x = NaN) => Math.log(x),
  pow: (a = NaN, b = NaN) => Math.pow(a, b),
  clamp: (val = NaN, lo = NaN, hi = NaN) => Math.min(hi, Math.max(lo, val)),
};

function tokenize(source: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === "." && i + 1 < n && /[0-9]/.test(source[i + 1]!))) {
      let end = i;
      while (end < n && /[0-9.]/.test(source[end]!)) end += 1;
      if (end < n && (source[end] === "e" || source[end] === "E")) {
        end += 1;
        if (end < n && (source[end] === "+" || source[end] === "-")) end += 1;
        while (end < n && /[0-9]/.test(source[end]!)) end += 1;
      }
      const value = Number(source.slice(i, end));
      if (!Number.isFinite(value)) return null;
      tokens.push({ kind: "number", value });
      i = end;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let end = i + 1;
      while (end < n && /[a-zA-Z0-9_]/.test(source[end]!)) end += 1;
      tokens.push({ kind: "ident", value: source.slice(i, end) });
      i = end;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^" || ch === "%") {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma" });
      i += 1;
      continue;
    }

    return null;
  }

  return tokens;
}

/**
 * Evaluates a back-of-the-envelope capacity formula without `eval` or `Function`.
 * Supports arithmetic (+, -, *, /, %, ^), parentheses, variable lookup, and safe
 * math helpers (`min`, `max`, `ceil`, `floor`, `round`, `sqrt`, `log2`, `log10`, `ln`, `pow`, `abs`, `clamp`).
 */
export function evaluateEstimatorExpression(
  expression: string,
  scope: Record<string, number>,
): number | null {
  const tokens = tokenize(expression);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  function parseExpr(): number {
    let left = parseTerm();
    while (true) {
      const tok = peek();
      if (tok?.kind === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm();
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (true) {
      const tok = peek();
      if (
        tok?.kind === "op" &&
        (tok.value === "*" || tok.value === "/" || tok.value === "%")
      ) {
        consume();
        const right = parsePower();
        if (tok.value === "*") left *= right;
        else if (tok.value === "/") left = right === 0 ? NaN : left / right;
        else left = right === 0 ? NaN : left % right;
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    const tok = peek();
    if (tok?.kind === "op" && tok.value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    const tok = peek();
    if (tok?.kind === "op" && tok.value === "+") {
      consume();
      return parseUnary();
    }
    if (tok?.kind === "op" && tok.value === "-") {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = consume();
    if (!tok) return NaN;

    if (tok.kind === "number") {
      return tok.value;
    }

    if (tok.kind === "ident") {
      if (peek()?.kind === "lparen") {
        consume(); // '('
        const fn = SAFE_FUNCTIONS[tok.value];
        const args: number[] = [];
        if (peek()?.kind !== "rparen") {
          args.push(parseExpr());
          while (peek()?.kind === "comma") {
            consume();
            args.push(parseExpr());
          }
        }
        if (consume()?.kind !== "rparen") return NaN;
        if (!fn) return NaN;
        return fn(...args);
      }

      if (Object.prototype.hasOwnProperty.call(scope, tok.value)) {
        return scope[tok.value]!;
      }
      return NaN;
    }

    if (tok.kind === "lparen") {
      const value = parseExpr();
      if (consume()?.kind !== "rparen") return NaN;
      return value;
    }

    return NaN;
  }

  const result = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

export function formatEstimatorValue(value: number, precision?: number): string {
  if (!Number.isFinite(value)) return "—";
  if (precision !== undefined) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
  }
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1000) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  }
  if (abs >= 10) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}
