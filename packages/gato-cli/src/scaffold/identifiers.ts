import { Script } from "node:vm";

const IMPORT_SPECIFIERS = /^import (?:type )?\{([^}]*)\} from /gm;
const DECLARATION = /^(?:export )?(?:async )?(?:const|function|type) (\w+)/gm;

export function isDeclarable(name: string): boolean {
  try {
    // WHY: the parser knows every reserved word, strict-mode and async ones included.
    new Script(`"use strict"; async () => { let ${name}; };`);
    return true;
  } catch {
    return false;
  }
}

function importedNames(source: string): string[] {
  return [...source.matchAll(IMPORT_SPECIFIERS)].flatMap(([, specifiers]) =>
    specifiers
      .split(",")
      .flatMap((specifier) => specifier.trim().split(" ").slice(-1))
      .filter((name) => name !== ""),
  );
}

export function topLevelNames(source: string): string[] {
  return [
    ...importedNames(source),
    ...[...source.matchAll(DECLARATION)].map(([, name]) => name),
  ];
}
