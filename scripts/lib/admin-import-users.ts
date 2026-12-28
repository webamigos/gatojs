import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openMapFile, type MapFile } from "./admin-import-users-map";
import type { PeopleProblem } from "./admin-import-users-file";
import {
  importPeople,
  type ImportPeopleInput,
  type PeopleReport,
} from "./admin-import-users-run";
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

function indented(emails: readonly string[]): string[] {
  return emails.map((email) => `  ${email}`);
}

function listLines(title: string, emails: readonly string[]): string[] {
  return emails.length === 0 ? [] : [title, ...indented(emails)];
}

function reportLines(report: PeopleReport): string[] {
  const { created, finished, skipped, blocked, stillBlocked } = report;
  const counts = {
    created,
    finished,
    skipped,
    blocked,
    stillBlocked,
    notMembers: report.notMembers.length,
  };
  return [
    ...Object.entries(counts).map(([name, count]) => `${name}: ${count}`),
    ...Object.entries(report.roles).map(
      ([role, count]) => `new members with the role ${role}: ${count}`,
    ),
    ...listLines("New owners of the organization:", report.owners),
    ...listLines(
      "These people stay blocked. An import never unblocks a person, do it in the app:",
      report.stillBlockedEmails,
    ),
    ...listLines(
      "These people have an account, but are not members of this organization. Nothing changes for them without --add-memberships:",
      report.notMembers,
    ),
  ];
}

function problemLine({ row, field, message }: PeopleProblem): string {
  const place = row === 0 ? "the file" : `row ${row}`;
  return field === ""
    ? `${place}: ${message}`
    : `${place}, ${field}: ${message}`;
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

async function importWithMap(
  input: ImportPeopleInput,
  map: MapFile | null,
): Promise<PeopleReport> {
  try {
    const report = await importPeople(input);
    if (report.problems.length === 0) {
      await map?.save(report.users);
    }
    return report;
  } finally {
    await map?.discard();
  }
}

async function runCommandLine(
  argv: string[],
  { log, error }: ImportOutput,
): Promise<number> {
  const args = parsePeopleArguments(argv);
  const database = checkedDatabase(args);
  introductionLines(database, args.apply).forEach((line) => log(line));
  const content = await readContent(args.file);
  const map =
    args.apply && args.map !== undefined ? await openMapFile(args.map) : null;

  const report = await importWithMap(
    {
      content,
      organizationSlug: args.organization,
      actorEmail: args.actor,
      allowOwners: args.allowOwners,
      addMemberships: args.addMemberships,
      dryRun: !args.apply,
    },
    map,
  );
  if (report.problems.length > 0) {
    report.problems.map(problemLine).forEach((line) => error(line));
    error(
      `Problems: ${report.problems.length}. Nobody was imported. Correct the file and run the command again.`,
    );
    return 1;
  }
  reportLines(report).forEach((line) => log(line));
  const last = lastLine(args, database);
  if (last !== null) {
    log(last);
  }
  return 0;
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
