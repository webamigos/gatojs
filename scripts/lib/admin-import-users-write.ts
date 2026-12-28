import { applyBan } from "@/features/users/services/commands/account-write";
import { trackAudit } from "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { isGlobalAdmin, USER_ROLES } from "@/shared/lib/auth/roles";
import type { ImportTransaction } from "@/shared/lib/import/define-import";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { Person } from "./admin-import-users-file";
import {
  actionForAccount,
  blockRefusal,
  readAccount,
  type PeopleImport,
  type PersonAccount,
  type PersonAction,
  type PlannedPerson,
} from "./admin-import-users-plan";

const BLOCKED_REASON = "Imported as blocked";
const CREDENTIAL_PROVIDER = "credential";
const PERSON_LOCK = "users.import";

export class PersonChangedError extends Error {
  name = "PersonChangedError";
}

function changedMeanwhile(): PersonChangedError {
  return new PersonChangedError("the account changed during the import");
}

async function lockPerson(
  tx: ImportTransaction,
  userId: string,
): Promise<void> {
  await withoutTenantScope(
    "users: one import at a time finishes a person",
    () =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${PERSON_LOCK}), hashtext(${userId}))`,
  );
}

async function createAccount(person: Person): Promise<void> {
  const { id, email, name, emailVerified, createdAt, status } = person;
  await auth.api.createUser({
    body: {
      email,
      name,
      role: USER_ROLES.USER,
      data: {
        id,
        emailVerified,
        ...(createdAt === undefined ? {} : { createdAt }),
        ...(status === "blocked"
          ? { banned: true, banReason: BLOCKED_REASON }
          : {}),
      },
    },
  });
}

async function addPasswordOnce(
  tx: ImportTransaction,
  { id, passwordHash }: Person,
): Promise<void> {
  if (passwordHash === undefined) {
    return;
  }
  const existing = await tx.account.count({
    where: { userId: id, providerId: CREDENTIAL_PROVIDER },
  });
  if (existing === 0) {
    await tx.account.create({
      data: {
        userId: id,
        accountId: id,
        providerId: CREDENTIAL_PROVIDER,
        password: passwordHash,
      },
    });
  }
}

async function giveAccess(
  person: Person,
  { organizationId }: PeopleImport,
): Promise<"finish" | "skip" | "still-blocked"> {
  return prisma.$transaction(async (tx) => {
    await lockPerson(tx, person.id);
    const account = await readAccount(tx, person.id);
    if (account === null) {
      throw changedMeanwhile();
    }
    if (isSuspended(account, new Date())) {
      return "still-blocked";
    }
    if (
      account.members.some((member) => member.organizationId === organizationId)
    ) {
      return "skip";
    }
    await addPasswordOnce(tx, person);
    await tx.member.create({
      data: { organizationId, userId: person.id, role: person.role },
    });
    return "finish";
  });
}

async function auditPerson(
  { id }: Person,
  { organizationId, actor }: PeopleImport,
  entry: { action: string; newData: Record<string, string | null> },
): Promise<void> {
  await trackAudit({
    organizationId,
    actorUserId: actor.id,
    entityType: "user",
    entityId: id,
    ...entry,
  });
}

async function auditImported(
  person: Person,
  context: PeopleImport,
): Promise<void> {
  const { role, status } = person;
  await auditPerson(person, context, {
    action: "user.imported",
    newData: { role, status },
  });
}

async function finishPerson(
  person: Person,
  context: PeopleImport,
): Promise<PersonAction> {
  const result = await giveAccess(person, context);
  if (result === "finish") {
    await auditImported(person, context);
  }
  return result;
}

async function assertMayStillBlock(
  tx: ImportTransaction,
  userId: string,
  context: PeopleImport,
): Promise<void> {
  const account = await readAccount(tx, userId);
  if (account === null || blockRefusal(account, context) !== null) {
    throw changedMeanwhile();
  }
}

async function blockPerson(
  person: Person,
  account: PersonAccount,
  context: PeopleImport,
): Promise<PersonAction> {
  const outcome = await applyBan({
    userId: person.id,
    reason: BLOCKED_REASON,
    banExpires: null,
    now: new Date(),
    actorIsSuperadmin: context.actor.role === USER_ROLES.SUPERADMIN,
    targetIsGlobalAdmin: isGlobalAdmin(roleFromStored(account.role)),
    replacesTimedBan: true,
    onApplied: (tx) => assertMayStillBlock(tx, person.id, context),
  });
  if (outcome === "applied") {
    await auditPerson(person, context, {
      action: "user.suspended",
      newData: { reason: BLOCKED_REASON, expiresAt: null },
    });
    return "block";
  }
  const current = await readAccount(prisma, person.id);
  if (
    current !== null &&
    actionForAccount(person, current, context) === "skip"
  ) {
    return "skip";
  }
  throw changedMeanwhile();
}

async function changeAccount(
  person: Person,
  account: PersonAccount,
  context: PeopleImport,
): Promise<PersonAction> {
  const action = actionForAccount(person, account, context);
  if (action === "finish") {
    return finishPerson(person, context);
  }
  return action === "block" ? blockPerson(person, account, context) : action;
}

async function createPerson(
  person: Person,
  context: PeopleImport,
): Promise<PersonAction> {
  try {
    await createAccount(person);
  } catch (error) {
    const account = await readAccount(prisma, person.id);
    if (account === null) {
      throw error;
    }
    return changeAccount(person, account, context);
  }
  if (person.status === "blocked") {
    await auditImported(person, context);
    return "create";
  }
  const result = await finishPerson(person, context);
  return result === "finish" ? "create" : result;
}

export async function writePerson(
  { person, account, action }: PlannedPerson,
  context: PeopleImport,
): Promise<PersonAction> {
  if (account === null) {
    return createPerson(person, context);
  }
  return action === "finish" || action === "block"
    ? changeAccount(person, account, context)
    : action;
}
