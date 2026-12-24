import { listTrackedFiles } from "./legacy-names";

export interface TextFile {
  path: string;
  content: string;
}

interface AllowedLine {
  path: string;
  line: string;
}

interface NpxCall {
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
  /^\.claude\/settings\.json$/,
  /(?:^|\/)(?:[^/]+\.)?Dockerfile$/,
  /^docker\//,
  /(?:^|\/)docker-compose[^/]*\.ya?ml$/,
  /^\.lintstagedrc\.json$/,
  /\.sh$/,
  /^scripts\/(?!lib\/)(?!.*(?:__tests__\/|\.test\.)).*\.(?:ts|mjs)$/,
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
const FLAGS_WITH_VALUE = new Set(["-w", "--workspace", "--prefix"]);

function readNpxCall(words: string[]): NpxCall {
  const packages: string[] = [];
  let downloads = true;
  let index = 0;
  for (; words[index]?.startsWith("-"); index += 1) {
    const [flag = "", value] = words[index]!.split("=", 2);
    if (NEVER_DOWNLOADS.has(flag)) {
      downloads = false;
    } else if (PACKAGE_FLAGS.has(flag)) {
      packages.push(value ?? words[(index += 1)] ?? "");
    } else if (FLAGS_WITH_VALUE.has(flag) && value === undefined) {
      index += 1;
    }
  }
  const command = words[index] ?? "";
  const fetched = packages.length > 0 ? packages : [command];
  const fetchesGato = fetched.some((name) => GATO_PACKAGE.test(name));
  return {
    canDownloadGato: downloads && fetchesGato,
    runsGato: fetchesGato && GATO_PACKAGE.test(command),
    subcommand: words[index + 1],
  };
}

function npxCalls(line: string): NpxCall[] {
  const words = line.split(SHELL_AND_QUOTE_CHARACTERS).filter(Boolean);
  return words.flatMap((word, index) => {
    if (word === "npx") {
      return [readNpxCall(words.slice(index + 1))];
    }
    if (word === "npm" && ["exec", "x"].includes(words[index + 1] ?? "")) {
      return [readNpxCall(words.slice(index + 2))];
    }
    return [];
  });
}

function reportLines(
  files: TextFile[],
  isViolation: (line: string, file: TextFile) => boolean,
): string[] {
  return files.flatMap((file) =>
    file.content
      .split("\n")
      .flatMap((line, index) =>
        isViolation(line, file)
          ? [`${file.path}:${index + 1}: ${line.trim()}`]
          : [],
      ),
  );
}

function isHistorical(filePath: string): boolean {
  return HISTORICAL_DIRECTORIES.some((directory) =>
    filePath.startsWith(directory),
  );
}

export function findUnsafeNpxGato(files: TextFile[]): string[] {
  return reportLines(files, (line) =>
    npxCalls(line).some((call) => call.canDownloadGato),
  );
}

export function findNpxGatoCreate(files: TextFile[]): string[] {
  const checked = files.filter(
    (file) =>
      !isHistorical(file.path) &&
      !FILES_NAMING_NPX_GATO_CREATE.includes(file.path),
  );
  return reportLines(checked, (line) =>
    npxCalls(line).some(
      (call) => call.runsGato && /^create(?![\w-])/.test(call.subcommand ?? ""),
    ),
  );
}

export function findLongForm(files: TextFile[]): string[] {
  return reportLines(
    files,
    (line, file) =>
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
      !file.path.endsWith(".md") &&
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
