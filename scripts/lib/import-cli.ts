import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import type { ImportRows } from "@/shared/lib/import/check-import-rows";
import type { ImportDefinition } from "@/shared/lib/import/define-import";
import { importErrorName } from "@/shared/lib/import/import-error-name";
import { ImportRefusedError } from "@/shared/lib/import/import-refused-error";
import {
  assertImportTarget,
  databaseTarget,
} from "@/shared/lib/import/import-target";
import { runImport, type ImportReport } from "@/shared/lib/import/run-import";
import { idSchema } from "@/shared/lib/ids";
import { clientDatabaseUrl } from "@/shared/lib/prisma";

const USAGE =
  "Usage: --organization <id> --actor <user id> [--users <file>] [--target <host>:<port>/<database>] [--apply]";

const usersSchema = z.record(z.string(), idSchema);

export interface ImportCommandOptions {
  definition: ImportDefinition;
  readRows: () => Promise<ImportRows>;
  log: (line: string) => void;
  error: (line: string) => void;
}

interface ImportArguments {
  organization: string;
  actor: string;
  users?: string;
  target?: string;
  apply: boolean;
}

class ImportCommandError extends Error {
  name = "ImportCommandError";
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
  if (!clientDatabaseUrl) {
    throw new ImportCommandError(
      "DATABASE_URL is not set, so no database was contacted.",
    );
  }
  if (args.apply || args.target !== undefined) {
    assertImportTarget(clientDatabaseUrl, args.target);
  }
  log(`Database: ${databaseTarget(clientDatabaseUrl)}`);
  log(args.apply ? "Import" : "Dry run: nothing is saved without --apply");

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

// WHY: other errors, of a JSON file or a query for example, can quote the imported data.
function messageOf(error: unknown): string {
  return error instanceof ImportRefusedError ||
    error instanceof ImportCommandError
    ? error.message
    : `The import failed: ${importErrorName(error)}`;
}

export async function importCommand(
  argv: string[],
  options: ImportCommandOptions,
): Promise<number> {
  try {
    return await runCommandLine(argv, options);
  } catch (error) {
    options.error(messageOf(error));
    return 1;
  }
}
