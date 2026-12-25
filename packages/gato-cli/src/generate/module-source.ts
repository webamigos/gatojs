export interface Token {
  kind: "word" | "number" | "string" | "template" | "punctuation";
  value: string;
}

const SKIPPED = /(?:\s+|\/\/.*|\/\*[\s\S]*?(?:\*\/|$))+/y;
const WORD = /[\p{ID_Start}$_#][\p{ID_Continue}$]*/uy;
const NUMBER = /\d[\w.]*/y;
const STRING = /"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/y;
const REGULAR_EXPRESSION =
  /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const OPENING = new Set(["{", "[", "("]);
const CLOSING = new Set(["}", "]", ")"]);

function matchAt(pattern: RegExp, source: string, index: number): string {
  pattern.lastIndex = index;
  return pattern.exec(source)?.[0] ?? "";
}

function templateAt(
  source: string,
  start: number,
): { token: Token; end: number } {
  let index = start + 1;
  let hasValue = false;
  while (index < source.length && source[index] !== "`") {
    if (source[index] === "\\") {
      index += 2;
    } else if (source.startsWith("${", index)) {
      hasValue = true;
      index = scan(source, index + 2, true).end + 1;
    } else {
      index += 1;
    }
  }
  return {
    token: {
      kind: hasValue ? "template" : "string",
      value: source.slice(start + 1, index),
    },
    end: index + 1,
  };
}

function startsExpression(previous: Token | undefined): boolean {
  return (
    previous === undefined ||
    (previous.kind === "punctuation" && !CLOSING.has(previous.value))
  );
}

function scan(
  source: string,
  start: number,
  insideTemplate: boolean,
): { tokens: Token[]; end: number } {
  const tokens: Token[] = [];
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const skipped = matchAt(SKIPPED, source, index);
    if (skipped !== "") {
      index += skipped.length;
      continue;
    }
    if (source[index] === "`") {
      const { token, end } = templateAt(source, index);
      tokens.push(token);
      index = end;
      continue;
    }
    const word = matchAt(WORD, source, index);
    if (word !== "") {
      tokens.push({ kind: "word", value: word });
      index += word.length;
      continue;
    }
    const number = matchAt(NUMBER, source, index);
    if (number !== "") {
      tokens.push({ kind: "number", value: number });
      index += number.length;
      continue;
    }
    const string = matchAt(STRING, source, index);
    if (string !== "") {
      tokens.push({ kind: "string", value: string.slice(1, -1) });
      index += string.length;
      continue;
    }
    if (startsExpression(tokens.at(-1))) {
      const expression = matchAt(REGULAR_EXPRESSION, source, index);
      if (expression !== "") {
        tokens.push({ kind: "template", value: expression });
        index += expression.length;
        continue;
      }
    }
    const value = source[index];
    if (OPENING.has(value)) {
      depth += 1;
    } else if (CLOSING.has(value)) {
      if (insideTemplate && depth === 0) {
        return { tokens, end: index };
      }
      depth -= 1;
    }
    tokens.push({ kind: "punctuation", value });
    index += 1;
  }
  return { tokens, end: index };
}

export function tokenize(source: string): Token[] {
  return scan(source, 0, false).tokens;
}

export function isPunctuation(
  token: Token | undefined,
  value: string,
): boolean {
  return token?.kind === "punctuation" && token.value === value;
}

export function isWord(token: Token | undefined, value: string): boolean {
  return token?.kind === "word" && token.value === value;
}

export function readBrackets(
  tokens: readonly Token[],
  opening: number,
): { parts: Token[][]; end: number } {
  const parts: Token[][] = [];
  let part: Token[] = [];
  let depth = 0;
  let index = opening + 1;
  for (; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind === "punctuation") {
      if (CLOSING.has(token.value)) {
        if (depth === 0) {
          break;
        }
        depth -= 1;
      } else if (OPENING.has(token.value)) {
        depth += 1;
      } else if (token.value === "," && depth === 0) {
        parts.push(part);
        part = [];
        continue;
      }
    }
    part.push(token);
  }
  parts.push(part);
  return { parts: parts.filter((tokensOf) => tokensOf.length > 0), end: index };
}

function hasModifier([first, second]: readonly Token[]): boolean {
  return (
    first.kind === "word" &&
    ["get", "set", "async"].includes(first.value) &&
    second !== undefined &&
    !isPunctuation(second, ":") &&
    !isPunctuation(second, "(")
  );
}

export function propertyName(property: readonly Token[]): string | null {
  if (hasModifier(property)) {
    return propertyName(property.slice(1));
  }
  const [first, second, third] = property;
  if (isPunctuation(first, "[")) {
    return second?.kind === "string" && isPunctuation(third, "]")
      ? second.value
      : null;
  }
  return isPunctuation(first, ".") ? null : first.value;
}

// WHY: a spread or a computed key can set any property, and the last one wins in JavaScript.
export function lastPropertyThatCanSet(
  parts: readonly Token[][],
  name: string,
): Token[] | undefined {
  return parts
    .filter((part) => [name, null].includes(propertyName(part)))
    .at(-1);
}

export function propertyValue(property: readonly Token[]): Token[] | null {
  return isPunctuation(property[1], ":") ? property.slice(2) : null;
}

export function endsValue(token: Token | undefined): boolean {
  return (
    token === undefined ||
    (token.kind === "word" && ["as", "satisfies"].includes(token.value))
  );
}

function exportedName(specifier: readonly Token[]): string | undefined {
  const isTypeOnly = isWord(specifier[0], "type") && specifier.length % 2 === 0;
  return isTypeOnly ? undefined : specifier.at(-1)?.value;
}

export function exportsValue(tokens: readonly Token[], name: string): boolean {
  return tokens.some((token, index) => {
    if (!isWord(token, "export")) {
      return false;
    }
    const next = tokens[index + 1];
    if (isPunctuation(next, "{")) {
      return readBrackets(tokens, index + 1).parts.some(
        (specifier) => exportedName(specifier) === name,
      );
    }
    return (
      ["const", "let", "var"].some((keyword) => isWord(next, keyword)) &&
      isWord(tokens[index + 2], name)
    );
  });
}
