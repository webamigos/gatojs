import { ORG_ROLES } from "@/shared/lib/auth/roles";
import type { PeopleProblem } from "./admin-import-users-file";
import type { PlannedPerson } from "./admin-import-users-plan";

export interface PeopleReport {
  created: number;
  createdBlocked: number;
  finished: number;
  skipped: number;
  blocked: number;
  stillBlocked: number;
  roles: Record<string, number>;
  owners: string[];
  finishedEmails: string[];
  blockedEmails: string[];
  stillBlockedEmails: string[];
  notMembers: string[];
  hashesIgnored: number[];
  otherEmails: number[];
  problems: PeopleProblem[];
  users: Record<string, string>;
}

export function reportWith(problems: PeopleProblem[]): PeopleReport {
  return {
    created: 0,
    createdBlocked: 0,
    finished: 0,
    skipped: 0,
    blocked: 0,
    stillBlocked: 0,
    roles: {},
    owners: [],
    finishedEmails: [],
    blockedEmails: [],
    stillBlockedEmails: [],
    notMembers: [],
    hashesIgnored: [],
    otherEmails: [],
    problems: problems.toSorted((left, right) => left.row - right.row),
    users: {},
  };
}

function countNewMember(
  report: PeopleReport,
  { person: { role, email } }: PlannedPerson,
): void {
  report.roles[role] = (report.roles[role] ?? 0) + 1;
  if (role === ORG_ROLES.OWNER) {
    report.owners.push(email);
  }
}

function countCreated(report: PeopleReport, outcome: PlannedPerson): void {
  if (outcome.person.status === "blocked") {
    report.createdBlocked += 1;
    return;
  }
  report.created += 1;
  countNewMember(report, outcome);
}

function countAction(
  report: PeopleReport,
  outcome: PlannedPerson,
  email: string,
): void {
  switch (outcome.action) {
    case "create":
      countCreated(report, outcome);
      break;
    case "finish":
      report.finished += 1;
      report.finishedEmails.push(email);
      countNewMember(report, outcome);
      break;
    case "block":
      report.blocked += 1;
      report.blockedEmails.push(email);
      break;
    case "skip":
      report.skipped += 1;
      break;
    case "still-blocked":
      report.stillBlocked += 1;
      report.stillBlockedEmails.push(email);
      break;
    case "not-member":
      report.notMembers.push(email);
      break;
  }
}

export function countPerson(
  report: PeopleReport,
  outcome: PlannedPerson,
): void {
  const { person, account, hashIgnored } = outcome;
  const email = account?.email ?? person.email;
  countAction(report, outcome, email);
  if (hashIgnored) {
    report.hashesIgnored.push(person.row);
  }
  if (email !== person.email) {
    report.otherEmails.push(person.row);
  }
}
