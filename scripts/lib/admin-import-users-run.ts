import { hasSecondaryStorage } from "@/features/users/services/commands/has-secondary-storage";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { isGlobalAdmin, ORG_ROLES } from "@/shared/lib/auth/roles";
import { importErrorName } from "@/shared/lib/import/import-error-name";
import { ImportRefusedError } from "@/shared/lib/import/import-refused-error";
import { prisma } from "@/shared/lib/prisma";
import { checkPeopleFile } from "./admin-import-users-file";
import {
  planPeople,
  type PeopleImport,
  type PlannedPerson,
} from "./admin-import-users-plan";
import {
  countPerson,
  reportWith,
  type PeopleReport,
} from "./admin-import-users-report";
import { writePerson } from "./admin-import-users-write";
import { ImportCommandError } from "./import-command";

const PEOPLE_PER_PROGRESS_LINE = 500;

export interface ImportWatch {
  stopRequested(): boolean;
  onProgress(done: number, total: number): void;
  onAuditLost(row: number, error: unknown): void;
}

export interface ImportPeopleInput {
  content: unknown;
  organizationSlug: string;
  actorEmail: string;
  allowOwners: boolean;
  addMemberships: boolean;
  dryRun: boolean;
  watch?: ImportWatch;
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

// WHY: the message of the first error can quote the person, so only its name is kept, without a cause.
function stoppedAt(row: number, error: unknown): ImportCommandError {
  return new ImportCommandError(
    `The import stopped at row ${row}: ${importErrorName(error, {})}. The people of the rows before it are saved. Correct the cause and do a dry run of the same file: it lists a person who was left without a membership, and --add-memberships finishes that person.`,
  );
}

async function writeOrStop(
  planned: PlannedPerson,
  context: PeopleImport,
): Promise<PlannedPerson> {
  try {
    return await writePerson(planned, context);
  } catch (error) {
    throw stoppedAt(planned.person.row, error);
  }
}

function stoppedBySignal(done: number, total: number): ImportCommandError {
  return new ImportCommandError(
    `Stopped: ${done} of ${total} people are done, and each of them is complete. Run the same command again to continue. It skips the people who are done.`,
  );
}

async function writePeople(
  planned: readonly PlannedPerson[],
  context: PeopleImport,
  watch: ImportWatch | undefined,
): Promise<PlannedPerson[]> {
  const outcomes: PlannedPerson[] = [];
  for (const next of planned) {
    if (watch?.stopRequested()) {
      throw stoppedBySignal(outcomes.length, planned.length);
    }
    outcomes.push(await writeOrStop(next, context));
    if (outcomes.length % PEOPLE_PER_PROGRESS_LINE === 0) {
      watch?.onProgress(outcomes.length, planned.length);
    }
  }
  return outcomes;
}

export async function importPeople({
  content,
  organizationSlug,
  actorEmail,
  allowOwners,
  addMemberships,
  dryRun,
  watch,
}: ImportPeopleInput): Promise<PeopleReport> {
  const organizationId = await readOrganizationId(organizationSlug);
  const context: PeopleImport = {
    organizationId,
    actor: await readActor(organizationId, actorEmail),
    addMemberships,
    sessionsCanEnd: !(await hasSecondaryStorage()),
    onAuditLost: watch?.onAuditLost,
  };
  const file = checkPeopleFile(content, { allowOwners });
  const plan = await planPeople(file.people, context);
  const report = reportWith([...file.problems, ...plan.problems]);
  if (report.problems.length > 0) {
    return report;
  }
  const outcomes = dryRun
    ? plan.planned
    : await writePeople(plan.planned, context, watch);
  outcomes.forEach((outcome) => countPerson(report, outcome));
  report.users = Object.fromEntries(
    file.people.map(({ sourceId, id }) => [sourceId, id]),
  );
  return report;
}
