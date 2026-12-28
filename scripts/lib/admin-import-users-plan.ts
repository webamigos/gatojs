import { isSuspended } from "@/shared/lib/auth/account-status";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { isGlobalAdmin, type UserRole } from "@/shared/lib/auth/roles";
import type { ImportTransaction } from "@/shared/lib/import/define-import";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { PeopleProblem, Person } from "./admin-import-users-file";

const PEOPLE_PER_QUERY = 500;

export type PersonAction =
  "create" | "finish" | "block" | "skip" | "still-blocked" | "not-member";

export interface PeopleImport {
  organizationId: string;
  actor: { id: string; role: UserRole };
  addMemberships: boolean;
  sessionsCanEnd: boolean;
}

export interface PersonAccount {
  id: string;
  email: string;
  role: string;
  banned: boolean | null;
  banExpires: Date | null;
  members: { organizationId: string }[];
}

export interface PlannedPerson {
  person: Person;
  account: PersonAccount | null;
  action: PersonAction;
}

export interface PeoplePlan {
  planned: PlannedPerson[];
  problems: PeopleProblem[];
}

type AccountReader = Pick<ImportTransaction, "user">;

const ACCOUNT_FIELDS = {
  id: true,
  email: true,
  role: true,
  banned: true,
  banExpires: true,
  members: { select: { organizationId: true } },
} as const;

export async function readAccount(
  reader: AccountReader,
  id: string,
): Promise<PersonAccount | null> {
  return withoutTenantScope(
    "users: every membership of an imported person",
    async () =>
      reader.user.findUnique({ where: { id }, select: ACCOUNT_FIELDS }),
  );
}

async function readAccounts(
  people: readonly Person[],
): Promise<PersonAccount[]> {
  const accounts: PersonAccount[] = [];
  for (let start = 0; start < people.length; start += PEOPLE_PER_QUERY) {
    const part = people.slice(start, start + PEOPLE_PER_QUERY);
    const found = await withoutTenantScope(
      "users: every membership of the people of an import",
      async () =>
        prisma.user.findMany({
          where: {
            OR: [
              { id: { in: part.map(({ id }) => id) } },
              { email: { in: part.map(({ email }) => email) } },
            ],
          },
          select: ACCOUNT_FIELDS,
        }),
    );
    accounts.push(...found);
  }
  return accounts;
}

function isBlockedForGood({ banned, banExpires }: PersonAccount): boolean {
  return banned === true && banExpires === null;
}

export function blockRefusal(
  account: PersonAccount,
  { organizationId, actor }: PeopleImport,
): string | null {
  if (account.id === actor.id) {
    return "the person who runs the import cannot block themselves";
  }
  if (isGlobalAdmin(roleFromStored(account.role))) {
    return "a file cannot block an administrator of the app";
  }
  const isMemberElsewhere = account.members.some(
    (member) => member.organizationId !== organizationId,
  );
  return isMemberElsewhere && !isGlobalAdmin(actor.role)
    ? "the person is also a member of another organization, so only an administrator of the app can block them"
    : null;
}

export function actionForAccount(
  person: Person,
  account: PersonAccount,
  { organizationId, addMemberships }: PeopleImport,
): PersonAction {
  if (person.status === "blocked") {
    return isBlockedForGood(account) ? "skip" : "block";
  }
  if (isSuspended(account, new Date())) {
    return "still-blocked";
  }
  if (
    account.members.some((member) => member.organizationId === organizationId)
  ) {
    return "skip";
  }
  return addMemberships ? "finish" : "not-member";
}

function problemWithAccount(
  { action, account, person }: PlannedPerson,
  accountWithEmail: PersonAccount | undefined,
  context: PeopleImport,
): Omit<PeopleProblem, "row"> | null {
  if (accountWithEmail !== undefined && accountWithEmail.id !== person.id) {
    return {
      field: "email",
      message:
        "another account has this email, and it is not the account of this row. Remove the row and invite the person in the app",
    };
  }
  if (action !== "block" || account === null) {
    return null;
  }
  const message =
    blockRefusal(account, context) ??
    (context.sessionsCanEnd
      ? null
      : "secondary storage keeps sessions that this script cannot end, so the person cannot be blocked here");
  return message === null ? null : { field: "status", message };
}

export async function planPeople(
  people: readonly Person[],
  context: PeopleImport,
): Promise<PeoplePlan> {
  const accounts = await readAccounts(people);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const byEmail = new Map(accounts.map((account) => [account.email, account]));
  const planned: PlannedPerson[] = [];
  const problems: PeopleProblem[] = [];
  for (const person of people) {
    const account = byId.get(person.id) ?? null;
    const action =
      account === null ? "create" : actionForAccount(person, account, context);
    const next = { person, account, action };
    const problem = problemWithAccount(
      next,
      byEmail.get(person.email),
      context,
    );
    if (problem === null) {
      planned.push(next);
    } else {
      problems.push({ row: person.row, ...problem });
    }
  }
  return { planned, problems };
}
