import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const SOURCE_FILE = /\.tsx?$/;

export function readSourceMap(
  root: string,
  directories: readonly string[],
): Map<string, string> {
  return new Map(
    directories
      .flatMap((directory) =>
        listFiles(root, directory, (file) => SOURCE_FILE.test(file)),
      )
      .map((file) => [file, readRepoFile(root, file)]),
  );
}
