// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CORE_MODULE_KEYS } from "@/test/core-modules";
import { projectLocales } from "../../../scripts/lib/architecture/project-locales";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const featuresRoot = path.join(repoRoot, "src/features");
const appMessagesRoot = path.join(repoRoot, "src/app/messages");

const stateFile = path.join(repoRoot, ".gato/state.json");
const FEATURE_GLOB = /^src\/features\/([^/]+)\//;
const LOCALE_FILE = /^([a-z]{2,3}(?:-[A-Za-z0-9]+)*)\.json$/;

const ALLOWLIST: readonly string[] = [];

const POLISH_DIACRITIC = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/u;
const POLISH_WORDS = [
  "nie",
  "brak",
  "podaj",
  "zaloguj",
  "sesja",
  "uprawnień",
  "zaproszenie",
  "klucz",
  "pliku",
];
const POLISH_WORD = new RegExp(
  `(?<![\\p{L}])(?:${POLISH_WORDS.join("|")})(?![\\p{L}])`,
  "iu",
);
const LEGACY_KEYS = new Set([
  "failureMessage",
  "deniedMessage",
  "invalidInputMessage",
  "translateResult",
]);

interface Violation {
  file: string;
  rule: 1 | 2 | 3 | 4 | 5;
  text: string;
}

function isStringLike(node: ts.Node): boolean {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node)
  );
}

function literalTexts(node: ts.Node): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text];
  }
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) {
    return [node.text];
  }
  if (ts.isTemplateTail(node)) {
    return [node.text];
  }
  return [];
}

function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
    return name.text;
  }
  return null;
}

function findViolationsInSource(file: string, source: string): Violation[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const violations: Violation[] = [];

  function visit(node: ts.Node) {
    for (const text of literalTexts(node)) {
      if (POLISH_DIACRITIC.test(text)) {
        violations.push({ file, rule: 1, text });
      }
      if (POLISH_WORD.test(text)) {
        violations.push({ file, rule: 4, text });
      }
    }
    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node.name);
      if (name === "error" && isStringLike(node.initializer)) {
        violations.push({ file, rule: 2, text: node.initializer.getText() });
      }
    }
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "DomainError" &&
      (node.arguments?.length ?? 0) === 1
    ) {
      violations.push({ file, rule: 3, text: node.getText() });
    }
    if (
      (ts.isPropertyAssignment(node) ||
        ts.isShorthandPropertyAssignment(node)) &&
      LEGACY_KEYS.has(
        ts.isPropertyAssignment(node)
          ? (propertyName(node.name) ?? "")
          : node.name.text,
      )
    ) {
      violations.push({ file, rule: 5, text: node.name.getText() });
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

interface StateEntry {
  manifest?: { files?: string[] };
}

function gatoOwnedFeatures(statePath: string): Set<string> {
  const owned = new Set<string>(CORE_MODULE_KEYS);
  if (!fs.existsSync(statePath)) {
    return owned;
  }
  const state = JSON.parse(fs.readFileSync(statePath, "utf8")) as {
    modules?: Record<string, StateEntry>;
  };
  for (const [key, entry] of Object.entries(state.modules ?? {})) {
    owned.add(key);
    for (const file of entry.manifest?.files ?? []) {
      const feature = FEATURE_GLOB.exec(file)?.[1];
      if (feature) {
        owned.add(feature);
      }
    }
  }
  return owned;
}

function commandFilesUnder(
  featuresDir: string,
  ownedFeatures?: ReadonlySet<string>,
): string[] {
  if (!fs.existsSync(featuresDir)) {
    return [];
  }
  return fs
    .readdirSync(featuresDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        (!ownedFeatures || ownedFeatures.has(entry.name)),
    )
    .flatMap((entry) => {
      const commandsDir = path.join(
        featuresDir,
        entry.name,
        "services",
        "commands",
      );
      if (!fs.existsSync(commandsDir)) {
        return [];
      }
      return fs
        .readdirSync(commandsDir, { withFileTypes: true })
        .filter(
          (file) =>
            file.isFile() &&
            file.name.endsWith(".ts") &&
            !/\.(test|spec)\.ts$/.test(file.name),
        )
        .map((file) => path.join(commandsDir, file.name));
    })
    .sort();
}

function findCommandViolations(
  featuresDir: string,
  ownedFeatures?: ReadonlySet<string>,
): Violation[] {
  return commandFilesUnder(featuresDir, ownedFeatures).flatMap((file) =>
    findViolationsInSource(
      path.relative(featuresDir, file),
      fs.readFileSync(file, "utf8"),
    ),
  );
}

function errorKeys(messagesFile: string): string[] {
  if (!fs.existsSync(messagesFile)) {
    return [];
  }
  const messages = JSON.parse(fs.readFileSync(messagesFile, "utf8")) as {
    errors?: Record<string, unknown>;
    core?: { errors?: Record<string, unknown> };
  };
  return [
    ...Object.keys(messages.errors ?? {}).map((key) => `errors.${key}`),
    ...Object.keys(messages.core?.errors ?? {}).map(
      (key) => `core.errors.${key}`,
    ),
  ];
}

interface ParityGap {
  dir: string;
  key: string;
  missingIn: string;
}

function localesWithFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const locale = entry.isFile() ? LOCALE_FILE.exec(entry.name)?.[1] : null;
      return locale ? [locale] : [];
    })
    .sort();
}

function findCodeParityGaps(
  messageDirs: string[],
  locales: readonly string[],
): ParityGap[] {
  return messageDirs.flatMap((dir) => {
    const compared = [...new Set([...locales, ...localesWithFiles(dir)])];
    const keysByLocale = compared.map(
      (locale) =>
        [locale, errorKeys(path.join(dir, `${locale}.json`))] as const,
    );
    const allKeys = [...new Set(keysByLocale.flatMap(([, keys]) => keys))];
    return keysByLocale.flatMap(([locale, keys]) =>
      allKeys
        .filter((key) => !keys.includes(key))
        .map((key) => ({ dir, key, missingIn: locale })),
    );
  });
}

function realMessageDirs(): string[] {
  const featureDirs = fs.existsSync(featuresRoot)
    ? fs
        .readdirSync(featuresRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(featuresRoot, entry.name, "i18n"))
    : [];
  return [appMessagesRoot, ...featureDirs];
}

describe("command error guard on fixture command files", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "command-errors-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeCommand(name: string, content: string) {
    const commands = path.join(dir, "demo", "services", "commands");
    fs.mkdirSync(commands, { recursive: true });
    fs.writeFileSync(path.join(commands, name), content);
  }

  function rulesFor(content: string): number[] {
    writeCommand("fixture-command.ts", content);
    return [
      ...new Set(findCommandViolations(dir).map((violation) => violation.rule)),
    ].sort();
  }

  it("flags a Polish literal as the value of error:", () => {
    expect(rulesFor(`export const a = { error: "Nie udało się" };`)).toContain(
      2,
    );
  });

  it("flags a Polish literal with a diacritic", () => {
    expect(rulesFor(`export const a = { error: "Nie udało się" };`)).toContain(
      1,
    );
  });

  it("flags a failure result with text that has no diacritic through rules 2 and 4", () => {
    expect(
      rulesFor(
        `export const a = () => { return { success: false, error: "Nie znaleziono pliku" }; };`,
      ),
    ).toEqual([2, 4]);
  });

  it("flags a Polish word in a literal outside an error: property through rule 4", () => {
    expect(rulesFor(`export const x = "Nie znaleziono pliku";`)).toEqual([4]);
  });

  it("flags a template literal with a Polish word", () => {
    expect(rulesFor("export const x = `Brak ${1}`;")).toEqual([4]);
  });

  it("flags a word from the list in any letter case", () => {
    expect(rulesFor(`export const x = "SESJA wygasła";`)).toContain(4);
    expect(rulesFor(`export const x = "podaj hasło";`)).toContain(4);
  });

  it("does not flag English words that merely contain a listed word", () => {
    expect(
      rulesFor(`export const x = "nieces and kluczy-less anti-brakes";`),
    ).toEqual([]);
  });

  it("flags a one-argument DomainError", () => {
    expect(
      rulesFor(
        `export const a = () => { throw new DomainError("Brak dostępu"); };`,
      ),
    ).toContain(3);
  });

  it("flags a one-argument DomainError even with an English message", () => {
    expect(
      rulesFor(
        `export const a = () => { throw new DomainError("Forbidden"); };`,
      ),
    ).toEqual([3]);
  });

  it("allows a DomainError with a second argument", () => {
    expect(
      rulesFor(
        `export const a = () => { throw new DomainError("users.self", { code: "users.self" }); };`,
      ),
    ).toEqual([]);
  });

  it("flags a file whose only diacritic is ł", () => {
    expect(rulesFor(`export const x = "Pełne";`)).toEqual([1]);
  });

  it("flags a file whose only diacritic is ż", () => {
    expect(rulesFor(`export const x = "Może";`)).toEqual([1]);
  });

  it.each([
    "ą",
    "ć",
    "ę",
    "ń",
    "ó",
    "ś",
    "ź",
    "Ą",
    "Ć",
    "Ę",
    "Ł",
    "Ń",
    "Ó",
    "Ś",
    "Ź",
    "Ż",
  ])("flags the diacritic %s", (letter) => {
    expect(rulesFor(`export const x = "a${letter}b";`)).toEqual([1]);
  });

  it.each([
    "nie",
    "brak",
    "podaj",
    "zaloguj",
    "sesja",
    "uprawnień",
    "zaproszenie",
    "klucz",
    "pliku",
  ])("flags the word %s", (word) => {
    expect(rulesFor(`export const x = "xx ${word} yy";`)).toContain(4);
  });

  it("flags each legacy message key in a command definition", () => {
    for (const key of [
      "failureMessage",
      "deniedMessage",
      "invalidInputMessage",
      "translateResult",
    ]) {
      expect(rulesFor(`export const c = { ${key}: other };`)).toEqual([5]);
    }
  });

  it("passes a command that reports a failureCode", () => {
    expect(
      rulesFor(
        `export const c = defineCommand({ failureCode: "users.ban-failed" });`,
      ),
    ).toEqual([]);
  });

  it("passes a failure built from a code", () => {
    expect(rulesFor(`export const a = () => failure("users.self");`)).toEqual(
      [],
    );
  });

  it("does not scan test files or nested directories", () => {
    const commands = path.join(dir, "demo", "services", "commands");
    fs.mkdirSync(path.join(commands, "__tests__"), { recursive: true });
    fs.writeFileSync(
      path.join(commands, "__tests__", "a.test.ts"),
      `export const x = "Nie udało się";`,
    );
    fs.writeFileSync(
      path.join(commands, "a.test.ts"),
      `export const x = "Nie udało się";`,
    );
    expect(findCommandViolations(dir)).toEqual([]);
  });

  it("does not scan files outside services/commands", () => {
    const other = path.join(dir, "demo", "services", "queries");
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, "q.ts"), `export const x = "Nie";`);
    expect(findCommandViolations(dir)).toEqual([]);
  });

  it("reports the file with the offending command", () => {
    writeCommand("ban.ts", `export const x = "Pełne";`);
    writeCommand("ok.ts", `export const y = "users.self";`);
    expect(findCommandViolations(dir).map((v) => v.file)).toEqual([
      path.join("demo", "services", "commands", "ban.ts"),
    ]);
  });
});

describe("command error guard scope from .gato/state.json", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "command-scope-"));
    const commands = path.join(dir, "src/features/invoices/services/commands");
    fs.mkdirSync(commands, { recursive: true });
    fs.writeFileSync(
      path.join(commands, "create.ts"),
      `export const a = { error: "Nie udało się" };`,
    );
    fs.mkdirSync(path.join(dir, ".gato"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function scan(state: unknown): Violation[] {
    const statePath = path.join(dir, ".gato/state.json");
    fs.writeFileSync(statePath, JSON.stringify(state));
    return findCommandViolations(
      path.join(dir, "src/features"),
      gatoOwnedFeatures(statePath),
    );
  }

  const entry = { manifest: { files: ["src/features/invoices/**"] } };

  it("does not flag a command file of a feature listed under projectModules", () => {
    expect(scan({ modules: {}, projectModules: { invoices: entry } })).toEqual(
      [],
    );
  });

  it("flags the same command file when the feature is listed under modules", () => {
    expect(
      scan({ modules: { invoices: entry }, projectModules: {} }).length,
    ).toBeGreaterThan(0);
  });

  it("flags the file when a module owns the feature only through its files entries", () => {
    expect(
      scan({
        modules: { billing: entry },
        projectModules: {},
      }).map((violation) => violation.rule),
    ).toEqual([2, 1, 4]);
  });

  it("does not flag an unlisted feature", () => {
    expect(scan({})).toEqual([]);
  });

  it("flags a core feature without any state entry", () => {
    const commands = path.join(dir, "src/features/users/services/commands");
    fs.mkdirSync(commands, { recursive: true });
    fs.writeFileSync(
      path.join(commands, "ban.ts"),
      `export const x = "Pełne";`,
    );
    expect(scan({}).map((violation) => violation.file)).toEqual([
      path.join("users", "services", "commands", "ban.ts"),
    ]);
  });
});

describe("code parity between the locale files of a message directory", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "command-codes-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeLocales(pl: unknown, en: unknown) {
    fs.writeFileSync(path.join(dir, "pl.json"), JSON.stringify(pl));
    fs.writeFileSync(path.join(dir, "en.json"), JSON.stringify(en));
  }

  it("fails a code present in pl.json and absent from en.json", () => {
    writeLocales({ errors: { "ban-failed": "Nie udało się" } }, { errors: {} });
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([
      { dir, key: "errors.ban-failed", missingIn: "en" },
    ]);
  });

  it("fails a code present in en.json and absent from pl.json", () => {
    writeLocales({ errors: {} }, { errors: { "ban-failed": "Failed" } });
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([
      { dir, key: "errors.ban-failed", missingIn: "pl" },
    ]);
  });

  it("passes a code present in both", () => {
    writeLocales(
      { errors: { "ban-failed": "Nie udało się" } },
      { errors: { "ban-failed": "Failed" } },
    );
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([]);
  });

  it("checks the core.errors namespace", () => {
    writeLocales(
      { core: { errors: { denied: "Brak uprawnień" } } },
      { core: { errors: {} } },
    );
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([
      { dir, key: "core.errors.denied", missingIn: "en" },
    ]);
  });

  it("ignores a directory without an errors namespace", () => {
    writeLocales({ title: "x" }, { title: "y" });
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([]);
  });

  function writeLocale(locale: string, messages: unknown) {
    fs.writeFileSync(
      path.join(dir, `${locale}.json`),
      JSON.stringify(messages),
    );
  }

  it("passes a directory with only en.json when the project's locales are en", () => {
    writeLocale("en", { errors: { "create-note-failed": "Failed" } });
    expect(findCodeParityGaps([dir], ["en"])).toEqual([]);
  });

  it("fails a directory with only en.json when the project's locales are pl and en", () => {
    writeLocale("en", { errors: { "create-note-failed": "Failed" } });
    expect(findCodeParityGaps([dir], ["pl", "en"])).toEqual([
      { dir, key: "errors.create-note-failed", missingIn: "pl" },
    ]);
  });

  it("fails a missing file of any project locale, not only pl", () => {
    writeLocale("en", { errors: { "create-note-failed": "Failed" } });
    expect(findCodeParityGaps([dir], ["en", "de"])).toEqual([
      { dir, key: "errors.create-note-failed", missingIn: "de" },
    ]);
  });

  it("fails a code that one project locale file lacks among three", () => {
    writeLocale("en", { errors: { a: "A", b: "B" } });
    writeLocale("de", { errors: { a: "A", b: "B" } });
    writeLocale("fr", { errors: { a: "A" } });
    expect(findCodeParityGaps([dir], ["en", "de", "fr"])).toEqual([
      { dir, key: "errors.b", missingIn: "fr" },
    ]);
  });

  it("still compares a pl.json that is present when pl is not a project locale", () => {
    writeLocales(
      { errors: { "ban-failed": "Nie udało się" } },
      { errors: { denied: "Denied" } },
    );
    expect(findCodeParityGaps([dir], ["en"])).toEqual([
      { dir, key: "errors.ban-failed", missingIn: "en" },
      { dir, key: "errors.denied", missingIn: "pl" },
    ]);
  });

  it("passes a present pl.json in sync with en.json when the project's locales are en", () => {
    writeLocales(
      { errors: { "ban-failed": "Nie udało się" } },
      { errors: { "ban-failed": "Failed" } },
    );
    expect(findCodeParityGaps([dir], ["en"])).toEqual([]);
  });

  it("ignores JSON files that are not named after a locale", () => {
    writeLocale("en", { errors: { a: "A" } });
    fs.writeFileSync(
      path.join(dir, "catalogue.json"),
      JSON.stringify({ errors: { b: "B" } }),
    );
    expect(findCodeParityGaps([dir], ["en"])).toEqual([]);
  });

  it("reports nothing for a missing directory with no locale files", () => {
    expect(
      findCodeParityGaps([path.join(dir, "missing")], ["pl", "en"]),
    ).toEqual([]);
  });
});

describe("the repository", () => {
  it("keeps the allowlist empty", () => {
    expect(ALLOWLIST).toEqual([]);
  });

  it("has no hard-coded text in any command file", () => {
    expect(
      findCommandViolations(featuresRoot, gatoOwnedFeatures(stateFile)),
    ).toEqual([]);
  });

  it("scans at least one command file", () => {
    expect(
      commandFilesUnder(featuresRoot, gatoOwnedFeatures(stateFile)).length,
    ).toBeGreaterThan(0);
  });

  it("has the same error codes in every locale file of the project everywhere", () => {
    expect(
      findCodeParityGaps(realMessageDirs(), projectLocales(repoRoot).locales),
    ).toEqual([]);
  });
});
