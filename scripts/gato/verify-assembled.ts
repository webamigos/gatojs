/* eslint-disable no-console -- a command-line script: the console is its output */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseVariants,
  projectEnvironment,
  verifyCommands,
  verifyVariants,
  type Outcome,
  type Variant,
} from "./lib/assembled-variants";
import { runStep } from "./lib/run-step";

const REPOSITORY = path.resolve(import.meta.dirname, "../..");
const CREATE = "create and install";
const PROJECT_NAME = "matrix-app";
const UNTRACKED_FILES_SHOWN = 10;
const EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

type Step = { name: string; command: string[]; cwd: string };

const environment = projectEnvironment(
  process.env,
  path.join(REPOSITORY, "node_modules/.bin"),
);

function warnAboutUntrackedFiles(): void {
  try {
    const files = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z"],
      {
        cwd: REPOSITORY,
        env: environment,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
      .split("\0")
      .filter(Boolean);
    if (files.length > 0) {
      const shown = files.slice(0, UNTRACKED_FILES_SHOWN);
      console.warn(
        [
          `Warning: ${files.length} new files are not in git, so the created projects do not have them. Run git add first. Files:`,
          ...shown.map((file) => `  ${file}`),
          ...(files.length > shown.length ? ["  ..."] : []),
        ].join("\n"),
      );
    }
  } catch (error) {
    console.warn(
      `Warning: could not look for new files that are not in git: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function createStep({ modules }: Variant, project: string): Step {
  return {
    name: CREATE,
    command: [
      process.execPath,
      path.join(REPOSITORY, ".gato/bin/gato.mjs"),
      "create",
      project,
      "--yes",
      "--source",
      REPOSITORY,
      "--modules",
      modules.join(","),
    ],
    cwd: REPOSITORY,
  };
}

function projectSteps(project: string): Step[] {
  const { scripts } = JSON.parse(
    fs.readFileSync(path.join(project, "package.json"), "utf8"),
  ) as { scripts: { verify: string } };
  const commands = [
    ["prisma", "validate"],
    ["npm", "run", "gato", "--", "generate"],
    ["git", "diff", "--exit-code"],
    ...verifyCommands(scripts.verify),
  ];
  return commands.map((command) => ({
    name: command.join(" "),
    command,
    cwd: project,
  }));
}

async function verifyVariant(
  variant: Variant,
  directory: string,
  signal: AbortSignal,
): Promise<Outcome> {
  const project = path.join(directory, PROJECT_NAME);
  const log = path.join(directory, "verify.log");
  const env = {
    ...environment,
    PATH: [path.join(project, "node_modules/.bin"), environment.PATH].join(
      path.delimiter,
    ),
  };

  const passes = async ({ name, command, cwd }: Step) => {
    fs.appendFileSync(log, `\n=== ${name} ===\n`);
    const start = performance.now();
    const { ok } = await runStep(command, { cwd, env, logFile: log, signal });
    const seconds = Math.round((performance.now() - start) / 1000);
    console.log(
      `[${variant.name}] ${ok ? "passed" : "FAILED"} ${name} (${seconds} s)`,
    );
    return ok;
  };

  if (!(await passes(createStep(variant, project)))) {
    return { ok: false, step: CREATE, log, directory: project };
  }
  for (const step of projectSteps(project)) {
    if (!(await passes(step))) {
      return { ok: false, step: step.name, log, directory: project };
    }
  }
  return { ok: true };
}

function removeDirectory(directory: string): Promise<void> {
  return fs.promises.rm(directory, {
    recursive: true,
    force: true,
    maxRetries: 3,
  });
}

async function main(): Promise<void> {
  const variants = parseVariants(process.argv.slice(2));
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "gato-assembled-")),
  );
  console.log(`Projects and logs: ${root}`);
  warnAboutUntrackedFiles();

  const controller = new AbortController();
  let interruptedWith: number | undefined;
  for (const [signal, exitCode] of Object.entries(EXIT_CODES)) {
    process.on(signal, () => {
      interruptedWith ??= exitCode;
      controller.abort();
    });
  }

  const result = await verifyVariants(variants, {
    run: async (variant) => {
      const directory = fs.mkdtempSync(
        path.join(root, `${variant.name.replaceAll("+", "-")}-`),
      );
      const outcome = await verifyVariant(
        variant,
        directory,
        controller.signal,
      );
      if (outcome.ok) {
        await removeDirectory(directory);
      }
      return outcome;
    },
    log: console.log,
  });
  process.exitCode = interruptedWith ?? result;
  if (process.exitCode === 0) {
    await removeDirectory(root);
    return;
  }
  if (interruptedWith !== undefined) {
    console.log("Stopped by a signal.");
  }
  console.log(`What is left is in ${root}; delete it when you are done.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
