export type PullRequest = { number: number; closingIssues: number[] };
export type ModuleVersion = { version: string; requiresCore?: string };
export type ReleaseInput = {
  version: string;
  repository: string;
  currentBody: string;
  pulls: PullRequest[];
  modulesBefore: Record<string, ModuleVersion>;
  modulesAfter: Record<string, ModuleVersion>;
  packagesBefore: Record<string, string>;
  packagesAfter: Record<string, string>;
};

export const GENERATED_MARKER = "<!-- gato:release-body -->";
export const RELEASE_NOTES_URL = "https://docs.gatojs.com/release-notes";

const RELEASE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const REFERENCE = String.raw`(?:\[#\d+\]\([^)\s]*\)|#\d+)`;
const CLOSES_LIST = new RegExp(`, closes ${REFERENCE}(?: ${REFERENCE})*`, "g");
const TRAILING_PULL_NUMBER = /\(#(\d+)\)\s*$/;

function byName(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function coreFirst(left: string, right: string): number {
  if (left === "core" || right === "core") {
    return Number(right === "core") - Number(left === "core");
  }
  return byName(left, right);
}

function coreRange(range: string): string {
  return range.replace(/>=\s*/g, "≥ ");
}

function withoutClosesLists(text: string): string {
  let current = text;
  let previous = "";
  while (current !== previous) {
    previous = current;
    current = current.replace(CLOSES_LIST, "");
  }
  return current;
}

function closesList(repository: string, issues: number[]): string {
  const sorted = [...new Set(issues)].sort((left, right) => left - right);
  const links = sorted.map(
    (issue) => `[#${issue}](https://github.com/${repository}/issues/${issue})`,
  );
  return `, closes ${links.join(" ")}`;
}

function withRealCloses(
  text: string,
  repository: string,
  pulls: PullRequest[],
): string {
  const closing = pulls.filter((pull) => pull.closingIssues.length > 0);
  if (closing.length === 0) {
    return text;
  }
  return text
    .split("\n")
    .map((line) =>
      closing.reduce(
        (result, pull) =>
          line.includes(`[#${pull.number}](`)
            ? result + closesList(repository, pull.closingIssues)
            : result,
        line,
      ),
    )
    .join("\n");
}

export function releaseNotesUrl(version: string): string {
  const match = RELEASE_VERSION.exec(version);
  if (!match) {
    throw new Error(`Not a release version: "${version}"`);
  }
  const [, major, minor, patch] = match;
  return `${RELEASE_NOTES_URL}#gatojs-${major}-${minor}-${patch}`;
}

export function moduleVersionLines(
  before: Record<string, ModuleVersion>,
  after: Record<string, ModuleVersion>,
): string[] {
  return Object.entries(after)
    .filter(([name, manifest]) => before[name]?.version !== manifest.version)
    .sort(([left], [right]) => coreFirst(left, right))
    .map(([name, { version, requiresCore }]) => {
      const requirement = requiresCore
        ? ` (requires core ${coreRange(requiresCore)})`
        : "";
      return `${name} ${version}${requirement}`;
    });
}

export function packageVersionLines(
  before: Record<string, string>,
  after: Record<string, string>,
): string[] {
  return Object.entries(after)
    .filter(([name, version]) => before[name] !== version)
    .sort(([left], [right]) => byName(left, right))
    .map(([name, version]) => `${name} ${version}`);
}

export function pullNumbersFromSubjects(subjects: string[]): number[] {
  const numbers = subjects.flatMap((subject) => {
    const match = TRAILING_PULL_NUMBER.exec(subject);
    return match ? [Number(match[1])] : [];
  });
  return [...new Set(numbers)].sort((left, right) => left - right);
}

export function renderReleaseBody(input: ReleaseInput): string {
  const notesUrl = releaseNotesUrl(input.version);
  const markerAt = input.currentBody.indexOf(GENERATED_MARKER);
  const semanticPart =
    markerAt === -1 ? input.currentBody : input.currentBody.slice(0, markerAt);
  const list = withRealCloses(
    withoutClosesLists(semanticPart).trimEnd(),
    input.repository,
    input.pulls,
  );
  const items = [
    ...moduleVersionLines(input.modulesBefore, input.modulesAfter),
    ...packageVersionLines(input.packagesBefore, input.packagesAfter),
  ];
  const sections = [
    GENERATED_MARKER,
    ...(items.length > 0 ? [`Modules: ${items.join(", ")}`] : []),
    `Release notes: ${notesUrl}`,
  ];
  const generated = `${sections.join("\n\n")}\n`;
  return list === "" ? generated : `${list}\n\n${generated}`;
}
