import fs from "node:fs";
import path from "node:path";

const CLIENT_MARKER = "__GATO_DEVTOOLS_CLIENT__";
const STUB_MARKER = "__GATO_DEVTOOLS_STUB__";
const CLIENT_SOURCE_DIRECTORY = "src/features/devtools/client/";
const STUB_SOURCE = "src/features/devtools/client/stub.tsx";
const SCANNED_DIRECTORIES = ["static", "server"];
const NO_MARKER_PROBLEM =
  "devtools check found no stub marker; refusing to report a clean build";

type CheckResult = { ok: boolean; problems: string[] };

function filesUnder(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function leakedSourcesOf(mapContent: string): string[] {
  const parsed = JSON.parse(mapContent) as { sources?: unknown[] };
  return (
    parsed.sources?.filter(
      (source): source is string =>
        typeof source === "string" &&
        source.includes(CLIENT_SOURCE_DIRECTORY) &&
        !source.endsWith(STUB_SOURCE),
    ) ?? []
  );
}

function leakedSourcesOrUnreadable(mapContent: string): string[] | null {
  try {
    return leakedSourcesOf(mapContent);
  } catch {
    return null;
  }
}

export function checkDevtoolsStripped(buildDir: string): CheckResult {
  const nextDir = path.join(buildDir, ".next");
  if (!fs.existsSync(nextDir)) {
    return { ok: false, problems: [".next not found; run next build first"] };
  }
  const problems: string[] = [];
  let stubFound = false;
  const scannedFiles = SCANNED_DIRECTORIES.map((name) =>
    path.join(nextDir, name),
  )
    .filter((directory) => fs.existsSync(directory))
    .flatMap(filesUnder);
  for (const file of scannedFiles) {
    const isMap = file.endsWith(".map");
    if (!isMap && !file.endsWith(".js")) {
      continue;
    }
    const content = fs.readFileSync(file);
    const relative = path.relative(buildDir, file).split(path.sep).join("/");
    const hasClientMarker = content.includes(CLIENT_MARKER);
    if (isMap) {
      if (hasClientMarker) {
        problems.push(`${relative}: contains ${CLIENT_MARKER}`);
      } else {
        const leaked = leakedSourcesOrUnreadable(content.toString());
        if (leaked === null) {
          problems.push(`${relative}: unreadable source map`);
        } else {
          problems.push(
            ...leaked.map((source) => `${relative}: lists ${source}`),
          );
        }
      }
    } else if (hasClientMarker) {
      problems.push(`${relative}: contains ${CLIENT_MARKER}`);
    }
    stubFound ||= !isMap && content.includes(STUB_MARKER);
  }
  if (!stubFound) {
    problems.push(NO_MARKER_PROBLEM);
  }
  return { ok: problems.length === 0, problems };
}
