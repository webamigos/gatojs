import { resolvedPath, specifiersOf } from "./import-specifiers";
import { listFiles, readRepoFile } from "./repo-files";

const OUTBOUND_DIRECTORY = "src/shared/lib/outbound/";
const CLIENT_DIRECTORY = "src/shared/lib/external-services/";
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /(^|\/)__tests__\/|\.test\.tsx?$/;
const GUIDANCE = "only src/shared/lib/external-services may use it";

interface RestrictedFile {
  target: string;
  description: string;
  allowedDirectories: readonly string[];
}

const RESTRICTED_FILES: readonly RestrictedFile[] = [
  {
    target: `${OUTBOUND_DIRECTORY}operator-policy`,
    description: "the operator network policy",
    allowedDirectories: [CLIENT_DIRECTORY],
  },
  {
    target: `${OUTBOUND_DIRECTORY}transport`,
    description: "the outbound transport",
    allowedDirectories: [CLIENT_DIRECTORY, OUTBOUND_DIRECTORY],
  },
];

function violationsOf(root: string, file: string): string[] {
  const targets = specifiersOf(file, readRepoFile(root, file)).map(
    (specifier) => resolvedPath(file, specifier),
  );
  return RESTRICTED_FILES.filter(
    ({ target, allowedDirectories }) =>
      targets.includes(target) &&
      !allowedDirectories.some((directory) => file.startsWith(directory)),
  ).map(({ description }) => `${file} imports ${description}; ${GUIDANCE}`);
}

export function findOperatorPolicyViolations(root: string): string[] {
  return listFiles(
    root,
    "src",
    (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file),
  ).flatMap((file) => violationsOf(root, file));
}
