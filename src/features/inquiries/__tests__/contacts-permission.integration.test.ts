import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { contacts: { permissions: { "contacts.edit": ["owner"] } } },
  },
}));
vi.mock("next/headers", async () => (await import("./next-mocks")).nextHeaders);
vi.mock(
  "next-intl/server",
  async () => (await import("./next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("./next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { createContactCommand } from "../services/commands/create-contact-command";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { listContactMatchesQuery } from "../services/queries/list-contact-matches-query";
import { ORG_A } from "./inquiries-data";
import {
  createWorld,
  DENIED,
  received,
  recordEvents,
  seedForm,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./inquiries-fixture";
import {
  contactInput,
  SAVED,
  seedPerson,
  storedWithContacts,
} from "./inquiry-contact-fixture";
import { seedInquiry } from "./inquiry-work-fixture";

let world: World;
let id: string;
let personId: string;

const attempts: [string, (inquiryId: string) => Promise<unknown>][] = [
  [
    "link-contact",
    (inquiryId) =>
      linkContactCommand({ id: inquiryId, personId, companyId: null }),
  ],
  [
    "create-contact",
    (inquiryId) =>
      createContactCommand(
        contactInput(inquiryId, {
          company: { kind: "new", name: "Northwind" },
        }),
      ),
  ],
];

beforeAll(recordEvents);

beforeEach(async () => {
  world = await createWorld();
  id = await seedInquiry(ORG_A, await seedForm(ORG_A));
  personId = await seedPerson(ORG_A, {
    lastName: "Nowak",
    email: "anna@example.com",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(attempts)(
  "%s is denied to a person who may edit inquiries and not contacts",
  async (_name, attempt) => {
    await signInAs(world.marek, ORG_A);
    const before = await storedWithContacts(id);

    expect(await attempt(id)).toEqual(DENIED);
    expect(await attempt(UNKNOWN_ID)).toEqual(DENIED);

    expect(await storedWithContacts(id)).toEqual(before);
    expect(received).toEqual([]);
  },
);

it.each(attempts)("%s is allowed with both rights", async (_name, attempt) => {
  await signInAs(world.olga, ORG_A);

  expect(await attempt(id)).toEqual(SAVED);
});

it("contacts are offered only to a person who may edit them", async () => {
  await signInAs(world.marek, ORG_A);
  expect(await listContactMatchesQuery("anna@example.com")).toEqual([]);

  await signInAs(world.olga, ORG_A);
  expect(await listContactMatchesQuery("anna@example.com")).toMatchObject([
    { personId },
  ]);
});
