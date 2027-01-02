import { randomInt } from "node:crypto";
import { vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { moduleSubscribers } from "@/server-registry.generated";
import { auth } from "@/shared/lib/auth";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import type { SubmitInquiryInput } from "../contracts/inquiry.schemas";
import { FORM_FIELDS, KEY, ORG_A, ORG_B } from "./inquiries-data";
import { request } from "./next-mocks";

export interface Person {
  id: string;
  role: "user" | "superadmin";
}

export interface World {
  olga: Person;
  paula: Person;
  marek: Person;
  celina: Person;
  support: Person;
}

export const NOW = new Date("2027-03-01T10:00:00.000Z");
export const SAVED_AT = new Date("2027-03-01T09:00:00.000Z");
export const SAVED_VERSION = "2027-03-01T09:00:00.000Z";
export const OLD_VERSION = "2027-03-01T08:59:59.999Z";
export const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";
export const FORM_KEY = /^[A-Za-z0-9_-]{21}[AQgw]$/;
export const SENT = { success: true };

export const REDIRECT_TO_SIGN_IN = {
  digest: "NEXT_REDIRECT;replace;/sign-in;307;",
};
export const PAGE_NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

export function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const DENIED = refused("core.denied", "You do not have permission");
export const INVALID_INPUT = refused("core.invalid-input", "Invalid data");
export const NOT_FOUND = refused(
  "core.record-not-found",
  "The record was not found",
);
export const RECORD_CHANGED = refused(
  "core.record-changed",
  "Somebody saved this record first. Your changes are not saved.",
);
export const CONFIRMATION_REQUIRED = refused(
  "core.service-mode-confirmation-required",
  "Confirm the change in service mode",
);
export const SAVE_FAILED = refused("inquiries.save-failed", "Could not save");
export const OWNER_NOT_MEMBER = refused(
  "inquiries.owner-not-member",
  "This person does not belong to the organization",
);
export const FORM_CLOSED = refused(
  "inquiries.form-closed",
  "This form is closed",
);
export const TOO_MANY = refused(
  "inquiries.too-many",
  "Too many inquiries. Try again later",
);

export function confirmationOf(organizationId: string) {
  return { serviceModeConfirmed: true, organizationId };
}

export const received: AnyDomainEvent[] = [];

function recorderOf(event: string) {
  return {
    id: `inquiries.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordEvents(): void {
  (moduleSubscribers as unknown as object[]).push({
    module: "inquiries",
    value: {
      "inquiries.form-changed": recorderOf("form-changed"),
      "inquiries.received": recorderOf("received"),
      "inquiries.status-changed": recorderOf("status-changed"),
      "inquiries.assigned": recorderOf("assigned"),
      "inquiries.note-saved": recorderOf("note-saved"),
      "inquiries.contact-linked": recorderOf("contact-linked"),
      "inquiries.settings-changed": recorderOf("settings-changed"),
    },
  });
}

export function sentEvents(): { name: string; payload: unknown }[] {
  return received.map(({ name, payload }) => ({ name, payload }));
}

function setSession(value: object | null): void {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => value) as unknown as typeof auth.api.getSession,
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
    session: {
      id: session.id,
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  });
}

// WHY: counters of the limits outlive a test, so every visitor has an address of its own.
export function comeFromNewAddress(): void {
  request.headers = new Headers({
    "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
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
  received.length = 0;
  signOut();
  comeFromNewAddress();
  await resetDatabase();
  const olga = await person("olga");
  const paula = await person("paula");
  const marek = await person("marek");
  const celina = await person("celina");
  const support = await person("support", "superadmin");
  await prisma.organization.create({
    data: {
      id: ORG_A,
      name: "Alfa",
      slug: "alfa",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: {
        create: [
          { userId: olga.id, role: "owner" },
          { userId: paula.id, role: "admin" },
          { userId: marek.id, role: "member" },
        ],
      },
    },
  });
  await prisma.organization.create({
    data: {
      id: ORG_B,
      name: "Beta",
      slug: "beta",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: { create: [{ userId: celina.id, role: "owner" }] },
    },
  });
  return { olga, paula, marek, celina, support };
}

export async function seedForm(
  organizationId: string,
  fields: Partial<Prisma.InquiryFormUncheckedCreateInput> = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.inquiryForm.create({
      data: {
        ...FORM_FIELDS,
        key: KEY,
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

export async function changeStoredForm(
  id: string,
  data: Prisma.InquiryFormUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.inquiryForm.updateMany({ where: { id }, data }),
  );
}

export function storedForms() {
  return withoutTenantScope("test assertion", () =>
    prisma.inquiryForm.findMany({ orderBy: { id: "asc" } }),
  );
}

export function storedForm(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.inquiryForm.findFirstOrThrow({ where: { id } }),
  );
}

export function storedInquiries() {
  return withoutTenantScope("test assertion", () =>
    prisma.inquiry.findMany({ orderBy: { id: "asc" } }),
  );
}

export async function savedEmails(): Promise<(string | null)[]> {
  return (await storedInquiries()).map(({ email }) => email);
}

export function inquiryInput(
  fields: Partial<SubmitInquiryInput> = {},
): SubmitInquiryInput {
  return {
    version: SAVED_VERSION,
    openedAt: new Date("2027-03-01T09:59:00.000Z").getTime(),
    trap: "",
    email: "anna@example.com",
    name: "Anna Nowak",
    phone: "+48 600 700 800",
    company: "Northwind",
    message: "How much is the cable?",
    hasConsent: true,
    ...fields,
  };
}

const TABLES = ["inquiry_forms", "inquiries", "inquiry_settings"];

async function createRefusal(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_inquiries_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
}

export async function refuseWrites(): Promise<void> {
  await createRefusal();
  for (const table of TABLES) {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_inquiries_write BEFORE INSERT OR UPDATE ON ${table}
       FOR EACH ROW EXECUTE FUNCTION refuse_inquiries_write()`,
    );
  }
}

export async function refuseCommits(): Promise<void> {
  await createRefusal();
  for (const table of TABLES) {
    await prisma.$executeRawUnsafe(
      `CREATE CONSTRAINT TRIGGER refuse_inquiries_write AFTER INSERT OR UPDATE ON ${table}
       DEFERRABLE INITIALLY DEFERRED
       FOR EACH ROW EXECUTE FUNCTION refuse_inquiries_write()`,
    );
  }
}

export async function allowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_inquiries_write() CASCADE",
  );
}
