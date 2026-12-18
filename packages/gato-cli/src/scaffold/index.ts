import { parseNewArgs } from "../args.js";
import { commandPrefix, type CliDistribution } from "../cli.js";
import { applyPlan, type ScaffoldFs } from "./apply.js";
import { readProjectFacts } from "./project.js";
import { humanReport, jsonReport } from "./report.js";
import type { ProjectFacts, ScaffoldKind, ScaffoldReport } from "./types.js";

export type NewOutcome = { exitCode: number; stdout: string; stderr: string };

type NewInput = {
  argv: string[];
  projectDir: string;
  distribution: CliDistribution;
  kinds: readonly ScaffoldKind[];
  runGenerate: (projectDir: string) => Promise<void>;
  fs?: ScaffoldFs;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorOutcome(message: string): NewOutcome {
  return { exitCode: 1, stdout: "", stderr: `${message}\n` };
}

function printed(report: ScaffoldReport, json: boolean): NewOutcome {
  const exitCode = report.ok ? 0 : 1;
  if (json) {
    return { exitCode, stdout: jsonReport(report), stderr: "" };
  }
  return { exitCode, ...humanReport(report) };
}

function failure(message: string, json: boolean): NewOutcome {
  if (json) {
    return printed({ ok: false, problems: [message] }, true);
  }
  return errorOutcome(message);
}

async function projectFacts(
  projectDir: string,
): Promise<ProjectFacts | string> {
  try {
    return await readProjectFacts(projectDir);
  } catch (error) {
    return messageOf(error);
  }
}

function chooseKind(
  argv: string[],
  kinds: readonly ScaffoldKind[],
): ScaffoldKind | string {
  const names = kinds.map((kind) => kind.name).join(", ");
  const [name] = argv;
  if (name === undefined || name.startsWith("-")) {
    return `Specify what to create: ${names}`;
  }
  return (
    kinds.find((kind) => kind.name === name) ??
    `Unknown kind: ${name}. Kinds: ${names}`
  );
}

export async function runNew(input: NewInput): Promise<NewOutcome> {
  const wantsJson = input.argv.includes("--json");
  const facts = await projectFacts(input.projectDir);
  if (typeof facts === "string") {
    return printed({ ok: false, problems: [facts] }, wantsJson);
  }
  const kind = chooseKind(input.argv, input.kinds);
  if (typeof kind === "string") {
    return failure(kind, wantsJson);
  }
  let parsed: ReturnType<typeof parseNewArgs>;
  try {
    parsed = parseNewArgs(input.argv.slice(1), kind);
  } catch (error) {
    return failure(messageOf(error), wantsJson);
  }
  const missing = kind.positionals.find(
    (_, index) => parsed.positionals[index] === undefined,
  );
  if (missing !== undefined) {
    return failure(`Specify the ${missing}`, wantsJson);
  }
  let plan: Awaited<ReturnType<ScaffoldKind["plan"]>>;
  try {
    plan = await kind.plan({
      facts,
      positionals: parsed.positionals,
      values: parsed.values,
      distribution: input.distribution,
    });
  } catch (error) {
    return printed({ ok: false, problems: [messageOf(error)] }, wantsJson);
  }
  if ("refused" in plan) {
    return printed({ ok: false, problems: plan.refused }, parsed.json);
  }
  if (plan.problems.length > 0) {
    return printed({ ok: false, problems: plan.problems }, parsed.json);
  }
  const applied = await applyPlan(facts, plan, {
    dryRun: parsed.dryRun,
    fs: input.fs,
  });
  if (applied.writeFailed === true) {
    const [writeProblem] = applied.problems;
    return failure(writeProblem, parsed.json);
  }
  if (applied.problems.length > 0) {
    return printed({ ok: false, problems: applied.problems }, parsed.json);
  }
  const generateCommand = `${commandPrefix(input.distribution)} generate`;
  const runsGenerate = plan.generate && parsed.generate && !parsed.dryRun;
  const deferredGenerate = plan.generate && !parsed.generate;
  const report: ScaffoldReport = {
    ok: true,
    dryRun: parsed.dryRun,
    created: plan.creates.map(({ path }) => path),
    updated: plan.edits.map(({ path }) => path),
    skipped: plan.skipped,
    toTranslate: plan.toTranslate,
    nextSteps: deferredGenerate
      ? [generateCommand, ...plan.nextSteps]
      : plan.nextSteps,
    tests: plan.tests,
  };
  const outcome = printed(report, parsed.json);
  if (!runsGenerate) {
    return outcome;
  }
  try {
    await input.runGenerate(input.projectDir);
  } catch (error) {
    const message = `Files written; gato generate failed: ${messageOf(error)}. Fix it and run ${generateCommand}`;
    return parsed.json
      ? failure(message, true)
      : { exitCode: 1, stdout: outcome.stdout, stderr: `${message}\n` };
  }
  return outcome;
}
