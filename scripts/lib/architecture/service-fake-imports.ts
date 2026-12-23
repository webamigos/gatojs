import { resolvedPath, specifiersOf } from "./import-specifiers";
import { listFiles, readRepoFile } from "./repo-files";

const CLIENT_DIRECTORY = "src/shared/lib/external-services/";
const FAKE = `${CLIENT_DIRECTORY}testing`;
const TRANSPORT_OVERRIDE = `${CLIENT_DIRECTORY}transport-override`;
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /(^|\/)__tests__\/|\.test\.tsx?$/;

function importsTheFake(root: string, file: string): boolean {
  const targets = specifiersOf(file, readRepoFile(root, file)).map(
    (specifier) => resolvedPath(file, specifier),
  );

  return (
    targets.includes(FAKE) ||
    (targets.includes(TRANSPORT_OVERRIDE) && !file.startsWith(CLIENT_DIRECTORY))
  );
}

export function findServiceFakeViolations(root: string): string[] {
  return listFiles(
    root,
    "src",
    (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file),
  )
    .filter((file) => importsTheFake(root, file))
    .map(
      (file) =>
        `${file} imports the fake of external services; only tests may use it`,
    );
}
