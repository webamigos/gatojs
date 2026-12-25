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

export type CodePart = { start: number; text: string };

// WHY: brackets and commas inside text are not code; the same length keeps every index valid in the source.
export function withoutText(source: string): string {
  return source.replaceAll(TEXT_OR_COMMENT, (found) =>
    found.replaceAll(/[^\n]/g, found.startsWith("/") ? " " : '"'),
  );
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
