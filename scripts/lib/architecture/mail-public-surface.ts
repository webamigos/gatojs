import { resolvedPath, specifiersOf } from "./import-specifiers";
import { listFiles, readRepoFile } from "./repo-files";

const MAIL_DIRECTORY = "src/shared/lib/mail";
const SOURCE_FILE = /\.tsx?$/;
const GENERATED_REGISTRY_PATH = /^src\/[^/]+\.generated\.ts$/;
const TEST_FILE_PATH = /(^|\/)__tests__\//;
// WHY: the worker build reads the React Email path rule, and module attachment sources
// run in the worker, so both are reachable without loading the React-based index.
const PUBLIC_ENTRIES = [
  "index",
  "emails",
  "layout",
  "react-email-paths",
  "attachment-sources",
];
const INTERNAL_EMAIL_PREFIX = "emails/components/";
const DEFINE_EMAIL_ENTRY = "define-email";
const TESTING_ENTRY = "testing";
const GUIDANCE = "import from @/shared/lib/mail";
const TESTING_GUIDANCE = "testing helper in production code";

function insideMailDirectory(target: string): boolean {
  return target.startsWith(`${MAIL_DIRECTORY}/`);
}

function violationFor(file: string, specifier: string): string | null {
  const target = resolvedPath(file, specifier);
  if (
    target === null ||
    !insideMailDirectory(target) ||
    insideMailDirectory(file) ||
    GENERATED_REGISTRY_PATH.test(file)
  ) {
    return null;
  }
  const entry = target.slice(MAIL_DIRECTORY.length + 1);
  if (entry === "" || PUBLIC_ENTRIES.includes(entry)) {
    return null;
  }
  if (entry === DEFINE_EMAIL_ENTRY) {
    return null;
  }
  if (entry === TESTING_ENTRY) {
    return TEST_FILE_PATH.test(file)
      ? null
      : `${file} imports ${specifier}; ${TESTING_GUIDANCE}; ${GUIDANCE}`;
  }
  if (entry.startsWith(INTERNAL_EMAIL_PREFIX)) {
    return `${file} imports ${specifier}; ${GUIDANCE}`;
  }
  if (entry.startsWith("emails/")) {
    return null;
  }
  return `${file} imports ${specifier}; ${GUIDANCE}`;
}

export function findMailSurfaceViolations(root: string): string[] {
  return listFiles(root, "src", (file) => SOURCE_FILE.test(file)).flatMap(
    (file) =>
      specifiersOf(file, readRepoFile(root, file)).flatMap((specifier) => {
        const violation = violationFor(file, specifier);
        return violation === null ? [] : [violation];
      }),
  );
}
