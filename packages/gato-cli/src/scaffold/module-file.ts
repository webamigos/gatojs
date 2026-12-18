import { firstFitting, indented } from "./templates/print-width.js";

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

const COMMANDS_ARRAY = /^ {2}commands: \[([^\]]*)\],$/m;
const PERMISSIONS_START = /^ {2}permissions: (.*)$/m;
const PERMISSIONS_END = "  },";
const PERMISSION_KEY = /^ {4}"([^"]+)":/;

function commandsProperty(items: readonly string[]): string {
  return firstFitting(
    [`  commands: [${items.join(", ")}],`],
    `  commands: [\n${indented(
      items.map((item) => `${item},`),
      "    ",
    )}\n  ],`,
  );
}

export function commandKeyProblem(key: string): string {
  return `add "${key}" to its commands array by hand`;
}

export function addCommandKey(
  source: string,
  key: string,
): { next: string } | { problem: string } {
  const refusal = { problem: commandKeyProblem(key) };
  const match = COMMANDS_ARRAY.exec(source);
  if (match === null) {
    return refusal;
  }
  const items = match[1]
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  if (!items.every((item) => STRING_LITERAL.test(item))) {
    return refusal;
  }
  const quoted = JSON.stringify(key);
  if (items.includes(quoted)) {
    return { next: source };
  }
  return {
    next: source.replace(match[0], commandsProperty([...items, quoted])),
  };
}

export function declaredPermissions(source: string): string[] | null {
  const start = PERMISSIONS_START.exec(source);
  if (start === null) {
    return [];
  }
  if (start[1] !== "{") {
    return null;
  }
  const lines = source.slice(start.index + start[0].length).split("\n");
  const body = lines.slice(0, lines.indexOf(PERMISSIONS_END));
  return body.flatMap((line) => {
    const key = PERMISSION_KEY.exec(line);
    return key === null ? [] : [key[1]];
  });
}
