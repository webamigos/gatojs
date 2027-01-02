import {
  afterAll,
  afterEach,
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
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { ORG_A, ORG_B, OTHER_KEY } from "../../__tests__/inquiries-data";
import {
  createWorld,
  NOW,
  SAVED_AT,
  seedForm,
  signInAs,
  type World,
} from "../../__tests__/inquiries-fixture";
import {
  linkPerson,
  SAVED,
  seedCompany,
  seedPerson,
} from "../../__tests__/inquiry-contact-fixture";
import {
  seedInquiry,
  storedHistory,
  storedInquiry,
} from "../../__tests__/inquiry-work-fixture";
import { seedChange } from "../../__tests__/prune-fixture";
import { forgetPerson } from "../forget-person";
import { getInquiryQuery } from "../queries/get-inquiry-query";
import { listInquiriesQuery } from "../queries/list-inquiries-query";

const NO_PERSONAL_DATA = {
  name: null,
  email: null,
  phone: null,
  company: null,
  message: null,
  note: null,
};

let world: World;
let formId: string;
let anna: string;

function erase() {
  return erasePersonCommand({ id: anna, typedName: "Nowak" });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  anna = await seedPerson(ORG_A, {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
  });
  await signInAs(world.olga, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person whose personal data was removed", () => {
  it("is gone from a linked inquiry, and the rest of it stays", async () => {
    const companyId = await seedCompany(ORG_A, "Northwind");
    await linkPerson(ORG_A, companyId, anna);
    const id = await seedInquiry(ORG_A, formId, {
      personId: anna,
      companyId,
      ownerId: world.marek.id,
      status: "done",
      result: "quote",
      note: "Anna calls on Monday",
      confirmationSentAt: SAVED_AT,
    });
    await seedChange(ORG_A, id);
    const before = await storedInquiry(id);
    const history = await storedHistory();

    expect(await erase()).toEqual(SAVED);

    expect(await storedInquiry(id)).toEqual({
      ...before,
      ...NO_PERSONAL_DATA,
      updatedAt: expect.any(Date),
    });
    expect(await storedHistory()).toEqual(history);
  });

  it.each(["new", "in_progress", "done", "spam"])(
    "is gone from every linked inquiry that is %s",
    async (status) => {
      const ids = [
        await seedInquiry(ORG_A, formId, { personId: anna, status }),
        await seedInquiry(ORG_A, formId, {
          personId: anna,
          status,
          email: "another@example.com",
        }),
      ];

      expect(await erase()).toEqual(SAVED);

      for (const id of ids) {
        expect(await storedInquiry(id)).toMatchObject({
          ...NO_PERSONAL_DATA,
          status,
          personId: anna,
        });
      }
    },
  );

  it("stays in inquiries that are not linked, also with the same email", async () => {
    const ewa = await seedPerson(ORG_A, { lastName: "Adamska" });
    const ids = [
      await seedInquiry(ORG_A, formId),
      await seedInquiry(ORG_A, formId, { personId: ewa }),
    ];
    const before = await Promise.all(ids.map(storedInquiry));

    expect(await erase()).toEqual(SAVED);

    expect(await Promise.all(ids.map(storedInquiry))).toEqual(before);
  });

  it("is forgotten only in the organization of the event", async () => {
    const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
    const own = await seedInquiry(ORG_A, formId, { personId: anna });
    const foreign = await seedInquiry(ORG_B, formOfB, { personId: anna });
    const before = await storedInquiry(foreign);

    await runInOrganizationScope(ORG_A, () =>
      forgetPerson({ organizationId: ORG_A, personId: anna }),
    );

    expect(await storedInquiry(own)).toMatchObject(NO_PERSONAL_DATA);
    expect(await storedInquiry(foreign)).toEqual(before);
  });

  it("leaves an inquiry without a sender in the list and on its page", async () => {
    const id = await seedInquiry(ORG_A, formId, { personId: anna });

    expect(await erase()).toEqual(SAVED);

    expect(await listInquiriesQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ id, sender: null, company: null }],
    });
    expect(await getInquiryQuery(id)).toMatchObject({
      sender: null,
      ...NO_PERSONAL_DATA,
      consentText: "I agree to an answer by email",
      contact: { personId: anna, personName: null, company: null },
    });
    expect(await listInquiriesQuery({ search: "anna" })).toMatchObject({
      totalItems: 0,
    });
  });
});
