import path from "node:path";

const WORD_SEPARATORS = /[\s;&|=()"']+/;

export function scriptsWithUnshippedFiles(input: {
  scripts: Record<string, string>;
  gatoOnly: string[];
}): string[] {
  return Object.entries(input.scripts).flatMap(([name, command]) =>
    command
      .split(WORD_SEPARATORS)
      .map((word) => path.posix.normalize(word))
      .filter((word) =>
        input.gatoOnly.some((pattern) => path.matchesGlob(word, pattern)),
      )
      .map((file) => `${name}: ${file}`),
  );
}
