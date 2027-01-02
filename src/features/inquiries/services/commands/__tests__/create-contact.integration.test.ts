import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { ORG_A } from "../../../__tests__/inquiries-data";
import {
  confirmationOf,
  createWorld,
  NOW,
  received,
  recordEvents,
  SAVED_AT,
  seedForm,
  sentEvents,
  signInAs,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  ALREADY_LINKED,
  contactInput,
  dropSlowWrites,
  linkOf,
  recordContactEvents,
  SAVED,
  seedCompany,
  seedPerson,
  slowDownWrites,
  storedCompany,
  storedLinks,
  storedPeople,
  storedPerson,
} from "../../../__tests__/inquiry-contact-fixture";
import {
  seedInquiry,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { createContactCommand } from "../create-contact-command";

let world: World;
let formId: string;
let id: string;

async function added(fields: Parameters<typeof contactInput>[1] = {}) {
  expect(await createContactCommand(contactInput(id, fields))).toEqual(SAVED);
  const { personId, companyId } = await linkOf(id);
  return { personId: personId ?? "", companyId: companyId ?? "" };
}

beforeAll(() => {
  recordEvents();
  recordContactEvents();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  id = await seedInquiry(ORG_A, formId);
  await signInAs(world.marek, ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  await dropSlowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adding the sender to contacts", () => {
  it("adds one person with the cleaned fields, and links the inquiry", async () => {
    const before = await storedInquiry(id);

    const { personId } = await added({
      firstName: " Anna ",
      lastName: " Nowak ",
      email: "Anna@Example.com",
      phone: " 555100 ",
    });

    expect(await storedPerson(personId)).toEqual({
      id: personId,
      organizationId: ORG_A,
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@example.com",
      phone: "555100",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
      archivedById: null,
      erasedAt: null,
    });
    expect(await storedPeople(ORG_A)).toBe(1);
    expect(await storedInquiry(id)).toEqual({
      ...before,
      personId,
      updatedAt: NOW,
    });
  });

  it("without a company links the person to none, also when one was typed in the form", async () => {
    const { personId } = await added();

    expect(await storedLinks({ personId })).toEqual([]);
    expect(
      await prisma.company.count({ where: { organizationId: ORG_A } }),
    ).toBe(0);
    expect(sentEvents()).toEqual([
      { name: "contacts.person-created", payload: { personId } },
      {
        name: "inquiries.contact-linked",
        payload: { inquiryId: id, personId, companyId: null },
      },
    ]);
  });

  it("can have one name, no email and no phone", async () => {
    const { personId } = await added({ firstName: "", email: "", phone: null });

    expect(await storedPerson(personId)).toMatchObject({
      firstName: null,
      lastName: "Nowak",
      email: null,
      phone: null,
    });
  });

  it("adds a new company that belongs to the one who adds it", async () => {
    const { personId, companyId } = await added({
      company: { kind: "new", name: " Northwind " },
    });

    expect(await storedCompany(companyId)).toMatchObject({
      organizationId: ORG_A,
      name: "Northwind",
      ownerId: world.marek.id,
      archivedAt: null,
    });
    expect(await storedLinks({ companyId })).toEqual([
      { companyId, personId, jobTitle: null },
    ]);
    expect(received).toHaveLength(4);
    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        { name: "contacts.company-created", payload: { companyId } },
        { name: "contacts.person-created", payload: { personId } },
        {
          name: "contacts.person-linked",
          payload: { companyId, personId },
        },
        {
          name: "inquiries.contact-linked",
          payload: { inquiryId: id, personId, companyId },
        },
      ]),
    );
    expect(JSON.stringify(received)).not.toMatch(/anna|nowak|northwind|600/i);
  });

  it("links the person to a company that is there, and does not change it", async () => {
    const northwind = await seedCompany(ORG_A, "Northwind", {
      ownerId: world.olga.id,
    });
    const before = await storedCompany(northwind);

    const { personId, companyId } = await added({
      company: { kind: "existing", id: northwind },
    });

    expect(companyId).toBe(northwind);
    expect(await storedCompany(northwind)).toEqual(before);
    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId, jobTitle: null },
    ]);
    expect(received).toHaveLength(3);
    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        { name: "contacts.person-created", payload: { personId } },
        {
          name: "contacts.person-linked",
          payload: { companyId: northwind, personId },
        },
        {
          name: "inquiries.contact-linked",
          payload: { inquiryId: id, personId, companyId: northwind },
        },
      ]),
    );
  });

  it("adds a second person with the same email when somebody decides so", async () => {
    await seedPerson(ORG_A, {
      lastName: "Nowak",
      email: "anna@example.com",
      createdAt: SAVED_AT,
    });

    await added();

    expect(await storedPeople(ORG_A)).toBe(2);
  });

  it("in service mode gives a new company no owner, because support is not a member", async () => {
    await signInAs(world.support, ORG_A);

    expect(
      await createContactCommand(
        contactInput(id, { company: { kind: "new", name: "Northwind" } }),
        confirmationOf(ORG_A),
      ),
    ).toEqual(SAVED);

    const { companyId } = await linkOf(id);
    expect(await storedCompany(companyId ?? "")).toMatchObject({
      name: "Northwind",
      ownerId: null,
    });
  });
});

describe("adding the same sender twice", () => {
  const NEW_COMPANY = { company: { kind: "new", name: "Northwind" } } as const;

  it("one after another leaves one person and one company", async () => {
    await added(NEW_COMPANY);

    expect(await createContactCommand(contactInput(id, NEW_COMPANY))).toEqual(
      ALREADY_LINKED,
    );
    expect(await storedPeople(ORG_A)).toBe(1);
    expect(
      await prisma.company.count({ where: { organizationId: ORG_A } }),
    ).toBe(1);
    expect(received).toHaveLength(4);
  });

  it("at the same moment leaves one person and one company", async () => {
    await slowDownWrites("contact_people");

    const results = await Promise.all([
      createContactCommand(contactInput(id, NEW_COMPANY)),
      createContactCommand(contactInput(id, NEW_COMPANY)),
    ]);

    expect(results).toContainEqual(SAVED);
    expect(results).toContainEqual(ALREADY_LINKED);
    expect(await storedPeople(ORG_A)).toBe(1);
    expect(
      await prisma.company.count({ where: { organizationId: ORG_A } }),
    ).toBe(1);
    expect(received).toHaveLength(4);
  });

  it("does not stop the sender of another inquiry", async () => {
    const other = await seedInquiry(ORG_A, formId);

    await added();

    expect(await createContactCommand(contactInput(other))).toEqual(SAVED);
    expect(await storedPeople(ORG_A)).toBe(2);
  });
});
