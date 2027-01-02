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
import { ORG_A, ORG_B, OTHER_KEY } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  NOW,
  received,
  recordEvents,
  SAVED_AT,
  seedForm,
  sentEvents,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  ALREADY_LINKED,
  COMPANY_NOT_FOUND,
  contactsTables,
  dropSlowWrites,
  ERASED,
  linkOf,
  linkPerson,
  PERSON_ERASED,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  recordContactEvents,
  SAVED,
  seedCompany,
  seedPerson,
  slowDownWrites,
  storedWithContacts,
} from "../../../__tests__/inquiry-contact-fixture";
import {
  INQUIRY_NOT_FOUND,
  seedInquiry,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { linkContactCommand } from "../link-contact-command";

let world: World;
let formId: string;
let id: string;
let anna: string;
let northwind: string;

function link(
  personId: string,
  companyId: string | null = null,
  inquiryId = id,
) {
  return linkContactCommand({ id: inquiryId, personId, companyId });
}

async function expectRefused(
  attempt: () => Promise<unknown>,
  refusal: object,
  inquiryId = id,
): Promise<void> {
  const before = await storedWithContacts(inquiryId);
  expect(await attempt()).toEqual(refusal);
  expect(await storedWithContacts(inquiryId)).toEqual(before);
  expect(received).toEqual([]);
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
  anna = await seedPerson(ORG_A, { firstName: "Anna", lastName: "Nowak" });
  northwind = await seedCompany(ORG_A, "Northwind");
  await linkPerson(ORG_A, northwind, anna);
  await signInAs(world.marek, ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  await dropSlowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("linking an inquiry to a person", () => {
  it("saves only the person, and changes nothing in contacts", async () => {
    const before = await storedWithContacts(id);

    expect(await link(anna)).toEqual(SAVED);

    expect(await storedWithContacts(id)).toEqual({
      contacts: before.contacts,
      inquiry: { ...before.inquiry, personId: anna, updatedAt: NOW },
    });
    expect(sentEvents()).toEqual([
      {
        name: "inquiries.contact-linked",
        payload: { inquiryId: id, personId: anna, companyId: null },
      },
    ]);
  });

  it("saves the company too, when the person is linked to it", async () => {
    const before = await contactsTables();

    expect(await link(anna, northwind)).toEqual(SAVED);

    expect(await linkOf(id)).toEqual({ personId: anna, companyId: northwind });
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([
      expect.objectContaining({
        name: "inquiries.contact-linked",
        organizationId: ORG_A,
        actorUserId: world.marek.id,
        payload: { inquiryId: id, personId: anna, companyId: northwind },
      }),
    ]);
  });

  it("leaves the other inquiries with the same email", async () => {
    const other = await seedInquiry(ORG_A, formId);

    expect(await link(anna)).toEqual(SAVED);

    expect(await linkOf(other)).toEqual({ personId: null, companyId: null });
  });
});

describe("a person who cannot be linked", () => {
  it("is from another organization, archived or unknown", async () => {
    const foreign = await seedPerson(ORG_B, { lastName: "Foreign" });
    const archived = await seedPerson(ORG_A, {
      lastName: "Old",
      archivedAt: SAVED_AT,
    });

    for (const personId of [foreign, archived, UNKNOWN_ID]) {
      await expectRefused(() => link(personId), PERSON_NOT_FOUND);
    }
  });

  it("has no personal data", async () => {
    const erased = await seedPerson(ORG_A, ERASED);

    await expectRefused(() => link(erased), PERSON_ERASED);
  });

  it("is not linked to the chosen company", async () => {
    const contoso = await seedCompany(ORG_A, "Contoso");

    await expectRefused(() => link(anna, contoso), PERSON_NOT_LINKED);
  });

  it("comes with a company that is foreign, archived or unknown", async () => {
    const foreign = await seedCompany(ORG_B, "Foreign");
    const archived = await seedCompany(ORG_A, "Old", { archivedAt: SAVED_AT });
    await linkPerson(ORG_A, archived, anna);

    for (const companyId of [foreign, archived, UNKNOWN_ID]) {
      await expectRefused(() => link(anna, companyId), COMPANY_NOT_FOUND);
    }
  });
});

describe("an inquiry that cannot be linked", () => {
  it("is unknown or from another organization, also with a wrong person", async () => {
    const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
    const foreign = await seedInquiry(ORG_B, formOfB);

    for (const personId of [anna, UNKNOWN_ID]) {
      await expectRefused(
        () => link(personId, null, foreign),
        INQUIRY_NOT_FOUND,
        foreign,
      );
      expect(await link(personId, null, UNKNOWN_ID)).toEqual(INQUIRY_NOT_FOUND);
    }
    expect(received).toEqual([]);
  });

  it("has a person already: the same, another or a wrong one is refused", async () => {
    const ewa = await seedPerson(ORG_A, { firstName: "Ewa" });
    const linked = await seedInquiry(ORG_A, formId, { personId: anna });

    for (const personId of [anna, ewa, UNKNOWN_ID]) {
      await expectRefused(
        () => link(personId, null, linked),
        ALREADY_LINKED,
        linked,
      );
    }
  });
});

describe("two people who link one inquiry at the same moment", () => {
  it("get one link and one refusal", async () => {
    const ewa = await seedPerson(ORG_A, { firstName: "Ewa" });
    await slowDownWrites("inquiries");

    const results = await Promise.all([link(anna), link(ewa)]);

    expect(results).toHaveLength(2);
    expect(results).toContainEqual(SAVED);
    expect(results).toContainEqual(ALREADY_LINKED);
    expect(sentEvents()).toEqual([
      {
        name: "inquiries.contact-linked",
        payload: {
          inquiryId: id,
          personId: (await storedInquiry(id)).personId,
          companyId: null,
        },
      },
    ]);
  });
});
