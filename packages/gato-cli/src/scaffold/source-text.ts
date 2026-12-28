const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//y;
const TEXT = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y;
const PATTERN = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//y;
const SPACE = /\s+/y;
const CODE = /[\w$]+|=>|[\s\S]/y;
const TEMPLATE_PART = /`|\$\{|(?:\\[\s\S]|\$(?!\{)|[^`\\$])+|[\s\S]/y;
const BEFORE_PATTERN = /^(?:[(,=:[!&|?{;]|=>|return)$/;

type TokenKind = "comment" | "text" | "pattern" | "space" | "code" | "template";

type Token = { kind: TokenKind; text: string };

function matchAt(expression: RegExp, source: string, index: number): string {
  expression.lastIndex = index;
  return expression.exec(source)?.[0] ?? "";
}

function readCodeToken(source: string, index: number, before: string): Token {
  const kinds: [kind: TokenKind, expression: RegExp][] = [
    ["comment", COMMENT],
    ["text", TEXT],
    ...(BEFORE_PATTERN.test(before)
      ? [["pattern", PATTERN] as [TokenKind, RegExp]]
      : []),
    ["space", SPACE],
  ];
  for (const [kind, expression] of kinds) {
    const text = matchAt(expression, source, index);
    if (text !== "") {
      return { kind, text };
    }
  }
  return { kind: "code", text: matchAt(CODE, source, index) };
}

// WHY: a template holds code that can hold templates, so the open ones and their braces are kept in a stack.
function readTokens(source: string): Token[] {
  const tokens: Token[] = [];
  const open: ("`" | "{")[] = [];
  let before = "";
  let index = 0;
  while (index < source.length) {
    const wasInTemplate = open.length > 0;
    const inTemplateText = open.at(-1) === "`";
    const token: Token = inTemplateText
      ? { kind: "template", text: matchAt(TEMPLATE_PART, source, index) }
      : readCodeToken(source, index, before);
    const { kind, text } = token;
    if (inTemplateText && text === "${") {
      open.push("{");
    } else if (inTemplateText ? text === "`" : wasInTemplate && text === "}") {
      open.pop();
    } else if (!inTemplateText && text === "`") {
      open.push("`");
    } else if (!inTemplateText && wasInTemplate && text === "{") {
      open.push("{");
    }
    tokens.push(
      wasInTemplate || open.length > 0 ? { kind: "template", text } : token,
    );
    if (kind !== "comment" && kind !== "space") {
      before = text === "${" ? "{" : text;
    }
    index += text.length;
  }
  return tokens;
}

function mapTokens(
  tokens: readonly Token[],
  map: (token: Token) => string,
): string {
  return tokens.map(map).join("");
}

function filled(text: string, character: string): string {
  return text.replaceAll(/[^\n]/g, character);
}

function codeOnly({ kind, text }: Token): string {
  if (kind === "comment" || kind === "pattern") {
    return filled(text, " ");
  }
  return kind === "text" || kind === "template" ? filled(text, '"') : text;
}

function commentless({ kind, text }: Token): string {
  return kind === "comment" ? filled(text, " ") : text;
}

const PLAIN_SINGLE_QUOTED = /^'[^"\\]*'$/;
const LONE_LINE_FEED = /(?<!\r)\n/;

export type FileEdit = { next: string } | { problem: string };

function hasWindowsLineEnds(source: string): boolean {
  return source.includes("\r\n") && !LONE_LINE_FEED.test(source);
}

export function editKeepingLineEnds(
  source: string,
  edit: (unixSource: string) => FileEdit,
): FileEdit {
  if (!hasWindowsLineEnds(source)) {
    return edit(source);
  }
  const result = edit(source.replaceAll("\r\n", "\n"));
  return "problem" in result
    ? result
    : { next: result.next.replaceAll("\n", "\r\n") };
}

export type CodePart = { start: number; text: string };

// WHY: every string has the length of the source, so an index found in one is valid in the others.
export type SourceView = {
  source: string;
  code: string;
  withoutComments: string;
};

export function viewSource(source: string): SourceView {
  const tokens = readTokens(source);
  return {
    source,
    code: mapTokens(tokens, codeOnly),
    withoutComments: mapTokens(tokens, commentless),
  };
}

export function withoutText(source: string): string {
  return mapTokens(readTokens(source), codeOnly);
}

export function withCommentsAsSpaces(source: string): string {
  return mapTokens(readTokens(source), (token) =>
    token.kind === "comment" ? " ".repeat(token.text.length) : codeOnly(token),
  );
}

export function withDoubleQuotes(source: string): string {
  return mapTokens(readTokens(source), ({ kind, text }) =>
    kind === "text" && PLAIN_SINGLE_QUOTED.test(text)
      ? `"${text.slice(1, -1)}"`
      : text,
  );
}

// WHY: only a use such as z.object is followed by a dot; every other place may bind the name.
export function mayBind(source: string, name: string): boolean {
  return new RegExp(`\\b${name}\\b(?!\\s*\\.)`).test(withoutText(source));
}

export function splitUntilClosed(
  code: string,
  start: number,
  marks: { separator: string; opening: string; closing: string },
): { parts: CodePart[]; end: number } | null {
  const parts: CodePart[] = [];
  let depth = 0;
  let partStart = start;
  for (let index = start; index < code.length; index += 1) {
    const character = code[index];
    const closes = marks.closing.includes(character);
    if (closes && depth === 0) {
      parts.push({ start: partStart, text: code.slice(partStart, index) });
      return { parts, end: index };
    }
    if (closes) {
      depth -= 1;
    } else if (marks.opening.includes(character)) {
      depth += 1;
    } else if (character === marks.separator && depth === 0) {
      parts.push({ start: partStart, text: code.slice(partStart, index) });
      partStart = index + 1;
    }
  }
  return null;
}
