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

import {
  allowWrites as allowContactWrites,
  refuseWrites as refuseContactWrites,
} from "@/features/contacts/__tests__/contacts-fixture";
import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B, OTHER_KEY } from "../../../__tests__/inquiries-data";
import {
  allowWrites,
  createWorld,
  INVALID_INPUT,
  NOW,
  received,
  recordEvents,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedForm,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  ALREADY_LINKED,
  COMPANY_NOT_FOUND,
  contactInput,
  contactsTables,
  recordContactEvents,
  seedCompany,
  seedPerson,
  storedWithContacts,
} from "../../../__tests__/inquiry-contact-fixture";
import {
  INQUIRY_NOT_FOUND,
  seedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { createContactCommand } from "../create-contact-command";

const NEW_COMPANY = { company: { kind: "new", name: "Northwind" } } as const;

let world: World;
let formId: string;
let id: string;

async function expectRefused(
  input: unknown,
  refusal: object,
  inquiryId = id,
): Promise<void> {
  const before = await storedWithContacts(inquiryId);
  expect(await createContactCommand(input)).toEqual(refusal);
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
  await signInAs(world.marek, ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
  await allowContactWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a sender who is not added to contacts", () => {
  it("has a company that is foreign, archived or unknown", async () => {
    const foreign = await seedCompany(ORG_B, "Foreign");
    const archived = await seedCompany(ORG_A, "Old", { archivedAt: SAVED_AT });

    for (const companyId of [foreign, archived, UNKNOWN_ID]) {
      await expectRefused(
        contactInput(id, { company: { kind: "existing", id: companyId } }),
        COMPANY_NOT_FOUND,
      );
    }
  });

  it("wrote an inquiry that is unknown or from another organization", async () => {
    const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
    const foreign = await seedInquiry(ORG_B, formOfB);

    await expectRefused(
      contactInput(foreign, NEW_COMPANY),
      INQUIRY_NOT_FOUND,
      foreign,
    );
    await expectRefused(
      contactInput(UNKNOWN_ID, {
        company: { kind: "existing", id: UNKNOWN_ID },
      }),
      INQUIRY_NOT_FOUND,
    );
  });

  it("has an inquiry with a person already, also when the company is wrong", async () => {
    const personId = await seedPerson(ORG_A, { lastName: "Nowak" });
    const linked = await seedInquiry(ORG_A, formId, { personId });

    for (const company of [
      NEW_COMPANY.company,
      { kind: "existing", id: UNKNOWN_ID } as const,
    ]) {
      await expectRefused(
        contactInput(linked, { company }),
        ALREADY_LINKED,
        linked,
      );
    }
  });

  it.each([
    ["no name", { firstName: " ", lastName: "" }],
    ["a wrong email", { email: "anna" }],
    ["a new company without a name", { company: { kind: "new", name: " " } }],
    ["no choice of a company", { company: undefined }],
    ["an owner from the browser", { ownerId: UNKNOWN_ID }],
  ])("has %s", async (_label, fields) => {
    await expectRefused({ ...contactInput(id), ...fields }, INVALID_INPUT);
  });
});

describe("one transaction", () => {
  it("leaves no person and no company when the inquiry cannot be saved", async () => {
    await refuseWrites();

    await expectRefused(contactInput(id, NEW_COMPANY), SAVE_FAILED);
  });

  it.each(["contact_people", "contact_company_people"] as const)(
    "leaves no company and no link of the inquiry when %s refuses",
    async (table) => {
      await refuseContactWrites(table);

      await expectRefused(contactInput(id, NEW_COMPANY), SAVE_FAILED);
    },
  );

  it("saves everything when nothing refuses any more", async () => {
    await refuseWrites();
    await createContactCommand(contactInput(id, NEW_COMPANY));
    await allowWrites();

    expect(await createContactCommand(contactInput(id, NEW_COMPANY))).toEqual({
      success: true,
    });
    expect(await contactsTables()).toMatchObject({
      companies: [{ name: "Northwind" }],
      people: [{ last_name: "Nowak" }],
      links: [{}],
    });
  });
});
