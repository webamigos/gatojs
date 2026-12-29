import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { importErrorName } from "@/shared/lib/import/import-error-name";
import { openMapFile } from "./admin-import-users-map";
import {
  lostAuditLines,
  problemLines,
  reportLines,
} from "./admin-import-users-output";
import type { PeopleReport } from "./admin-import-users-report";
import { importPeople, type ImportWatch } from "./admin-import-users-run";
import { listenForStop } from "./admin-import-users-stop";
import {
  checkedDatabase,
  ImportCommandError,
  importErrorMessage,
  introductionLines,
  type ImportOutput,
} from "./import-command";

export { importPeople } from "./admin-import-users-run";

const USAGE =
  "Usage: --file <json> --organization <slug> --actor <email> [--allow-owners] [--add-memberships] [--map <file>] [--target <host>:<port>/<database>] [--apply]";

interface PeopleArguments {
  file: string;
  organization: string;
  actor: string;
  allowOwners: boolean;
  addMemberships: boolean;
  map?: string;
  target?: string;
  apply: boolean;
}

function parseOptions(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      options: {
        file: { type: "string" },
        organization: { type: "string" },
        actor: { type: "string" },
        "allow-owners": { type: "boolean", default: false },
        "add-memberships": { type: "boolean", default: false },
        map: { type: "string" },
        target: { type: "string" },
        apply: { type: "boolean", default: false },
      },
    }).values;
  } catch {
    throw new ImportCommandError(USAGE);
  }
}

function parsePeopleArguments(argv: string[]): PeopleArguments {
  const {
    file,
    organization,
    actor,
    "allow-owners": allowOwners,
    "add-memberships": addMemberships,
    ...rest
  } = parseOptions(argv);
  if (!file || !organization || !actor || rest.map === "") {
    throw new ImportCommandError(USAGE);
  }
  return { file, organization, actor, allowOwners, addMemberships, ...rest };
}

async function readContent(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new ImportCommandError(
      "--file must name a JSON file that can be read. Nobody was imported.",
    );
  }
}

function lastLine(
  { apply, map }: PeopleArguments,
  database: string,
): string | null {
  if (!apply) {
    return `Nothing was saved. To import, run the same command with --apply --target ${database}`;
  }
  return map === undefined
    ? null
    : "The file of --map has the new id of every person.";
}

async function importFrom(
  args: PeopleArguments,
  watch?: ImportWatch,
): Promise<PeopleReport> {
  return importPeople({
    content: await readContent(args.file),
    organizationSlug: args.organization,
    actorEmail: args.actor,
    allowOwners: args.allowOwners,
    addMemberships: args.addMemberships,
    dryRun: !args.apply,
    watch,
  });
}

async function importWithMap(
  args: PeopleArguments,
  watch: ImportWatch,
): Promise<PeopleReport> {
  if (args.map === undefined) {
    return importFrom(args, watch);
  }
  const map = await openMapFile(args.map);
  try {
    const report = await importFrom(args, watch);
    if (report.problems.length === 0) {
      await map.save(report.users);
    }
    return report;
  } finally {
    await map.discard();
  }
}

function printReport(
  report: PeopleReport,
  { log, error }: ImportOutput,
): number {
  if (report.problems.length > 0) {
    problemLines(report.problems).forEach((line) => error(line));
    return 1;
  }
  reportLines(report).forEach((line) => log(line));
  return 0;
}

async function applyImport(
  args: PeopleArguments,
  output: ImportOutput,
): Promise<number> {
  const { log, error } = output;
  const lostAudit = new Map<number, string>();
  const stop = listenForStop(log);
  try {
    const report = await importWithMap(args, {
      stopRequested: stop.received,
      onProgress: (done, total) => log(`${done} of ${total}`),
      onAuditLost: (row, cause) =>
        lostAudit.set(row, importErrorName(cause, {})),
    });
    const exitCode = printReport(report, output);
    return lostAudit.size > 0 ? 1 : exitCode;
  } finally {
    stop.ignore();
    lostAuditLines(lostAudit).forEach((line) => error(line));
  }
}

async function runCommandLine(
  argv: string[],
  output: ImportOutput,
): Promise<number> {
  const args = parsePeopleArguments(argv);
  const database = checkedDatabase(args);
  introductionLines(database, args.apply).forEach((line) => output.log(line));
  const exitCode = args.apply
    ? await applyImport(args, output)
    : printReport(await importFrom(args), output);
  const last = exitCode === 0 ? lastLine(args, database) : null;
  if (last !== null) {
    output.log(last);
  }
  return exitCode;
}

export async function importPeopleCommand(
  argv: string[],
  output: ImportOutput,
): Promise<number> {
  try {
    return await runCommandLine(argv, output);
  } catch (error) {
    output.error(importErrorMessage(error));
    return 1;
  }
}
