export type SyntaxTokenKind =
  | "plain"
  | "keyword"
  | "type"
  | "string"
  | "number"
  | "function"
  | "comment"
  | "property"
  | "operator"
  | "punctuation";

export interface CodeToken {
  kind: SyntaxTokenKind;
  value: string;
}

export type SupportedLanguage =
  | "typescript"
  | "javascript"
  | "rust"
  | "java"
  | "python"
  | "sql"
  | "json"
  | "go"
  | "lua"
  | "bash"
  | "yaml"
  | "generic";

/**
 * Semantic CSS variable map for syntax token kinds. Useful for both HTML spans
 * and custom SVG `<tspan fill={SYNTAX_TOKEN_VAR[token.kind]}>` visualizers.
 */
export const SYNTAX_TOKEN_VAR: Record<SyntaxTokenKind, string> = {
  plain: "var(--ink-primary)",
  keyword: "var(--syntax-keyword)",
  type: "var(--syntax-type)",
  string: "var(--syntax-string)",
  number: "var(--syntax-number)",
  function: "var(--syntax-function)",
  comment: "var(--syntax-comment)",
  property: "var(--syntax-property)",
  operator: "var(--syntax-operator)",
  punctuation: "var(--syntax-operator)",
};

const LANGUAGE_ALIASES: Record<string, SupportedLanguage> = {
  ts: "typescript",
  tsx: "typescript",
  typescript: "typescript",
  js: "javascript",
  jsx: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  rs: "rust",
  rust: "rust",
  java: "java",
  kt: "java",
  kotlin: "java",
  cs: "java",
  csharp: "java",
  c: "java",
  cpp: "java",
  "c++": "java",
  py: "python",
  python: "python",
  "python-pyodide": "python",
  sql: "sql",
  postgres: "sql",
  postgresql: "sql",
  sqlite: "sql",
  mysql: "sql",
  json: "json",
  "json-payload": "json",
  jsonc: "json",
  go: "go",
  golang: "go",
  lua: "lua",
  redis: "lua",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  shell: "bash",
  yaml: "yaml",
  yml: "yaml",
};

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  typescript: "TYPESCRIPT",
  javascript: "JAVASCRIPT",
  rust: "RUST",
  java: "JAVA",
  python: "PYTHON",
  sql: "SQL",
  json: "JSON",
  go: "GO",
  lua: "LUA",
  bash: "SHELL",
  yaml: "YAML",
  generic: "CODE",
};

export function normalizeLanguage(lang?: string): SupportedLanguage | null {
  if (!lang) return null;
  const key = lang.trim().toLowerCase();
  if (!key || key === "auto" || key === "text" || key === "plain") return null;
  return LANGUAGE_ALIASES[key] ?? "generic";
}

export function formatLanguageLabel(lang?: string, code?: string): string {
  const normalized = normalizeLanguage(lang);
  if (normalized) return LANGUAGE_LABELS[normalized];
  if (code) {
    const detected = detectLanguage(code);
    if (detected !== "generic") return LANGUAGE_LABELS[detected];
  }
  return lang?.trim() ? lang.trim().toUpperCase() : "CODE";
}

export function detectLanguage(code: string): SupportedLanguage {
  const trimmed = code.trim();
  if (!trimmed) return "generic";

  // JSON object/array payloads
  if (
    (trimmed.startsWith("{") || trimmed.startsWith("[")) &&
    /"[^"\n]+"\s*:/.test(trimmed) &&
    !/\b(export|function|const|let|public|class|enum|fn)\b/.test(trimmed)
  ) {
    return "json";
  }

  // SQL statements
  if (
    /\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(
      trimmed,
    )
  ) {
    return "sql";
  }

  // Rust
  if (
    /\b(let\s+mut|pub\s+fn|fn\s+\w+|impl\b|match\s+\w+|&mut\b|&str\b|String::|Vec::|Option<|Result<|usize|i32|u8)\b/.test(
      trimmed,
    ) ||
    /\b[a-z_]\w*!\s*[(\[{]/.test(trimmed) ||
    /'[A-Za-z_]\w*\b(?!')/.test(trimmed)
  ) {
    return "rust";
  }

  // Java / JVM
  if (
    /\b(public\s+(?:class|enum|interface|static|final|void|boolean|int|double|long)|private\s+final|protected\s+|enum\s+[A-Z]\w*\s*\{|System\.out|extends\s+[A-Z]|implements\s+[A-Z])\b/.test(
      trimmed,
    ) ||
    /@(?:Override|Deprecated|FunctionalInterface|SuppressWarnings|Nullable|NotNull)\b/.test(
      trimmed,
    )
  ) {
    return "java";
  }

  // TypeScript / JavaScript
  if (
    /\b(export\s+(?:interface|class|type|const|async|function)|interface\s+[A-Z]|const\s+\w+|let\s+\w+|async\s+function|Promise<|Uint8Array|TextDecoder|console\.)\b/.test(
      trimmed,
    ) ||
    /=>/.test(trimmed)
  ) {
    return "typescript";
  }

  // Python
  if (
    /\b(def\s+\w+\s*\(|from\s+[\w.]+\s+import|elif\b|None\b|True\b|False\b|self\.)\b/.test(
      trimmed,
    )
  ) {
    return "python";
  }

  // Go
  if (/\b(package\s+\w+|func\s+(?:\([^)]+\)\s*)?\w+|chan\s+|defer\s+)\b/.test(trimmed) || /:=/.test(trimmed)) {
    return "go";
  }

  // Lua / Redis
  if (/\b(local\s+\w+|redis\.call|KEYS\[|ARGV\[|elseif\b)\b/.test(trimmed)) {
    return "lua";
  }

  return "generic";
}

const KEYWORDS: Record<SupportedLanguage, Set<string>> = {
  typescript: new Set([
    "abstract", "as", "async", "await", "break", "case", "catch", "class",
    "const", "continue", "debugger", "declare", "default", "delete", "do",
    "else", "enum", "export", "extends", "false", "finally", "for", "from",
    "function", "get", "if", "implements", "import", "in", "infer",
    "instanceof", "interface", "is", "keyof", "let", "module", "namespace",
    "new", "null", "of", "override", "private", "protected", "public",
    "readonly", "return", "satisfies", "set", "static", "super", "switch",
    "this", "throw", "true", "try", "type", "typeof", "undefined", "var",
    "void", "while", "with", "yield",
  ]),
  javascript: new Set([
    "async", "await", "break", "case", "catch", "class", "const", "continue",
    "debugger", "default", "delete", "do", "else", "export", "extends",
    "false", "finally", "for", "from", "function", "get", "if", "import",
    "in", "instanceof", "let", "new", "null", "of", "return", "set",
    "static", "super", "switch", "this", "throw", "true", "try", "typeof",
    "undefined", "var", "void", "while", "with", "yield",
  ]),
  rust: new Set([
    "as", "async", "await", "break", "const", "continue", "crate", "dyn",
    "else", "enum", "extern", "false", "fn", "for", "if", "impl", "in",
    "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return",
    "self", "Self", "static", "struct", "super", "trait", "true", "type",
    "unsafe", "use", "where", "while",
  ]),
  java: new Set([
    "abstract", "assert", "break", "case", "catch", "class", "const",
    "continue", "default", "do", "else", "enum", "extends", "false", "final",
    "finally", "for", "if", "implements", "import", "instanceof", "interface",
    "native", "new", "null", "package", "private", "protected", "public",
    "record", "return", "sealed", "static", "super", "switch", "synchronized",
    "this", "throw", "throws", "transient", "true", "try", "var", "volatile",
    "while", "yield",
  ]),
  python: new Set([
    "and", "as", "assert", "async", "await", "break", "class", "continue",
    "def", "del", "elif", "else", "except", "False", "finally", "for",
    "from", "global", "if", "import", "in", "is", "lambda", "match", "None",
    "nonlocal", "not", "or", "pass", "raise", "return", "True", "try",
    "while", "with", "yield",
  ]),
  sql: new Set([
    "add", "all", "alter", "and", "as", "asc", "begin", "between", "by",
    "case", "check", "column", "commit", "constraint", "create", "cross",
    "default", "delete", "desc", "distinct", "drop", "else", "end", "exists",
    "explain", "false", "foreign", "from", "full", "group", "having", "in",
    "index", "inner", "insert", "into", "is", "join", "key", "left", "like",
    "limit", "not", "null", "offset", "on", "or", "order", "outer", "over",
    "partition", "primary", "references", "returning", "right", "rollback",
    "select", "set", "table", "then", "true", "union", "unique", "update",
    "using", "values", "view", "when", "where", "window", "with",
  ]),
  json: new Set(["true", "false", "null"]),
  go: new Set([
    "break", "case", "chan", "const", "continue", "default", "defer", "else",
    "fallthrough", "false", "for", "func", "go", "goto", "if", "import",
    "interface", "iota", "map", "nil", "package", "range", "return",
    "select", "struct", "switch", "true", "type", "var",
  ]),
  lua: new Set([
    "and", "break", "do", "else", "elseif", "end", "false", "for",
    "function", "goto", "if", "in", "local", "nil", "not", "or", "repeat",
    "return", "then", "true", "until", "while",
  ]),
  bash: new Set([
    "case", "do", "done", "elif", "else", "esac", "export", "fi", "for",
    "function", "if", "in", "local", "return", "set", "then", "until",
    "while",
  ]),
  yaml: new Set(["true", "false", "null", "yes", "no"]),
  generic: new Set([
    "async", "await", "break", "case", "catch", "class", "const", "continue",
    "default", "def", "do", "else", "enum", "export", "extends", "false",
    "final", "fn", "for", "from", "func", "function", "if", "impl", "import",
    "in", "interface", "let", "local", "match", "mut", "new", "nil", "null",
    "private", "protected", "pub", "public", "return", "static", "struct",
    "super", "switch", "this", "throw", "true", "try", "type", "var", "void",
    "while",
  ]),
};

const BUILTIN_TYPES: Record<SupportedLanguage, Set<string>> = {
  typescript: new Set([
    "any", "bigint", "boolean", "never", "number", "object", "string",
    "symbol", "unknown", "void", "Array", "Map", "Set", "Promise", "Record",
    "Partial", "Required", "Readonly", "Pick", "Omit", "Uint8Array",
    "Int32Array", "Buffer", "TextDecoder", "TextEncoder", "Date", "Error",
  ]),
  javascript: new Set([
    "Array", "Map", "Set", "Promise", "Uint8Array", "Buffer", "TextDecoder",
    "TextEncoder", "Date", "Error", "RegExp", "JSON", "Math",
  ]),
  rust: new Set([
    "bool", "char", "str", "i8", "i16", "i32", "i64", "i128", "isize", "u8",
    "u16", "u32", "u64", "u128", "usize", "f32", "f64", "String", "Vec",
    "Option", "Result", "Box", "Rc", "Arc", "HashMap", "HashSet", "Some",
    "None", "Ok", "Err",
  ]),
  java: new Set([
    "boolean", "byte", "char", "double", "float", "int", "long", "short",
    "void", "String", "Object", "Integer", "Long", "Double", "Boolean",
    "List", "Map", "Set", "HashSet", "HashMap", "ArrayList", "Optional",
  ]),
  python: new Set([
    "int", "float", "str", "bool", "bytes", "list", "dict", "set", "tuple",
    "object", "Any", "Optional", "List", "Dict", "Set", "Tuple", "Union",
  ]),
  sql: new Set([
    "int", "integer", "bigint", "smallint", "numeric", "decimal", "real",
    "float", "double", "text", "varchar", "char", "boolean", "bool", "date",
    "timestamp", "timestamptz", "json", "jsonb", "uuid", "bytea", "serial",
  ]),
  json: new Set(),
  go: new Set([
    "any", "bool", "byte", "comparable", "complex64", "complex128", "error",
    "float32", "float64", "int", "int8", "int16", "int32", "int64", "rune",
    "string", "uint", "uint8", "uint16", "uint32", "uint64", "uintptr",
  ]),
  lua: new Set(["KEYS", "ARGV", "redis", "math", "table", "string", "tonumber", "tostring"]),
  bash: new Set(),
  yaml: new Set(),
  generic: new Set([
    "boolean", "double", "float", "int", "long", "number", "string", "str",
    "usize", "void", "String", "Vec", "Option", "Result", "Promise",
  ]),
};

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isHexDigit(ch: string): boolean {
  return (ch >= "0" && ch <= "9") || (ch >= "a" && ch <= "f") || (ch >= "A" && ch <= "F");
}

function skipHorizontalSpaces(code: string, start: number): number {
  let idx = start;
  while (idx < code.length && (code[idx] === " " || code[idx] === "\t")) {
    idx += 1;
  }
  return idx;
}

function prevNonSpaceToken(tokens: CodeToken[]): CodeToken | null {
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const tok = tokens[i]!;
    if (tok.kind === "plain" && /^\s+$/.test(tok.value)) continue;
    return tok;
  }
  return null;
}

function pushToken(tokens: CodeToken[], kind: SyntaxTokenKind, value: string): void {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind && !value.includes("\n") && !last.value.includes("\n")) {
    last.value += value;
    return;
  }
  tokens.push({ kind, value });
}

export function tokenizeCode(code: string, language?: string): CodeToken[] {
  if (!code) return [];
  const lang = normalizeLanguage(language) ?? detectLanguage(code);
  const kwSet = KEYWORDS[lang];
  const typeSet = BUILTIN_TYPES[lang];
  const tokens: CodeToken[] = [];

  const usesHashComment = lang === "python" || lang === "bash" || lang === "yaml";
  const usesDashComment = lang === "sql" || lang === "lua";
  const usesSlashComment = !usesHashComment && lang !== "json";
  const isSql = lang === "sql";

  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i]!;
    const next = i + 1 < len ? code[i + 1]! : "";

    // Whitespace (preserve newlines cleanly)
    if (ch === "\n") {
      tokens.push({ kind: "plain", value: "\n" });
      i += 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") {
      let end = i + 1;
      while (end < len && (code[end] === " " || code[end] === "\t" || code[end] === "\r")) {
        end += 1;
      }
      pushToken(tokens, "plain", code.slice(i, end));
      i = end;
      continue;
    }

    // Comments
    if (usesSlashComment && ch === "/" && next === "/") {
      let end = i + 2;
      while (end < len && code[end] !== "\n") end += 1;
      pushToken(tokens, "comment", code.slice(i, end));
      i = end;
      continue;
    }
    if ((usesSlashComment || isSql) && ch === "/" && next === "*") {
      let end = i + 2;
      while (end < len - 1 && !(code[end] === "*" && code[end + 1] === "/")) {
        end += 1;
      }
      end = end < len - 1 ? end + 2 : len;
      pushToken(tokens, "comment", code.slice(i, end));
      i = end;
      continue;
    }
    if (lang === "lua" && ch === "-" && code.slice(i, i + 4) === "--[[") {
      const closeIdx = code.indexOf("]]", i + 4);
      const end = closeIdx === -1 ? len : closeIdx + 2;
      pushToken(tokens, "comment", code.slice(i, end));
      i = end;
      continue;
    }
    if (usesDashComment && ch === "-" && next === "-") {
      let end = i + 2;
      while (end < len && code[end] !== "\n") end += 1;
      pushToken(tokens, "comment", code.slice(i, end));
      i = end;
      continue;
    }
    if (usesHashComment && ch === "#") {
      let end = i + 1;
      while (end < len && code[end] !== "\n") end += 1;
      pushToken(tokens, "comment", code.slice(i, end));
      i = end;
      continue;
    }

    // Rust attributes: #[derive(...)] or #![allow(...)]
    if (lang === "rust" && ch === "#" && (next === "[" || (next === "!" && code[i + 2] === "["))) {
      let end = i + 1;
      while (end < len && code[end] !== "]" && code[end] !== "\n") end += 1;
      if (end < len && code[end] === "]") end += 1;
      pushToken(tokens, "type", code.slice(i, end));
      i = end;
      continue;
    }

    // Annotations / Decorators: @Override, @Deprecated, @dataclass
    if (ch === "@" && isIdentStart(next)) {
      let end = i + 2;
      while (end < len && isIdentChar(code[end]!)) end += 1;
      pushToken(tokens, "type", code.slice(i, end));
      i = end;
      continue;
    }

    // Rust lifetimes ('a, 'L1, 'static) vs char literals ('x', '\n')
    if (ch === "'" && (lang === "rust" || lang === "generic")) {
      // Check if it's a valid single-char literal like 'a' or '\n'
      const isCharLit =
        (next === "\\" && i + 3 < len && code[i + 3] === "'") ||
        (next !== "" && next !== "\n" && next !== "'" && i + 2 < len && code[i + 2] === "'");
      if (!isCharLit && isIdentStart(next)) {
        let end = i + 2;
        while (end < len && /[A-Za-z0-9_]/.test(code[end]!)) end += 1;
        pushToken(tokens, "type", code.slice(i, end));
        i = end;
        continue;
      }
    }

    // Python triple-quoted strings
    if (
      lang === "python" &&
      ((ch === '"' && code.slice(i, i + 3) === '"""') ||
        (ch === "'" && code.slice(i, i + 3) === "'''"))
    ) {
      const delim = code.slice(i, i + 3);
      const closeIdx = code.indexOf(delim, i + 3);
      const end = closeIdx === -1 ? len : closeIdx + 3;
      pushToken(tokens, "string", code.slice(i, end));
      i = end;
      continue;
    }

    // Strings: "...", '...', `...`
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let end = i + 1;
      while (end < len) {
        const c = code[end]!;
        if (c === "\\" && end + 1 < len) {
          end += 2;
          continue;
        }
        if (c === quote) {
          end += 1;
          break;
        }
        // Don't bleed single/double quotes across newlines unless template literal
        if (c === "\n" && quote !== "`") {
          break;
        }
        end += 1;
      }
      const raw = code.slice(i, end);
      const afterSpaces = skipHorizontalSpaces(code, end);
      const isJsonKey =
        (lang === "json" || quote === '"') &&
        code[afterSpaces] === ":" &&
        (lang === "json" || prevNonSpaceToken(tokens)?.value === "{" || prevNonSpaceToken(tokens)?.value === ",");
      pushToken(tokens, isJsonKey ? "property" : "string", raw);
      i = end;
      continue;
    }

    // Numbers: hex (0x0a), binary (0b1010), decimals, scientific (5.976e24, 1.9e+27, 6.67300E-11)
    if (isDigit(ch) || (ch === "." && isDigit(next) && prevNonSpaceToken(tokens)?.kind !== "plain")) {
      let end = i;
      if (ch === "0" && (next === "x" || next === "X")) {
        end += 2;
        while (end < len && (isHexDigit(code[end]!) || code[end] === "_")) end += 1;
      } else if (ch === "0" && (next === "b" || next === "B" || next === "o" || next === "O")) {
        end += 2;
        while (end < len && /[0-9a-fA-F_]/.test(code[end]!)) end += 1;
      } else {
        while (end < len && (isDigit(code[end]!) || code[end] === "_")) end += 1;
        if (end < len && code[end] === "." && code[end + 1] !== "." && isDigit(code[end + 1] ?? "")) {
          end += 1;
          while (end < len && (isDigit(code[end]!) || code[end] === "_")) end += 1;
        }
        if (end < len && (code[end] === "e" || code[end] === "E")) {
          let exp = end + 1;
          if (code[exp] === "+" || code[exp] === "-") exp += 1;
          if (exp < len && isDigit(code[exp]!)) {
            end = exp + 1;
            while (end < len && (isDigit(code[end]!) || code[end] === "_")) end += 1;
          }
        }
        // Optional numeric type suffix (Rust 16usize, Java 10L / 3.5f)
        if (end < len && /[a-zA-Z]/.test(code[end]!)) {
          const suffixMatch = /^(?:u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize|f32|f64|[lLfFdD])\b/.exec(
            code.slice(end),
          );
          if (suffixMatch) {
            end += suffixMatch[0].length;
          }
        }
      }
      pushToken(tokens, "number", code.slice(i, end));
      i = end;
      continue;
    }

    // Identifiers, keywords, types, macros, properties, functions
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < len && isIdentChar(code[end]!)) end += 1;

      // Rust macro invocation: println!, vec!, format!
      if ((lang === "rust" || lang === "generic") && code[end] === "!" && code[end + 1] !== "=") {
        pushToken(tokens, "function", code.slice(i, end + 1));
        i = end + 1;
        continue;
      }

      const word = code.slice(i, end);
      const afterSpaces = skipHorizontalSpaces(code, end);
      const nextNonSpace = code[afterSpaces] ?? "";
      const prev = prevNonSpaceToken(tokens);
      const lookup = isSql ? word.toLowerCase() : word;

      let kind: SyntaxTokenKind = "plain";

      if (kwSet.has(lookup)) {
        kind = "keyword";
      } else if (typeSet.has(lookup)) {
        kind = "type";
      } else if (
        (lang === "yaml" || (prev?.value === "{" || prev?.value === ",")) &&
        nextNonSpace === ":" &&
        code[afterSpaces + 1] !== ":"
      ) {
        // Object literal key `{ method: "GET", path: "/health" }` or YAML key
        kind = "property";
      } else if (nextNonSpace === "(") {
        // Constructor call / PascalCase invocation vs function/method call
        kind = /^[A-Z]/.test(word) && prev?.value === "new" ? "type" : "function";
      } else if (prev?.value === ".") {
        // Member property or static enum constant (Day.FRIDAY, Planet.EARTH, this.mass)
        kind = /^[A-Z][A-Z0-9_]+$/.test(word) || /^[A-Z][a-z]/.test(word) ? "type" : "property";
      } else if (/^[A-Z][A-Z0-9_]{1,}$/.test(word)) {
        // SCREAMING_CASE constants / enum members / Redis commands (JUPITER, EARTH, EVALSHA)
        kind = "type";
      } else if (/^[A-Z][a-zA-Z0-9_]*$/.test(word)) {
        // PascalCase type or class name (Planet, RequestLine, ConnReader, Day, Point)
        kind = "type";
      } else if (lang === "bash" && word.startsWith("$")) {
        kind = "property";
      }

      pushToken(tokens, kind, word);
      i = end;
      continue;
    }

    // Multi-character operators
    const three = code.slice(i, i + 3);
    if (three === "===" || three === "!==" || three === "..=" || three === "..." || three === ">>>" || three === "<<=") {
      pushToken(tokens, "operator", three);
      i += 3;
      continue;
    }
    const two = code.slice(i, i + 2);
    if (
      two === "=>" ||
      two === "->" ||
      two === "::" ||
      two === ".." ||
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||" ||
      two === "+=" ||
      two === "-=" ||
      two === "*=" ||
      two === "/=" ||
      two === ":=" ||
      two === "??" ||
      two === "?."
    ) {
      pushToken(tokens, "operator", two);
      i += 2;
      continue;
    }

    // Punctuation vs single-char operators
    if ("{}()[];,.".includes(ch)) {
      pushToken(tokens, "punctuation", ch);
      i += 1;
      continue;
    }
    if ("+-*/%=<>!&|^~?:".includes(ch)) {
      pushToken(tokens, "operator", ch);
      i += 1;
      continue;
    }

    pushToken(tokens, "plain", ch);
    i += 1;
  }

  return tokens;
}

/**
 * Tokenizes code and splits tokens cleanly by newline so line-numbered
 * renderers and editors can render exact per-line rows even across multi-line
 * comments or template strings.
 */
export function tokenizeCodeLines(code: string, language?: string): CodeToken[][] {
  const flat = tokenizeCode(code, language);
  const lines: CodeToken[][] = [[]];

  for (const token of flat) {
    if (!token.value.includes("\n")) {
      lines[lines.length - 1]!.push(token);
      continue;
    }
    const parts = token.value.split("\n");
    for (let idx = 0; idx < parts.length; idx += 1) {
      if (idx > 0) {
        lines.push([]);
      }
      const part = parts[idx]!;
      if (part.length > 0) {
        lines[lines.length - 1]!.push({ kind: token.kind, value: part });
      }
    }
  }

  return lines;
}

/**
 * Formats a dense single-line multi-statement snippet (common in compact quiz
 * prompts such as `let mut s = ...; s.push_str(...); let world = &s[6..11];`
 * or `enum Planet { EARTH(...), ...; Planet(...) {...} }`) onto clean indented
 * lines for readability without altering any identifier or expression.
 */
export function formatCompactCodeBlock(code: string): string {
  const trimmed = code.trim();
  if (!trimmed || trimmed.includes("\n")) return trimmed;

  // Split multi-statement chains outside quotes and parentheses
  let out = "";
  let quote: string | null = null;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    const next = trimmed[i + 1] ?? "";

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < trimmed.length) {
        out += next;
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      // Avoid treating Rust lifetime `'a` as opening a string
      const isLifetime =
        ch === "'" &&
        isIdentStart(next) &&
        !(i + 2 < trimmed.length && trimmed[i + 2] === "'");
      if (!isLifetime) {
        quote = ch;
      }
      out += ch;
      continue;
    }

    if (ch === "(") {
      parenDepth += 1;
      out += ch;
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      out += ch;
      continue;
    }

    // Expand an outer brace block `{ a; b }` only when it contains a semicolon statement separator
    if (ch === "{" && parenDepth === 0) {
      const rest = trimmed.slice(i + 1);
      const closeIdx = rest.indexOf("}");
      const inner = closeIdx >= 0 ? rest.slice(0, closeIdx) : "";
      if (inner.includes(";")) {
        braceDepth += 1;
        out += "{\n" + "  ".repeat(braceDepth);
        while (i + 1 < trimmed.length && trimmed[i + 1] === " ") i += 1;
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === "}" && parenDepth === 0 && braceDepth > 0) {
      braceDepth -= 1;
      out = out.trimEnd() + "\n" + "  ".repeat(braceDepth) + "}";
      // Handle `}. NextStatement` or `} NextStatement`
      if (trimmed[i + 1] === "." && trimmed[i + 2] === " ") {
        i += 2;
        if (i + 1 < trimmed.length) {
          out += "\n" + "  ".repeat(braceDepth);
        }
      }
      continue;
    }

    if (ch === "}" && parenDepth === 0 && trimmed[i + 1] === "." && trimmed[i + 2] === " ") {
      out += "}";
      i += 2;
      if (i + 1 < trimmed.length) {
        out += "\n" + "  ".repeat(braceDepth);
      }
      continue;
    }

    if (ch === ";" && parenDepth === 0 && next === " ") {
      out += ";\n" + "  ".repeat(braceDepth);
      while (i + 1 < trimmed.length && trimmed[i + 1] === " ") i += 1;
      continue;
    }

    out += ch;
  }

  return out.trimEnd();
}
