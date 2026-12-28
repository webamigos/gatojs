import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import type { ImportRows } from "@/shared/lib/import/check-import-rows";
import type { ImportDefinition } from "@/shared/lib/import/define-import";
import { runImport, type ImportReport } from "@/shared/lib/import/run-import";
import { idSchema } from "@/shared/lib/ids";
import {
  checkedDatabase,
  ImportCommandError,
  importErrorMessage,
  introductionLines,
  type ImportOutput,
} from "./import-command";

const USAGE =
  "Usage: --organization <id> --actor <user id> [--users <file>] [--target <host>:<port>/<database>] [--apply]";

const usersSchema = z.record(z.string(), idSchema);

export interface ImportCommandOptions extends ImportOutput {
  definition: ImportDefinition;
  readRows: () => Promise<ImportRows>;
}

interface ImportArguments {
  organization: string;
  actor: string;
  users?: string;
  target?: string;
  apply: boolean;
}

function parseOptions(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      options: {
        organization: { type: "string" },
        actor: { type: "string" },
        users: { type: "string" },
        target: { type: "string" },
        apply: { type: "boolean", default: false },
      },
    }).values;
  } catch {
    throw new ImportCommandError(USAGE);
  }
}

function parseImportArguments(argv: string[]): ImportArguments {
  const { organization, actor, ...rest } = parseOptions(argv);
  if (!organization || !actor) {
    throw new ImportCommandError(USAGE);
  }
  return { organization, actor, ...rest };
}

async function readUsers(
  file: string | undefined,
): Promise<Record<string, string>> {
  if (file === undefined) {
    return {};
  }
  try {
    return usersSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    throw new ImportCommandError(
      "--users must name a JSON file with an object: old id -> user id",
    );
  }
}

function reportLines(report: ImportReport): string[] {
  const { created, skipped, eventsDropped, auditDropped, unknownAuthors } =
    report;
  return Object.entries({
    created,
    skipped,
    eventsDropped,
    auditDropped,
    unknownAuthors,
  }).map(([name, count]) => `${name}: ${count}`);
}

function errorLines({ problems, failure }: ImportReport): string[] {
  const lines = problems.map(
    ({ step, row, field }) => `${step}, row ${row}: ${field || "(the row)"}`,
  );
  if (failure !== null) {
    const { step, row, sourceId, error } = failure;
    lines.push(
      `${step}, row ${row}, source id ${sourceId ?? "(none)"}: ${error}`,
    );
  }
  return lines;
}

async function runCommandLine(
  argv: string[],
  { definition, readRows, log, error }: ImportCommandOptions,
): Promise<number> {
  const args = parseImportArguments(argv);
  introductionLines(checkedDatabase(args), args.apply).forEach(log);

  const report = await runImport(definition, {
    organizationId: args.organization,
    actorUserId: args.actor,
    users: await readUsers(args.users),
    rows: await readRows(),
    dryRun: !args.apply,
  });
  reportLines(report).forEach(log);
  const errors = errorLines(report);
  errors.forEach(error);
  return errors.length === 0 ? 0 : 1;
}

export async function importCommand(
  argv: string[],
  options: ImportCommandOptions,
): Promise<number> {
  try {
    return await runCommandLine(argv, options);
  } catch (error) {
    options.error(importErrorMessage(error));
    return 1;
  }
}
