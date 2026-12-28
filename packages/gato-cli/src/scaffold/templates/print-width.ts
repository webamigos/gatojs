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

export function arrayProperty(
  key: string,
  items: readonly string[],
  indent = "  ",
): string {
  return firstFitting(
    [`${indent}${key}: [${items.join(", ")}],`],
    `${indent}${key}: [\n${indented(
      items.map((item) => `${item},`),
      `${indent}  `,
    )}\n${indent}],`,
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

export function definedConstant(
  declaration: string,
  callee: string,
  properties: (indent: string) => string,
): string {
  const call = `${declaration} = ${callee}(`;
  if (fitsPrintWidth(`${call}{`)) {
    return `${call}{\n${properties("  ")}\n});`;
  }
  return fitsPrintWidth(call)
    ? `${call}\n  {\n${properties("    ")}\n  },\n);`
    : `${declaration} =\n  ${callee}({\n${properties("    ")}\n  });`;
}
