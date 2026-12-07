import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

export interface TrackedFile {
  path: string;
  content: string;
}

interface AllowEntry {
  path: string;
  kind: "directory" | "file";
  reason: string;
}

const LEGACY_PATTERNS: RegExp[] = [
  /npm run (?:--silent )?wa(?![\w-])/,
  /"wa":/,
  /wa:(?:relations|modules|services|ci-integration|workspaces):(?:start|end)/,
  /kit\/kit\.json/,
  /kitOnly/,
  /scripts\/kit\//,
  /\.wa\//,
  /migrate dev --name kit-/,
];

export const ALLOWLIST: AllowEntry[] = [
  { path: "docs/plans", kind: "directory", reason: "historical plans" },
  { path: "docs/adrs", kind: "directory", reason: "historical decisions" },
  { path: "docs/lessons", kind: "directory", reason: "historical lessons" },
  { path: "docs/notes", kind: "directory", reason: "historical notes" },
  { path: "docs/specs", kind: "directory", reason: "historical specs" },
  { path: "docs/lessons.md", kind: "file", reason: "lesson index" },
  {
    path: "kit",
    kind: "directory",
    reason: "compatibility stubs for old CLIs",
  },
  {
    path: ".wa/bin/wa.mjs",
    kind: "file",
    reason: "compatibility stub for old CLIs",
  },
  {
    path: "packages/gato-cli/src/migrate",
    kind: "directory",
    reason: "migrates the .wa/ and kit/ layout, with its tests",
  },
  {
    path: "packages/gato-cli/src/assemble/hash.ts",
    kind: "file",
    reason: "legacy-aware stripRegions",
  },
  {
    path: "gato/release/set-gato-version.mjs",
    kind: "file",
    reason: "writes the kit/kit.json stub",
  },
  {
    path: "scripts/gato/__tests__/compat-stubs.test.ts",
    kind: "file",
    reason: "asserts the compatibility stubs",
  },
  {
    path: "scripts/gato/__tests__/no-legacy-names.test.ts",
    kind: "file",
    reason: "the check's own test names legacy patterns",
  },
  {
    path: "scripts/gato/legacy-names.ts",
    kind: "file",
    reason: "the check's own patterns",
  },
  {
    path: "scripts/gato/ci",
    kind: "directory",
    reason: "CI scripts that run the old CLIs against the stubs",
  },
  {
    path: "packages/gato-cli/src/__tests__/fixtures",
    kind: "directory",
    reason: "fixtures of legacy layouts for the migration and reader tests",
  },
  {
    path: ".claude/hooks/protect-gato-files.test.mjs",
    kind: "file",
    reason: "tests that a legacy .wa/kit.json is ignored",
  },
  {
    path: ".gato/bin/gato.mjs",
    kind: "file",
    reason: "bundle built from the legacy-aware CLI source",
  },
  {
    path: ".prettierignore",
    kind: "file",
    reason: "keeps the kit/kit.json stub out of formatting",
  },
  {
    path: "gato/CLAUDE.md",
    kind: "file",
    reason: "documents the compatibility stubs",
  },
  {
    path: "gato/README.md",
    kind: "file",
    reason: "documents the compatibility stubs",
  },
  {
    path: "gato/gato.json",
    kind: "file",
    reason: "gatoOnly keeps the .wa/ stub out of projects",
  },
  {
    path: "gato/release/__tests__/set-gato-version.test.mjs",
    kind: "file",
    reason: "tests the release script that writes the stub",
  },
  {
    path: "gato/release/release.config.mjs",
    kind: "file",
    reason: "commits the kit/kit.json stub on release",
  },
  {
    path: "packages/create-gato-app/src/__tests__/cli.test.ts",
    kind: "file",
    reason: "tests the wizard against old kit layouts",
  },
  {
    path: "packages/create-gato-app/src/__tests__/kit-fixture.ts",
    kind: "file",
    reason: "fixture of an old kit layout with legacy regions",
  },
  {
    path: "packages/create-gato-app/src/cli.ts",
    kind: "file",
    reason: "reads the kit/kit.json stub to list modules for old sources",
  },
  {
    path: "packages/gato-cli/mutation-gate.json",
    kind: "file",
    reason: "entries that name legacy code paths",
  },
  {
    path: "packages/gato-cli/src/__tests__/bin-source-env.test.ts",
    kind: "file",
    reason: "uses the legacy migration fixture",
  },
  {
    path: "packages/gato-cli/src/__tests__/bin-state-sync.test.ts",
    kind: "file",
    reason: "tests the kit/kit.json stub rewrite",
  },
  {
    path: "packages/gato-cli/src/__tests__/cli.test.ts",
    kind: "file",
    reason: "asserts legacy paths are absent",
  },
  {
    path: "packages/gato-cli/src/assemble/__tests__/hash-layouts.test.ts",
    kind: "file",
    reason: "tests legacy-aware stripRegions",
  },
  {
    path: "packages/gato-cli/src/assemble/__tests__/hash.test.ts",
    kind: "file",
    reason: "tests legacy-aware stripRegions",
  },
  {
    path: "packages/gato-cli/src/assemble/__tests__/package-lock.test.ts",
    kind: "file",
    reason: "fixed input name kitOnly of package-lock",
  },
  {
    path: "packages/gato-cli/src/assemble/package-lock.ts",
    kind: "file",
    reason: "input name kitOnly kept with its locked tests",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/create-layout.test.ts",
    kind: "file",
    reason: "tests creating from legacy layouts",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/gato-source-layout.test.ts",
    kind: "file",
    reason: "tests the legacy source layout",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/state-sync-basics.test.ts",
    kind: "file",
    reason: "tests the stub rewrite",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/state-sync-layout.test.ts",
    kind: "file",
    reason: "tests legacy state layouts",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/state-sync.test.ts",
    kind: "file",
    reason: "tests the stub rewrite",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/update-migration-gaps.test.ts",
    kind: "file",
    reason: "tests the .wa/ migration",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/update-migration-handoff.test.ts",
    kind: "file",
    reason: "tests the .wa/ migration",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/update-migration-rollback.test.ts",
    kind: "file",
    reason: "tests the .wa/ migration",
  },
  {
    path: "packages/gato-cli/src/commands/__tests__/update-migration.test.ts",
    kind: "file",
    reason: "tests the .wa/ migration",
  },
  {
    path: "packages/gato-cli/src/commands/create.ts",
    kind: "file",
    reason: "reads the legacy stub and passes kitOnly to assembly",
  },
  {
    path: "packages/gato-cli/src/commands/state-sync.ts",
    kind: "file",
    reason: "writes the kit/kit.json stub",
  },
  {
    path: "packages/gato-cli/src/generate/__tests__/generate-layout.test.ts",
    kind: "file",
    reason: "tests legacy region layouts",
  },
  {
    path: "packages/gato-cli/src/generate/__tests__/regions-layout.test.ts",
    kind: "file",
    reason: "tests legacy region layouts",
  },
  {
    path: "packages/gato-cli/src/manifest/__tests__/project-layout.test.ts",
    kind: "file",
    reason: "tests the legacy state path",
  },
  {
    path: "packages/gato-cli/src/manifest/state.ts",
    kind: "file",
    reason: "names the legacy .wa/kit.json state path",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/config.test.ts",
    kind: "file",
    reason: "tests the legacy source config reader",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/files.test.ts",
    kind: "file",
    reason: "tests the legacy source layout",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/format.test.ts",
    kind: "file",
    reason: "tests the legacy layout message",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/ownership.test.ts",
    kind: "file",
    reason: "tests legacy ownership fields",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/repository-config.test.ts",
    kind: "file",
    reason: "tests the legacy layout",
  },
  {
    path: "packages/gato-cli/src/source/__tests__/repository-stubs.test.ts",
    kind: "file",
    reason: "tests the kit stubs",
  },
  {
    path: "packages/gato-cli/src/source/config.ts",
    kind: "file",
    reason: "legacy branch of the source reader",
  },
  {
    path: "scripts/gato/__tests__/repository-layout.test.ts",
    kind: "file",
    reason: "asserts legacy paths are absent",
  },
  {
    path: "src/__tests__/architecture/cited-paths-exist.test.ts",
    kind: "file",
    reason: "cites the stub path in a documentation fixture",
  },
];

function isAllowed(filePath: string): boolean {
  return ALLOWLIST.some((entry) =>
    entry.kind === "file"
      ? filePath === entry.path
      : filePath.startsWith(`${entry.path}/`),
  );
}

export function findLegacyNames(files: TrackedFile[]): string[] {
  const hits: string[] = [];
  for (const file of files) {
    if (isAllowed(file.path)) {
      continue;
    }
    file.content.split("\n").forEach((line, index) => {
      for (const pattern of LEGACY_PATTERNS) {
        const match = pattern.exec(line);
        if (match) {
          hits.push(`${file.path}:${index + 1}: ${match[0]}`);
          return;
        }
      }
    });
  }
  return hits;
}

const MIRRORS_ALLOWLIST = "ratchet-floor.json";

export function listTrackedFiles(dir: string): TrackedFile[] {
  const output = execFileSync("git", ["ls-files", "--cached", "-z"], {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const files: TrackedFile[] = [];
  for (const relative of output.split("\0").filter(Boolean)) {
    if (relative === MIRRORS_ALLOWLIST) {
      continue;
    }
    let buffer: Buffer;
    try {
      buffer = readFileSync(path.join(dir, relative));
    } catch {
      continue;
    }
    if (buffer.includes(0)) {
      continue;
    }
    files.push({ path: relative, content: buffer.toString("utf8") });
  }
  return files;
}
