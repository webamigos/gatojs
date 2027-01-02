import { contactsTables } from "@/features/contacts/__tests__/people-fixture";
import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import type { CreateContactInput } from "../contracts/inquiry.schemas";
import { received, refused } from "./inquiries-fixture";
import { storedInquiry } from "./inquiry-work-fixture";

export {
  COMPANY_NOT_FOUND,
  PERSON_ERASED,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  seedCompany,
  storedCompany,
} from "@/features/contacts/__tests__/contacts-fixture";
export {
  contactsTables,
  ERASED,
  linkPerson,
  seedPerson,
  storedLinks,
  storedPeople,
  storedPerson,
} from "@/features/contacts/__tests__/people-fixture";

export const SAVED = { success: true };

export const ALREADY_LINKED = refused(
  "inquiries.already-linked",
  "This inquiry already has a person from contacts",
);

export function contactInput(
  id: string,
  fields: Partial<CreateContactInput> = {},
): CreateContactInput {
  return {
    id,
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
    phone: "+48 600 700 800",
    company: { kind: "none" },
    ...fields,
  };
}

const CONTACT_EVENTS = [
  "contacts.company-created",
  "contacts.person-created",
  "contacts.person-linked",
];

export function recordContactEvents(): void {
  const recorderOf = (event: string) => ({
    id: `contacts.record-for-inquiries-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "contacts",
    value: Object.fromEntries(
      CONTACT_EVENTS.map((event) => [event, recorderOf(event)]),
    ),
  });
}

export async function linkOf(
  inquiryId: string,
): Promise<{ personId: string | null; companyId: string | null }> {
  const { personId, companyId } = await storedInquiry(inquiryId);
  return { personId, companyId };
}

export async function storedWithContacts(inquiryId: string) {
  return {
    inquiry: await storedInquiry(inquiryId),
    contacts: await contactsTables(),
  };
}

// WHY: both requests read the inquiry before the first one writes, so without a lock both save.
export async function slowDownWrites(
  table: "inquiries" | "contact_people",
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION slow_inquiries_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER slow_inquiries_write BEFORE INSERT OR UPDATE ON ${table}
     FOR EACH ROW EXECUTE FUNCTION slow_inquiries_write()`,
  );
}

export async function dropSlowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS slow_inquiries_write() CASCADE",
  );
}
