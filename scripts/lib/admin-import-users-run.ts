import { hasSecondaryStorage } from "@/features/users/services/commands/has-secondary-storage";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { isGlobalAdmin, ORG_ROLES } from "@/shared/lib/auth/roles";
import { importErrorName } from "@/shared/lib/import/import-error-name";
import { ImportRefusedError } from "@/shared/lib/import/import-refused-error";
import {
  runInImportScope,
  writeCollectedAudit,
} from "@/shared/lib/import/import-scope";
import { prisma } from "@/shared/lib/prisma";
import { checkPeopleFile, type PeopleProblem } from "./admin-import-users-file";
import {
  planPeople,
  type PeopleImport,
  type PersonAction,
  type PlannedPerson,
} from "./admin-import-users-plan";
import { writePerson } from "./admin-import-users-write";
import { ImportCommandError } from "./import-command";

export interface ImportPeopleInput {
  content: unknown;
  organizationSlug: string;
  actorEmail: string;
  allowOwners: boolean;
  addMemberships: boolean;
  dryRun: boolean;
}

export interface PeopleReport {
  created: number;
  finished: number;
  skipped: number;
  blocked: number;
  stillBlocked: number;
  roles: Record<string, number>;
  owners: string[];
  stillBlockedEmails: string[];
  notMembers: string[];
  problems: PeopleProblem[];
  users: Record<string, string>;
}

type Actor = PeopleImport["actor"];

async function readOrganizationId(slug: string): Promise<string> {
  const organization = await prisma.organization.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (organization === null) {
    throw new ImportRefusedError(
      "unknown-organization",
      `There is no organization with the slug ${slug}`,
    );
  }
  return organization.id;
}

async function isOwner(
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const member = await prisma.member.findFirst({
    where: { organizationId, userId },
    select: { role: true },
  });
  return (
    member !== null &&
    resolveMemberRole(roleCatalog, member.role).base === ORG_ROLES.OWNER
  );
}

async function readActor(
  organizationId: string,
  email: string,
): Promise<Actor> {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, role: true, banned: true, banExpires: true },
  });
  if (user !== null && !isSuspended(user, new Date())) {
    const role = roleFromStored(user.role);
    if (isGlobalAdmin(role) || (await isOwner(organizationId, user.id))) {
      return { id: user.id, role };
    }
  }
  throw new ImportRefusedError(
    "actor-not-allowed",
    "The person named with --actor must be an active owner of the organization or an active administrator of the app",
  );
}

function reportWith(problems: PeopleProblem[]): PeopleReport {
  return {
    created: 0,
    finished: 0,
    skipped: 0,
    blocked: 0,
    stillBlocked: 0,
    roles: {},
    owners: [],
    stillBlockedEmails: [],
    notMembers: [],
    problems: problems.toSorted((left, right) => left.row - right.row),
    users: {},
  };
}

function countAccess(
  report: PeopleReport,
  { person, account }: PlannedPerson,
): void {
  const { role, status, email } = person;
  if (status === "blocked") {
    return;
  }
  report.roles[role] = (report.roles[role] ?? 0) + 1;
  if (role === ORG_ROLES.OWNER) {
    report.owners.push(account?.email ?? email);
  }
}

function countPerson(
  report: PeopleReport,
  planned: PlannedPerson,
  action: PersonAction,
): void {
  const email = planned.account?.email ?? planned.person.email;
  switch (action) {
    case "create":
      report.created += 1;
      countAccess(report, planned);
      break;
    case "finish":
      report.finished += 1;
      countAccess(report, planned);
      break;
    case "block":
      report.blocked += 1;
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

// WHY: the message of the first error can quote the person, so only its name is kept, without a cause.
function stoppedAt(row: number, error: unknown): ImportCommandError {
  return new ImportCommandError(
    `The import stopped at row ${row}: ${importErrorName(error)}. The people of the rows before it are saved. Correct the cause and do a dry run of the same file: it lists a person who was left without a membership, and --add-memberships finishes that person.`,
  );
}

async function writeOrStop(
  planned: PlannedPerson,
  context: PeopleImport,
): Promise<PersonAction> {
  try {
    return await writePerson(planned, context);
  } catch (error) {
    throw stoppedAt(planned.person.row, error);
  }
}

export async function importPeople({
  content,
  organizationSlug,
  actorEmail,
  allowOwners,
  addMemberships,
  dryRun,
}: ImportPeopleInput): Promise<PeopleReport> {
  const organizationId = await readOrganizationId(organizationSlug);
  const context: PeopleImport = {
    organizationId,
    actor: await readActor(organizationId, actorEmail),
    addMemberships,
    sessionsCanEnd: !(await hasSecondaryStorage()),
  };
  const file = checkPeopleFile(content, { allowOwners });
  const plan = await planPeople(file.people, context);
  const report = reportWith([...file.problems, ...plan.problems]);
  if (report.problems.length > 0) {
    return report;
  }
  await runInImportScope({ dryRun }, async (scope) => {
    for (const planned of plan.planned) {
      const action = dryRun
        ? planned.action
        : await writeOrStop(planned, context);
      await writeCollectedAudit(scope);
      countPerson(report, planned, action);
    }
  });
  report.users = Object.fromEntries(
    file.people.map(({ sourceId, id }) => [sourceId, id]),
  );
  return report;
}
