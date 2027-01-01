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
  error: "The company could not be saved. Try again",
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
): Promise<void> {
  const session = await createSession({
    userId: id,
    activeOrganizationId: organizationId,
  });
  setSession({
    user: { id, role },
    session: { id: session.id, activeOrganizationId: organizationId },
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

export async function refuseWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_company_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_company_write BEFORE INSERT OR UPDATE ON contact_companies
     FOR EACH ROW EXECUTE FUNCTION refuse_company_write()`,
  );
}

export async function allowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_company_write() CASCADE",
  );
}
