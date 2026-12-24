import { listTrackedFiles } from "./legacy-names";

export interface TextFile {
  path: string;
  content: string;
}

interface AllowedLine {
  path: string;
  line: string;
}

interface Word {
  text: string;
  line: number;
}

interface Flags {
  downloads: boolean;
  packages: string[];
  rest: Word[];
}

interface NpxCall {
  line: number;
  canDownloadGato: boolean;
  runsGato: boolean;
  subcommand: string | undefined;
}

const THIS_FILE = "scripts/gato/npx-gato.ts";

const HISTORICAL_DIRECTORIES = [
  "docs/plans/",
  "docs/specs/",
  "docs/adrs/",
  "docs/notes/",
  "docs/lessons/",
];

const FILES_NAMING_NPX_GATO_CREATE = [
  THIS_FILE,
  "scripts/gato/__tests__/npx-gato.test.ts",
  "packages/gato-cli/src/__tests__/cli.test.ts",
];

const EXECUTABLE_PATHS: RegExp[] = [
  /(?:^|\/)package\.json$/,
  /^gato\/modules\/[^/]+\.json$/,
  /^\.github\/workflows\/[^/]+\.ya?ml$/,
  /^ci\/[^/]+\.ya?ml$/,
  /^\.husky\//,
  /^\.claude\/hooks\//,
  /\.[cm]?js$/,
  /^\.claude\/settings\.json$/,
  /(?:^|\/)(?:[^/]+\.)?Dockerfile$/,
  /^docker\//,
  /(?:^|\/)docker-compose[^/]*\.ya?ml$/,
  /^\.lintstagedrc\.json$/,
  /\.sh$/,
  /^scripts\/(?!lib\/).*\.ts$/,
];

const NOT_EXECUTABLE_PATHS: RegExp[] = [
  /^\.gato\/bin\//,
  /(?:^|\/)__tests__\//,
  /\.test\.(?:ts|[cm]?js)$/,
  /\.md$/,
];

const LONG_FORM = "npm run gato --";

export const LONG_FORM_ALLOWED: AllowedLine[] = [
  {
    path: "README.md",
    line: "`npx gato <command>` runs the project's gato-cli; `npm run gato -- <command>` does the same without `node_modules`.",
  },
  {
    path: "packages/gato-cli/README.md",
    line: '`npm run gato -- create` writes `"gato-cli": "*"` instead, because the checkout\'s version may not be on npm yet.',
  },
];

const SHELL_AND_QUOTE_CHARACTERS = /[\s"'`,;|&()[\]{}<>\\*]+/;
const GATO_PACKAGE = /^gato(?:@.*)?$/;
const NEVER_DOWNLOADS = new Set(["--no", "--no-install"]);
const PACKAGE_FLAGS = new Set(["-p", "--package"]);
const FLAGS_WITH_VALUE = new Set([
  "-w",
  "--workspace",
  "-C",
  "--prefix",
  "--cache",
  "--loglevel",
  "--registry",
  "--userconfig",
]);
const NPX = /(?:^|\/)npx(?:\.cmd)?$/;
const NPM = /(?:^|\/)npm(?:\.cmd)?$/;
const NPM_EXEC = /^(?:exec|x)$/;

function wordsOf(content: string): Word[] {
  return content.split("\n").flatMap((text, line) =>
    text
      .split(SHELL_AND_QUOTE_CHARACTERS)
      .filter(Boolean)
      .map((word) => ({ text: word, line })),
  );
}

function readFlags(words: Word[]): Flags {
  const packages: string[] = [];
  let downloads = true;
  let index = 0;
  for (; words[index]?.text.startsWith("-"); index += 1) {
    const [flag = "", value] = words[index]!.text.split("=", 2);
    if (NEVER_DOWNLOADS.has(flag)) {
      downloads = false;
    } else if (PACKAGE_FLAGS.has(flag)) {
      packages.push(value ?? words[(index += 1)]?.text ?? "");
    } else if (FLAGS_WITH_VALUE.has(flag) && value === undefined) {
      index += 1;
    }
  }
  return { downloads, packages, rest: words.slice(index) };
}

function readNpxCall(line: number, words: Word[]): NpxCall {
  const { downloads, packages, rest } = readFlags(words);
  const command = rest[0]?.text ?? "";
  const fetched = packages.length > 0 ? packages : [command];
  const fetchesGato = fetched.some((name) => GATO_PACKAGE.test(name));
  return {
    line,
    canDownloadGato: downloads && fetchesGato,
    runsGato: fetchesGato && GATO_PACKAGE.test(command),
    subcommand: readFlags(rest.slice(1)).rest[0]?.text,
  };
}

function withoutExec(words: Word[]): Word[] | null {
  const execIndex = words.length - readFlags(words).rest.length;
  return NPM_EXEC.test(words[execIndex]?.text ?? "")
    ? words.toSpliced(execIndex, 1)
    : null;
}

function npxCalls(content: string): NpxCall[] {
  const words = wordsOf(content);
  return words.flatMap(({ text, line }, index) => {
    if (NPX.test(text)) {
      return [readNpxCall(line, words.slice(index + 1))];
    }
    const npxWords = NPM.test(text)
      ? withoutExec(words.slice(index + 1))
      : null;
    return npxWords === null ? [] : [readNpxCall(line, npxWords)];
  });
}

function reportLines(
  files: TextFile[],
  isViolation: (line: string, index: number, file: TextFile) => boolean,
): string[] {
  return files.flatMap((file) =>
    file.content
      .split("\n")
      .flatMap((line, index) =>
        isViolation(line, index, file)
          ? [`${file.path}:${index + 1}: ${line.trim()}`]
          : [],
      ),
  );
}

function reportCalls(
  files: TextFile[],
  isViolation: (call: NpxCall) => boolean,
): string[] {
  return files.flatMap((file) => {
    const lines = new Set(
      npxCalls(file.content)
        .filter(isViolation)
        .map((call) => call.line),
    );
    return reportLines([file], (_line, index) => lines.has(index));
  });
}

function isHistorical(filePath: string): boolean {
  return HISTORICAL_DIRECTORIES.some((directory) =>
    filePath.startsWith(directory),
  );
}

export function findUnsafeNpxGato(files: TextFile[]): string[] {
  return reportCalls(files, (call) => call.canDownloadGato);
}

export function findNpxGatoCreate(files: TextFile[]): string[] {
  const checked = files.filter(
    (file) =>
      !isHistorical(file.path) &&
      !FILES_NAMING_NPX_GATO_CREATE.includes(file.path),
  );
  return reportCalls(
    checked,
    (call) => call.runsGato && /^create(?![\w-])/.test(call.subcommand ?? ""),
  );
}

export function findLongForm(files: TextFile[]): string[] {
  return reportLines(
    files,
    (line, _index, file) =>
      line.includes(LONG_FORM) &&
      !LONG_FORM_ALLOWED.some(
        (allowed) => allowed.path === file.path && allowed.line === line.trim(),
      ),
  );
}

export function trackedTextFiles(root: string): TextFile[] {
  return listTrackedFiles(root);
}

export function executableFiles(root: string): TextFile[] {
  return trackedTextFiles(root).filter(
    (file) =>
      file.path !== THIS_FILE &&
      !NOT_EXECUTABLE_PATHS.some((pattern) => pattern.test(file.path)) &&
      EXECUTABLE_PATHS.some((pattern) => pattern.test(file.path)),
  );
}

export function readableFiles(root: string): TextFile[] {
  return trackedTextFiles(root).filter(
    (file) =>
      file.path.endsWith(".md") &&
      !isHistorical(file.path) &&
      !file.path.includes("__tests__/"),
  );
}
