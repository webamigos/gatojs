import { applyBan } from "@/features/users/services/commands/account-write";
import { lockUser } from "@/features/users/services/commands/row-locks";
import { auditSinks } from "@/server-registry.generated";
import { trackAudit, type AuditSink } from "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { isGlobalAdmin, USER_ROLES } from "@/shared/lib/auth/roles";
import { emitEvent, userEventOrigin } from "@/shared/lib/events";
import type { ImportTransaction } from "@/shared/lib/import/define-import";
import { runInImportScope } from "@/shared/lib/import/import-scope";
import { prisma } from "@/shared/lib/prisma";
import type { Person } from "./admin-import-users-file";
import {
  actionForAccount,
  ignoresHash,
  readAccount,
  refusalToChange,
  type PeopleImport,
  type PersonAccount,
  type PersonAction,
  type PlannedPerson,
} from "./admin-import-users-plan";

const BLOCKED_REASON = "Imported as blocked";
const CREDENTIAL_PROVIDER = "credential";

export class PersonChangedError extends Error {
  name = "PersonChangedError";
}

async function readUnchanged(
  tx: ImportTransaction,
  person: Person,
  actionFor: (account: PersonAccount) => PersonAction,
  context: PeopleImport,
): Promise<{ account: PersonAccount; action: PersonAction }> {
  const account = await readAccount(tx, person.id);
  if (account !== null) {
    const action = actionFor(account);
    if (refusalToChange(person, account, action, context) === null) {
      return { account, action };
    }
  }
  throw new PersonChangedError("the account changed during the import");
}

async function createAccount(person: Person): Promise<PersonAccount | null> {
  const { id, email, name, emailVerified, createdAt, status } = person;
  const data = {
    id,
    emailVerified,
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(status === "blocked"
      ? { banned: true, banReason: BLOCKED_REASON }
      : {}),
  };
  try {
    await runInImportScope({ dryRun: false }, () =>
      auth.api.createUser({
        body: { email, name, role: USER_ROLES.USER, data },
      }),
    );
    return null;
  } catch (error) {
    const madeByAnotherRun = await readAccount(prisma, id);
    if (madeByAnotherRun === null) {
      throw error;
    }
    return madeByAnotherRun;
  }
}

async function saveAccess(
  tx: ImportTransaction,
  { id, passwordHash, role }: Person,
  organizationId: string,
  hashIgnored: boolean,
): Promise<void> {
  if (passwordHash !== undefined && !hashIgnored) {
    await tx.account.create({
      data: {
        userId: id,
        accountId: id,
        providerId: CREDENTIAL_PROVIDER,
        password: passwordHash,
      },
    });
  }
  await tx.member.create({ data: { organizationId, userId: id, role } });
}

function sinksFor(
  row: number,
  { onAuditLost }: PeopleImport,
): readonly AuditSink[] {
  if (onAuditLost === undefined) {
    return auditSinks;
  }
  return auditSinks.map((sink: AuditSink): AuditSink => async (event) => {
    try {
      await sink(event);
    } catch (error) {
      onAuditLost(row, error);
    }
  });
}

async function auditPerson(
  { id, row }: Person,
  context: PeopleImport,
  entry: { action: string; newData: Record<string, string | null> },
): Promise<void> {
  await trackAudit(
    {
      organizationId: context.organizationId,
      actorUserId: context.actor.id,
      entityType: "user",
      entityId: id,
      channel: "SYSTEM",
      ...entry,
    },
    sinksFor(row, context),
  );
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

async function giveAccess(
  person: Person,
  context: PeopleImport,
): Promise<PlannedPerson> {
  const outcome = await prisma.$transaction(async (tx) => {
    // WHY: while the row is locked, nobody changes the email or adds a way to sign in or a membership.
    await lockUser(tx, person.id);
    const { account, action } = await readUnchanged(
      tx,
      person,
      (current) =>
        actionForAccount(person, current, { ...context, addMemberships: true }),
      context,
    );
    if (action !== "finish") {
      return { person, account, action, hashIgnored: false };
    }
    const hashIgnored = ignoresHash(person, account);
    await saveAccess(tx, person, context.organizationId, hashIgnored);
    return { person, account, action, hashIgnored };
  });
  if (outcome.action === "finish") {
    await auditImported(person, context);
  }
  return outcome;
}

// WHY: a suspension is an action of today and not old data, so it runs outside the import scope,
// where its event reaches the subscribers that end other access.
async function blockAccount(
  person: Person,
  account: PersonAccount,
  context: PeopleImport,
): Promise<boolean> {
  const userId = person.id;
  let deliverAfterCommit: () => Promise<void> = async () => undefined;
  const outcome = await applyBan({
    userId,
    reason: BLOCKED_REASON,
    banExpires: null,
    now: new Date(),
    actorIsSuperadmin: context.actor.role === USER_ROLES.SUPERADMIN,
    targetIsGlobalAdmin: isGlobalAdmin(roleFromStored(account.role)),
    replacesTimedBan: true,
    onApplied: async (tx) => {
      await readUnchanged(tx, person, () => "block", context);
      const { afterCommit } = await emitEvent(
        userEventOrigin({ userId: context.actor.id, impersonatedBy: null }),
        "users.banned",
        { userId, reason: BLOCKED_REASON, expiresAt: null },
        { tx },
      );
      deliverAfterCommit = afterCommit;
    },
  });
  if (outcome !== "applied") {
    return false;
  }
  await auditPerson(person, context, {
    action: "user.suspended",
    newData: { reason: BLOCKED_REASON, expiresAt: null },
  });
  await deliverAfterCommit();
  return true;
}

async function blockPerson(
  person: Person,
  account: PersonAccount,
  context: PeopleImport,
): Promise<PlannedPerson> {
  const blocked = { person, account, hashIgnored: false };
  if (await blockAccount(person, account, context)) {
    return { ...blocked, action: "block" };
  }
  const current = await readAccount(prisma, person.id);
  if (
    current !== null &&
    actionForAccount(person, current, context) === "skip"
  ) {
    return { ...blocked, action: "skip" };
  }
  throw new PersonChangedError("the account could not be blocked");
}

async function changeAccount(
  person: Person,
  account: PersonAccount,
  context: PeopleImport,
): Promise<PlannedPerson> {
  const action = actionForAccount(person, account, context);
  if (action === "finish") {
    return giveAccess(person, context);
  }
  return action === "block"
    ? blockPerson(person, account, context)
    : { person, account, action, hashIgnored: false };
}

export async function writePerson(
  planned: PlannedPerson,
  context: PeopleImport,
): Promise<PlannedPerson> {
  const { person } = planned;
  const account = planned.account ?? (await createAccount(person));
  if (account !== null) {
    return changeAccount(person, account, context);
  }
  if (person.status === "blocked") {
    await auditImported(person, context);
    return planned;
  }
  const outcome = await giveAccess(person, context);
  return outcome.action === "finish"
    ? { ...outcome, action: "create" }
    : outcome;
}
