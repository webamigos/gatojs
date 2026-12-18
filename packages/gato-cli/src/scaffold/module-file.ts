const ROUTE_PREFIXES_ARRAY = /^[ \t]*routePrefixes:[ \t]*\[([^\]]*)\]/m;
const STRING_LITERAL = /^"([^"\\]*)"$/;

export function readRoutePrefixes(source: string): string[] | null {
  const match = ROUTE_PREFIXES_ARRAY.exec(source);
  if (match === null) {
    return null;
  }
  const items = match[1]
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  const prefixes: string[] = [];
  for (const item of items) {
    const literal = STRING_LITERAL.exec(item);
    if (literal === null) {
      return null;
    }
    prefixes.push(literal[1]);
  }
  return prefixes;
}
