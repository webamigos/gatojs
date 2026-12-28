import type { PeopleProblem } from "./admin-import-users-file";
import type { PeopleReport } from "./admin-import-users-report";

function emailLines(title: string, emails: readonly string[]): string[] {
  return emails.length === 0
    ? []
    : [title, ...emails.map((email) => `  ${email}`)];
}

function rowLines(rows: readonly number[], message: string): string[] {
  if (rows.length === 0) {
    return [];
  }
  return [
    `${rows.length === 1 ? "Row" : "Rows"} ${rows.join(", ")}: ${message}`,
  ];
}

export function reportLines(report: PeopleReport): string[] {
  const { created, createdBlocked, finished, skipped, blocked, stillBlocked } =
    report;
  const counts = {
    created,
    createdBlocked,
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
    ...emailLines("New owners of the organization:", report.owners),
    ...emailLines(
      "finished: these people had an account, and this file adds them to the organization:",
      report.finishedEmails,
    ),
    ...emailLines(
      "blocked: these people had an account, and this file blocks it:",
      report.blockedEmails,
    ),
    ...emailLines(
      "stillBlocked: these people stay blocked. An import never unblocks a person, do it in the app:",
      report.stillBlockedEmails,
    ),
    ...emailLines(
      "notMembers: these people have an account, but are not members of this organization. Nothing changes for them without --add-memberships:",
      report.notMembers,
    ),
    ...rowLines(
      report.hashesIgnored,
      "the password hash is not used, because the account is in use already. The person signs in as before or uses Forgot password.",
    ),
    ...rowLines(
      report.otherEmails,
      "the account has another email in the app than the file. Nothing changes for it. Check that it is the same person.",
    ),
  ];
}

function problemLine({ row, field, message }: PeopleProblem): string {
  const place = row === 0 ? "the file" : `row ${row}`;
  return field === ""
    ? `${place}: ${message}`
    : `${place}, ${field}: ${message}`;
}

export function problemLines(problems: readonly PeopleProblem[]): string[] {
  return [
    ...problems.map(problemLine),
    `Problems: ${problems.length}. Nobody was imported. Correct the file and run the command again.`,
  ];
}

export function lostAuditLines(
  errorsByRow: ReadonlyMap<number, string>,
): string[] {
  const reasons = [...new Set(errorsByRow.values())].join(", ");
  return rowLines(
    [...errorsByRow.keys()],
    `the person is saved, but the audit entry could not be written (${reasons}). Another run does not write it, so note it down.`,
  );
}
