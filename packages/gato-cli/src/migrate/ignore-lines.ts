const DEVTOOLS_FILE = "src/devtools.generated.ts";
const GLOBAL_IGNORES_OPENING = /^(\s*)globalIgnores\(\[\s*(\r?)$/;

export function migratePrettierIgnore(content: string): string {
  if (content === "") {
    return `${DEVTOOLS_FILE}\n`;
  }
  const lines = content.split("\n");
  if (lines.some((line) => line.replace(/\r$/, "") === DEVTOOLS_FILE)) {
    return content;
  }
  const carriageReturn = content.includes("\r\n") ? "\r" : "";
  const trailingNewline = content.endsWith("\n");
  const body = trailingNewline ? lines.slice(0, -1) : lines;
  const next = [...body, `${DEVTOOLS_FILE}${carriageReturn}`];
  return `${next.join("\n")}${trailingNewline ? "\n" : ""}`;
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
  const [, indent = "", carriageReturn = ""] =
    GLOBAL_IGNORES_OPENING.exec(lines[openingAt] as string) ?? [];
  const entry = `${indent}  "${DEVTOOLS_FILE}",${carriageReturn}`;
  return [
    ...lines.slice(0, openingAt + 1),
    entry,
    ...lines.slice(openingAt + 1),
  ].join("\n");
}
