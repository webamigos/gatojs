import { contentHash } from "../assemble/hash.js";
import { compareCodePoint } from "../compare.js";
import type { PlanAction, PlannedFile, UpdatePlan } from "./plan.js";
import type { SourceSnapshot } from "./snapshot.js";

const ACTION_ORDER: PlanAction[] = [
  "updated",
  "merged",
  "added",
  "removed",
  "conflict",
  "needs decision",
];
const ACTION_WIDTH = "needs decision".length;
const SHORTENED_ACTIONS: PlanAction[] = ["updated", "added", "removed"];
const LONGEST_LIST = 10;
const SCHEMA_PREFIX = "prisma/schema/";

function fileLine(file: PlannedFile): string {
  const reason = file.reason === null ? "" : ` (${file.reason})`;
  return `  ${file.action.padEnd(ACTION_WIDTH)} ${file.path}${reason}`;
}

function actionLines(
  action: PlanAction,
  files: PlannedFile[],
  dryRun: boolean,
): string[] {
  if (
    !dryRun &&
    SHORTENED_ACTIONS.includes(action) &&
    files.length > LONGEST_LIST
  ) {
    return [
      `  ${action.padEnd(ACTION_WIDTH)} ${files.length} files (git status --short -uall lists them)`,
    ];
  }
  return files.sort((a, b) => compareCodePoint(a.path, b.path)).map(fileLine);
}

function mismatchedBaseWarning(count: number, from: string): string {
  const source = `from the v${from} tag`;
  if (count === 1) {
    return `Warning: 1 file differs ${source}; treated it as changed in the project`;
  }
  return `Warning: ${count} files differ ${source}; treated them as changed in the project`;
}

export function planReport(input: {
  plan: UpdatePlan;
  from: string;
  to: string;
  dryRun: boolean;
}): string[] {
  const { plan, from, to } = input;
  const header = input.dryRun
    ? `Update plan for GatoJS ${from} → ${to} (project not changed)`
    : `Updating GatoJS ${from} → ${to}`;
  const items = ACTION_ORDER.flatMap((action) =>
    actionLines(
      action,
      plan.files.filter((file) => file.action === action),
      input.dryRun,
    ),
  );
  const warning =
    plan.mismatchedBase.length > 0
      ? [mismatchedBaseWarning(plan.mismatchedBase.length, from)]
      : [];
  return [
    header,
    ...(items.length > 0 ? items : ["  no file changes"]),
    ...warning,
  ];
}

function schemaChanged(base: SourceSnapshot, target: SourceSnapshot): boolean {
  const paths = new Set([...base.files.keys(), ...target.files.keys()]);
  return [...paths]
    .filter((path) => path.startsWith(SCHEMA_PREFIX))
    .some((path) => {
      const before = base.files.get(path)?.content;
      const after = target.files.get(path)?.content;
      return (
        !before ||
        !after ||
        contentHash(path, before) !== contentHash(path, after)
      );
    });
}

function newEnvNames(base: SourceSnapshot, target: SourceSnapshot): string[] {
  const known = new Set(
    base.manifests.flatMap((manifest) => manifest.env.map(({ name }) => name)),
  );
  const added = target.manifests
    .flatMap((manifest) => manifest.env.map(({ name }) => name))
    .filter((name) => !known.has(name));
  return [...new Set(added)].sort(compareCodePoint);
}

export function missingRequiredVariables(input: {
  projectEnv: Readonly<Record<string, string>>;
  manifests: readonly {
    env: readonly { name: string; required?: boolean }[];
  }[];
}): string[] {
  const names = input.manifests
    .flatMap((manifest) => manifest.env)
    .filter(({ required }) => required === true)
    .map(({ name }) => name)
    .filter((name) => (input.projectEnv[name] ?? "") === "");
  return [...new Set(names)];
}

export function movedVariableHints(input: {
  projectEnv: Readonly<Record<string, string>>;
  installed: readonly string[];
  target: SourceSnapshot;
}): string[] {
  const { projectEnv, installed, target } = input;
  return target.manifests
    .filter((manifest) => !installed.includes(manifest.name))
    .flatMap((manifest) => {
      const setNames = manifest.env
        .map(({ name }) => name)
        .filter((name) => (projectEnv[name] ?? "") !== "");
      if (setNames.length === 0) {
        return [];
      }
      const verb = setNames.length === 1 ? "is" : "are";
      return [
        `${setNames.join(", ")} ${verb} now read by module ${manifest.name}, which is not installed: run npx gato add ${manifest.name}`,
      ];
    });
}

export function successHints(
  base: SourceSnapshot,
  target: SourceSnapshot,
  extra?: {
    projectEnv: Readonly<Record<string, string>>;
    installed: readonly string[];
  },
): string[] {
  const hints: string[] = [];
  if (schemaChanged(base, target)) {
    hints.push(`npx prisma migrate dev --name gatojs-${target.version}`);
  }
  const envNames = newEnvNames(base, target);
  if (envNames.length > 0) {
    hints.push(
      `New variables in .env.example: ${envNames.join(", ")}; add them to .env`,
    );
  }
  if (extra) {
    hints.push(...movedVariableHints({ ...extra, target }));
  }
  return hints;
}
