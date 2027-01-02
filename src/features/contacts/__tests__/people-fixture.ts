import { setTimeout as pause } from "node:timers/promises";
import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { SAVED_AT } from "./contacts-fixture";

export const ANNA = {
  firstName: "Anna",
  lastName: "Nowak",
  email: "anna@northwind.example",
  phone: "555100",
};

export const ADDRESS = {
  street: "Lipowa 5",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
};

export const NO_ADDRESS = {
  street: null,
  postalCode: null,
  city: null,
  country: null,
};

export const NO_PERSONAL_DATA = {
  firstName: null,
  lastName: null,
  email: null,
  phone: null,
  ...NO_ADDRESS,
};

export const ERASED = {
  ...NO_PERSONAL_DATA,
  erasedAt: SAVED_AT,
  archivedAt: SAVED_AT,
};

export async function seedGroup(
  organizationId: string,
  name: string,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.companyGroup.create({
      data: { organizationId, name, nameKey: name.toLowerCase() },
      select: { id: true },
    }),
  );
  return id;
}

export async function seedPerson(
  organizationId: string,
  fields: Partial<Prisma.PersonUncheckedCreateInput>,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.person.create({
      data: {
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        ...fields,
        organizationId,
      },
      select: { id: true },
    }),
  );
  return id;
}

export async function linkPerson(
  organizationId: string,
  companyId: string,
  personId: string,
  jobTitle: string | null = null,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.companyPerson.create({
      data: { organizationId, companyId, personId, jobTitle },
    }),
  );
}

export function storedPerson(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.person.findFirst({ where: { id, archivedAt: anyArchiveState } }),
  );
}

export function storedPeople(organizationId: string): Promise<number> {
  return withoutTenantScope("test assertion", () =>
    prisma.person.count({
      where: { organizationId, archivedAt: anyArchiveState },
    }),
  );
}

export function storedLinks(
  where: { personId: string } | { companyId: string },
): Promise<{ companyId: string; personId: string; jobTitle: string | null }[]> {
  return withoutTenantScope("test assertion", () =>
    prisma.companyPerson.findMany({
      where,
      select: { companyId: true, personId: true, jobTitle: true },
      orderBy: { jobTitle: "asc" },
    }),
  );
}

export async function storedGroups(organizationId: string): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.companyGroup.findMany({
      where: { organizationId },
      select: { name: true },
      orderBy: { nameKey: "asc" },
    }),
  );
  return rows.map(({ name }) => name);
}

export async function contactsTables(): Promise<Record<string, unknown>> {
  const read = (table: string) =>
    prisma.$queryRawUnsafe(`SELECT * FROM ${table} ORDER BY id`);
  return withoutTenantScope("test assertion", async () => ({
    companies: await read("contact_companies"),
    people: await read("contact_people"),
    links: await read("contact_company_people"),
    entries: await read("contact_entries"),
    followUps: await read("contact_follow_ups"),
    reasons: await read("contact_follow_up_reasons"),
    groups: await read("contact_company_groups"),
  }));
}

const TIME_TO_REACH_THE_LOCK_MS = 400;

// WHY: the writes of "first" are not committed while the command runs, so a command without
// the lock reads the old rows. With the lock it waits for them.
export async function runWhileUncommitted<T>(
  first: (tx: DataScopeClient) => Promise<void>,
  command: () => Promise<T>,
): Promise<T> {
  const written = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  const other = withoutTenantScope("test: another request", () =>
    prisma.$transaction(async (tx) => {
      await first(tx);
      written.resolve();
      await commit.promise;
    }),
  );
  await Promise.race([written.promise, other]);
  const answer = command();
  await pause(TIME_TO_REACH_THE_LOCK_MS);
  commit.resolve();
  await other;
  return answer;
}
