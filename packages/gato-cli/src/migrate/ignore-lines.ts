const DEVTOOLS_FILE = "src/devtools.generated.ts";
const GLOBAL_IGNORES_OPENING = /^(\s*)globalIgnores\(\[[ \t]*(\r?)$/;

export function migratePrettierIgnore(content: string): string {
  if (content === "") {
    return `${DEVTOOLS_FILE}\n`;
  }
  const lines = content.split("\n");
  if (
    lines.some(
      (line) => line === DEVTOOLS_FILE || line === `${DEVTOOLS_FILE}\r`,
    )
  ) {
    return content;
  }
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const separator = content.endsWith("\n") ? "" : eol;
  return `${content}${separator}${DEVTOOLS_FILE}${content.endsWith("\n") ? eol : ""}`;
}

export function migrateEslintIgnores(content: string): string {
  if (content.includes(`"${DEVTOOLS_FILE}"`)) {
    return content;
  }
  const lines = content.split("\n");
  const openingAt = lines.findIndex((line) =>
    GLOBAL_IGNORES_OPENING.test(line),
  );
  if (openingAt === -1) {
    return content;
  }
  const [, indent, carriageReturn] = GLOBAL_IGNORES_OPENING.exec(
    lines[openingAt] as string,
  ) as RegExpExecArray;
  const entry = `${indent}  "${DEVTOOLS_FILE}",${carriageReturn}`;
  return [
    ...lines.slice(0, openingAt + 1),
    entry,
    ...lines.slice(openingAt + 1),
  ].join("\n");
}
