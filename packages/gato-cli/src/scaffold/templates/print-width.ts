const PRINT_WIDTH = 80;

export function fitsPrintWidth(text: string): boolean {
  return text.split("\n").every((line) => line.length <= PRINT_WIDTH);
}

export function firstFitting(
  candidates: readonly string[],
  fallback: string,
): string {
  return candidates.find(fitsPrintWidth) ?? fallback;
}

export function indented(lines: readonly string[], indent: string): string {
  return lines.map((line) => `${indent}${line}`).join("\n");
}

export function callStatement(
  indent: string,
  callee: string,
  args: readonly string[],
): string {
  return firstFitting(
    [`${indent}${callee}(${args.join(", ")});`],
    `${indent}${callee}(\n${indented(
      args.map((arg) => `${arg},`),
      `${indent}  `,
    )}\n${indent});`,
  );
}

export function arrayProperty(key: string, items: readonly string[]): string {
  return firstFitting(
    [`  ${key}: [${items.join(", ")}],`],
    `  ${key}: [\n${indented(
      items.map((item) => `${item},`),
      "    ",
    )}\n  ],`,
  );
}

export function stringProperty(
  key: string,
  value: string,
  indent = "  ",
): string {
  return firstFitting(
    [`${indent}${key}: ${value},`],
    `${indent}${key}:\n${indent}  ${value},`,
  );
}
