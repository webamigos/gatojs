import type { Prisma } from "@/generated/prisma/client";
import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { AuditEvent } from "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { vi } from "vitest";

type GetSession = typeof auth.api.getSession;

export interface Person {
  id: string;
  role: "user" | "superadmin";
}

export interface World {
  olga: Person;
  marek: Person;
  celina: Person;
  support: Person;
  orgA: string;
  orgB: string;
}

export const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

export const NOW = new Date("2027-03-01T10:00:00.000Z");
export const SAVED_AT = new Date("2027-03-01T09:00:00.000Z");
export const SAVED_VERSION = "2027-03-01T09:00:00.000Z";

export const REDIRECT_TO_SIGN_IN = {
  digest: "NEXT_REDIRECT;replace;/sign-in;307;",
};
export const PAGE_NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

export const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
export const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};
export const NOT_FOUND = {
  success: false,
  code: "core.record-not-found",
  error: "The record was not found",
};
export const OWNER_NOT_MEMBER = {
  success: false,
  code: "contacts.owner-not-member",
  error: "This person does not belong to the organization",
};
export const SAVE_FAILED = {
  success: false,
  code: "contacts.save-failed",
  error: "The change could not be saved. Try again",
};
export const RECORD_CHANGED = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
};
export const COMPANY_NOT_FOUND = {
  success: false,
  code: "contacts.company-not-found",
  error: "There is no such company",
};
export const PERSON_NOT_FOUND = {
  success: false,
  code: "contacts.person-not-found",
  error: "There is no such person",
};
export const PERSON_ERASED = {
  success: false,
  code: "contacts.person-erased",
  error: "The data of this person was removed",
};
export const PERSON_NOT_LINKED = {
  success: false,
  code: "contacts.person-not-linked",
  error: "This person is not linked to the company",
};
export const GROUP_NOT_FOUND = {
  success: false,
  code: "contacts.group-not-found",
  error: "There is no such group",
};
export const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

export const audits: AuditEvent[] = [];
export const received: AnyDomainEvent[] = [];

function recorderOf(event: string) {
  return {
    id: `contacts.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordTraces(): void {
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "contacts",
    value: {
      "contacts.company-created": recorderOf("created"),
      "contacts.company-updated": recorderOf("updated"),
      "contacts.company-archived": recorderOf("archived"),
      "contacts.company-restored": recorderOf("restored"),
      "contacts.person-created": recorderOf("person-created"),
      "contacts.person-updated": recorderOf("person-updated"),
      "contacts.person-archived": recorderOf("person-archived"),
      "contacts.person-restored": recorderOf("person-restored"),
      "contacts.person-linked": recorderOf("person-linked"),
      "contacts.person-unlinked": recorderOf("person-unlinked"),
      "contacts.person-erased": recorderOf("person-erased"),
      "contacts.entry-added": recorderOf("entry-added"),
      "contacts.entry-updated": recorderOf("entry-updated"),
      "contacts.entry-deleted": recorderOf("entry-deleted"),
      "contacts.follow-up-added": recorderOf("follow-up-added"),
      "contacts.follow-up-updated": recorderOf("follow-up-updated"),
      "contacts.follow-up-closed": recorderOf("follow-up-closed"),
      "contacts.follow-up-reason-saved": recorderOf("reason-saved"),
      "contacts.follow-up-reason-deleted": recorderOf("reason-deleted"),
      "contacts.group-saved": recorderOf("group-saved"),
      "contacts.group-deleted": recorderOf("group-deleted"),
    },
  });
}

export function forgetTraces(): void {
  audits.length = 0;
  received.length = 0;
}

function setSession(value: object | null): void {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => value) as unknown as GetSession,
  );
}

export function signOut(): void {
  setSession(null);
}

export async function signInAs(
  { id, role }: Person,
  organizationId: string,
  impersonatedBy: string | null = null,
): Promise<void> {
  const session = await createSession({
    userId: id,
    activeOrganizationId: organizationId,
  });
  setSession({
    user: { id, role },
    session: {
      id: session.id,
      activeOrganizationId: organizationId,
      impersonatedBy,
    },
  });
}

async function person(
  name: string,
  role: Person["role"] = "user",
): Promise<Person> {
  const { id } = await createUser({ email: `${name}@example.com`, role });
  return { id, role };
}

export async function createWorld(): Promise<World> {
  await resetDatabase();
  signOut();
  const olga = await person("olga");
  const marek = await person("marek");
  const celina = await person("celina");
  const support = await person("support", "superadmin");
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: olga.id, role: "owner" },
      { userId: marek.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: celina.id, role: "owner" }],
  });
  return { olga, marek, celina, support, orgA: orgA.id, orgB: orgB.id };
}

export async function giveRole(
  { id }: Person,
  organizationId: string,
  role: string,
): Promise<void> {
  await prisma.member.updateMany({
    where: { userId: id, organizationId },
    data: { role },
  });
}

export async function leaveOrganization(
  { id }: Person,
  organizationId: string,
): Promise<void> {
  await prisma.member.deleteMany({ where: { userId: id, organizationId } });
}

export async function seedCompany(
  organizationId: string,
  name: string,
  fields: Partial<Prisma.CompanyUncheckedCreateInput> = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.company.create({
      data: {
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        ...fields,
        organizationId,
        name,
      },
      select: { id: true },
    }),
  );
  return id;
}

export function storedCompany(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.company.findFirst({ where: { id, archivedAt: anyArchiveState } }),
  );
}

export async function storedNames(organizationId: string): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.company.findMany({
      where: { organizationId, archivedAt: anyArchiveState },
      select: { name: true },
      orderBy: { name: "asc" },
    }),
  );
  return rows.map(({ name }) => name);
}

type ContactTable =
  | "contact_companies"
  | "contact_people"
  | "contact_company_people"
  | "contact_entries"
  | "contact_follow_ups"
  | "contact_follow_up_reasons"
  | "contact_company_groups";

export async function refuseWrites(
  table: ContactTable = "contact_companies",
  writes = "INSERT OR UPDATE",
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_contacts_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_contacts_write BEFORE ${writes} ON ${table}
     FOR EACH ROW EXECUTE FUNCTION refuse_contacts_write()`,
  );
}

export async function refuseCommitsOf(table: ContactTable): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_contacts_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this commit'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE CONSTRAINT TRIGGER refuse_contacts_commit
     AFTER INSERT OR UPDATE OR DELETE ON ${table}
     DEFERRABLE INITIALLY DEFERRED
     FOR EACH ROW EXECUTE FUNCTION refuse_contacts_write()`,
  );
}

export async function allowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_contacts_write() CASCADE",
  );
}
