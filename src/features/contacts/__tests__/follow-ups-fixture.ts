import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { createUser } from "@/test/integration/database";
import { type Person, SAVED_AT } from "./contacts-fixture";

// WHY: in Warsaw it is already 2027-03-02, so a day counted in UTC is a wrong one.
export const LATE_EVENING = new Date("2027-03-01T23:30:00.000Z");

export const REASON_NOT_FOUND = {
  success: false,
  code: "contacts.reason-not-found",
  error: "There is no such reason",
};
export const REASON_IN_USE = {
  success: false,
  code: "contacts.reason-in-use",
  error: "This reason is used. Change it in the follow-ups first.",
};
export const REASON_NAME_TAKEN = {
  success: false,
  code: "contacts.reason-name-taken",
  error: "A reason with this name already exists",
};
export const ASSIGNEE_NOT_MEMBER = {
  success: false,
  code: "contacts.assignee-not-member",
  error: "This person is no longer in the organization.",
};
export const FOLLOW_UP_CLOSED = {
  success: false,
  code: "contacts.follow-up-closed",
  error: "This follow-up is already closed.",
};

export const CLOSED = { closedAt: SAVED_AT, outcome: "done" };

export async function setTimezone(
  organizationId: string,
  timezone: string,
): Promise<void> {
  await prisma.organization.update({
    where: { id: organizationId },
    data: { timezone },
  });
}

export async function joinOrganization(
  organizationId: string,
  name: string,
): Promise<Person> {
  const { id } = await createUser({ email: `${name}@example.com` });
  await prisma.member.create({
    data: { organizationId, userId: id, role: "member" },
  });
  return { id, role: "user" };
}

export async function seedReason(
  organizationId: string,
  name: string,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.followUpReason.create({
      data: { organizationId, name, nameKey: name.toLowerCase() },
      select: { id: true },
    }),
  );
  return id;
}

type FollowUpFields = Omit<
  Partial<Prisma.FollowUpUncheckedCreateInput>,
  "dueOn"
>;

export async function seedFollowUp(
  organizationId: string,
  dueOn: string,
  fields: FollowUpFields,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.followUp.create({
      data: {
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        ...fields,
        organizationId,
        dueOn: new Date(`${dueOn}T00:00:00.000Z`),
      },
      select: { id: true },
    }),
  );
  return id;
}

export function storedFollowUp(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.followUp.findFirst({ where: { id } }),
  );
}

export function storedFollowUps(organizationId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.followUp.findMany({
      where: { organizationId },
      orderBy: [{ dueOn: "asc" }, { id: "asc" }],
    }),
  );
}

export async function notesAbout(personId: string): Promise<(string | null)[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.followUp.findMany({
      where: { personId },
      select: { note: true },
      orderBy: { note: "asc" },
    }),
  );
  return rows.map(({ note }) => note);
}

export async function storedReasons(organizationId: string): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.followUpReason.findMany({
      where: { organizationId },
      select: { name: true },
      orderBy: { nameKey: "asc" },
    }),
  );
  return rows.map(({ name }) => name);
}
