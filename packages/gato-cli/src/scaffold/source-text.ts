const REGULAR_EXPRESSION =
  /(?<=(?:[(,=:[!&|?{;]|=>|\breturn)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//;
const TEXT_OR_COMMENT = new RegExp(
  [
    /\/\/[^\n]*/,
    /\/\*[\s\S]*?\*\//,
    REGULAR_EXPRESSION,
    /"(?:\\.|[^"\\\n])*"/,
    /'(?:\\.|[^'\\\n])*'/,
    /`(?:\\[\s\S]|[^`\\])*`/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "g",
);

const COMMENT_START = /^\/[/*]/;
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

// WHY: brackets and commas inside text are not code; the same length keeps every index valid in the source.
export function withoutText(source: string): string {
  return source.replaceAll(TEXT_OR_COMMENT, (found) =>
    found.replaceAll(/[^\n]/g, found.startsWith("/") ? " " : '"'),
  );
}

export function withoutComments(source: string): string {
  return source.replaceAll(TEXT_OR_COMMENT, (found) =>
    COMMENT_START.test(found) ? found.replaceAll(/[^\n]/g, " ") : found,
  );
}

export function withDoubleQuotes(source: string): string {
  return source.replaceAll(TEXT_OR_COMMENT, (found) =>
    PLAIN_SINGLE_QUOTED.test(found) ? `"${found.slice(1, -1)}"` : found,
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
