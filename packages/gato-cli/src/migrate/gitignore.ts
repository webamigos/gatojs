const LEGACY_GATO_LINES = new Set([".gato/", ".gato", "/.gato/", "/.gato"]);

const GATO_ALLOWLIST = [
  "/.gato/*",
  "!/.gato/state.json",
  "!/.gato/bin/",
  "/.gato/bin/*",
  "!/.gato/bin/gato.mjs",
];

function migrateLine(line: string): string {
  const carriageReturn = line.endsWith("\r") ? "\r" : "";
  const pattern = carriageReturn ? line.slice(0, -1) : line;
  if (!LEGACY_GATO_LINES.has(pattern)) {
    return line;
  }
  return `${GATO_ALLOWLIST.join(`${carriageReturn}\n`)}${carriageReturn}`;
}

export function migrateGitignore(content: string): string {
  return content.split("\n").map(migrateLine).join("\n");
}
