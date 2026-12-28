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
  onAuditLost?: (row: number, error: unknown) => void;
}

export interface PersonAccount {
  id: string;
  email: string;
  role: string;
  banned: boolean | null;
  banExpires: Date | null;
  members: { organizationId: string }[];
  accounts: { id: string }[];
}

export interface PlannedPerson {
  person: Person;
  account: PersonAccount | null;
  action: PersonAction;
  hashIgnored: boolean;
}

type AccountProblem = Omit<PeopleProblem, "row">;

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
  accounts: { select: { id: true } },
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

function blockRefusal(
  account: PersonAccount,
  { organizationId, actor, sessionsCanEnd }: PeopleImport,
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
  if (isMemberElsewhere && !isGlobalAdmin(actor.role)) {
    return "the person is also a member of another organization, so only an administrator of the app can block them";
  }
  return sessionsCanEnd
    ? null
    : "secondary storage keeps sessions that this script cannot end, so the person cannot be blocked here";
}

// WHY: an old id can come from another app with the same source name, so the id alone does not
// prove that the account belongs to the person of the row.
export function refusalToChange(
  person: Person,
  account: PersonAccount,
  action: PersonAction,
  context: PeopleImport,
): AccountProblem | null {
  if (action !== "finish" && action !== "block") {
    return null;
  }
  if (account.email !== person.email) {
    return {
      field: "email",
      message: `the account of this sourceId has another email in the app: ${account.email}. For the same person write that email in the file. For somebody else use another source`,
    };
  }
  const message = action === "block" ? blockRefusal(account, context) : null;
  return message === null ? null : { field: "status", message };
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

// WHY: a password of the file may only open an account that an interrupted import left behind.
// Any way to sign in or any membership shows that somebody uses the account.
export function ignoresHash(
  { passwordHash }: Person,
  { accounts, members }: PersonAccount,
): boolean {
  return (
    passwordHash !== undefined && (accounts.length > 0 || members.length > 0)
  );
}

function planPerson(
  person: Person,
  account: PersonAccount | null,
  context: PeopleImport,
): PlannedPerson {
  if (account === null) {
    return { person, account, action: "create", hashIgnored: false };
  }
  const action = actionForAccount(person, account, context);
  const hashIgnored = action === "finish" && ignoresHash(person, account);
  return { person, account, action, hashIgnored };
}

function problemOf(
  { person, account, action }: PlannedPerson,
  accountWithEmail: PersonAccount | undefined,
  context: PeopleImport,
): AccountProblem | null {
  if (accountWithEmail !== undefined && accountWithEmail.id !== person.id) {
    return {
      field: "email",
      message:
        "another account has this email, and it is not the account of this row. Remove the row and invite the person in the app",
    };
  }
  return account === null
    ? null
    : refusalToChange(person, account, action, context);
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
    const next = planPerson(person, byId.get(person.id) ?? null, context);
    const problem = problemOf(next, byEmail.get(person.email), context);
    if (problem === null) {
      planned.push(next);
    } else {
      problems.push({ row: person.row, ...problem });
    }
  }
  return { planned, problems };
}
