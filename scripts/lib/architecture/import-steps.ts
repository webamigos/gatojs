import { resolvedPath, specifiersOf } from "./import-specifiers";
import { isScannedSourceFile, parse } from "./module-entry-points";
import { listFiles, readRepoFile } from "./repo-files";
import { valueImports, WHOLE_MODULE } from "./source-imports";

const SCANNED_DIRECTORIES = ["src", "scripts"];
const CLIENT_MODULE = "src/shared/lib/prisma";
const DEFINE_MODULE = "src/shared/lib/import/define-import";
const STEP_FUNCTIONS = ["defineImport", "defineImportStep", WHOLE_MODULE];

function definesStep(file: string, source: string): boolean {
  return parse(file, source)
    .statements.flatMap((statement) => valueImports(file, statement))
    .some(
      ([, { modulePath, name }]) =>
        modulePath === DEFINE_MODULE && STEP_FUNCTIONS.includes(name),
    );
}

function importsClient(file: string, source: string): boolean {
  return specifiersOf(file, source).some(
    (specifier) => resolvedPath(file, specifier) === CLIENT_MODULE,
  );
}

function isViolation(root: string, file: string): boolean {
  const source = readRepoFile(root, file);
  return importsClient(file, source) && definesStep(file, source);
}

export function findImportStepViolations(root: string): string[] {
  return SCANNED_DIRECTORIES.flatMap((directory) =>
    listFiles(root, directory, isScannedSourceFile),
  )
    .filter((file) => isViolation(root, file))
    .map(
      (file) =>
        `${file} defines an import or a step of one and imports @/shared/lib/prisma. A step writes only through its tx: any other write survives the rollback of a dry run.`,
    );
}
