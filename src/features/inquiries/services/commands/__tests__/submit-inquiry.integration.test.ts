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
vi.mock("../../../inquiry-check", () => ({
  checkInquiry: async () => "accept",
}));

import { prisma } from "@/shared/lib/prisma";
import {
  ADDRESS,
  CONSENT,
  KEY,
  MALFORMED_ADDRESSES,
  ORG_A,
  ORG_B,
  ORG_B_IN_ADDRESS,
  OTHER_KEY,
} from "../../../__tests__/inquiries-data";
import {
  changeStoredForm,
  createWorld,
  FORM_CLOSED,
  inquiryInput,
  INVALID_INPUT,
  NOW,
  OLD_VERSION,
  received,
  RECORD_CHANGED,
  recordEvents,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  SENT,
  signInAs,
  storedInquiries,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { submitInquiryCommand } from "../submit-inquiry-command";

let world: World;
let formId: string;

async function expectNothingSaved(): Promise<void> {
  expect(await storedInquiries()).toEqual([]);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a right inquiry", () => {
  it("is saved as new in the organization of the form, with the text of the consent", async () => {
    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ email: " Anna@Example.COM ", message: " How much? " }),
      ),
    ).toStrictEqual(SENT);

    expect(await storedInquiries()).toEqual([
      {
        id: expect.any(String),
        organizationId: ORG_A,
        formId,
        email: "anna@example.com",
        name: "Anna Nowak",
        phone: "+48 600 700 800",
        company: "Northwind",
        message: "How much?",
        consentText: CONSENT,
        status: "new",
        ownerId: null,
        companyId: null,
        personId: null,
        result: null,
        note: null,
        confirmationSentAt: expect.any(Date),
        statusSince: expect.any(Date),
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    ]);
  });

  it("is told by an event with two ids, without a person", async () => {
    await submitInquiryCommand(ADDRESS, inquiryInput());

    const [inquiry] = await storedInquiries();
    expect(received).toEqual([
      expect.objectContaining({
        name: "inquiries.received",
        organizationId: ORG_A,
        actorUserId: null,
        serviceMode: false,
        payload: { inquiryId: inquiry?.id, formId },
      }),
    ]);
  });

  it("has null in place of what was not typed, and no consent when the form has none", async () => {
    await changeStoredForm(formId, { consentText: null, updatedAt: SAVED_AT });

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({
          name: "",
          phone: "  ",
          company: null,
          hasConsent: false,
        }),
      ),
    ).toEqual(SENT);
    expect(await storedInquiries()).toMatchObject([
      { name: null, phone: null, company: null, consentText: null },
    ]);
  });

  it("goes to the organization of the form from somebody signed in to another one", async () => {
    await seedForm(ORG_B, { key: OTHER_KEY });
    await signInAs(world.celina, ORG_B);

    expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(SENT);

    expect(await storedInquiries()).toMatchObject([
      { organizationId: ORG_A, formId },
    ]);
    expect(received).toMatchObject([
      { organizationId: ORG_A, actorUserId: null },
    ]);
  });

  it("is saved with a message of 5000 characters", async () => {
    const message = "a".repeat(5000);

    expect(
      await submitInquiryCommand(ADDRESS, inquiryInput({ message })),
    ).toEqual(SENT);
    expect(await storedInquiries()).toMatchObject([{ message }]);
  });
});

describe("a wrong input", () => {
  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["a text", "inquiry"],
    ["no email", inquiryInput({ email: "" })],
    ["a wrong email", inquiryInput({ email: "abc" })],
    ["an empty message", inquiryInput({ message: " " })],
    [
      "a message of 5001 characters",
      inquiryInput({ message: "a".repeat(5001) }),
    ],
    ["no tick", inquiryInput({ hasConsent: false })],
    ["an organization", { ...inquiryInput(), organizationId: ORG_B }],
  ])("with %s saves nothing", async (_label, input) => {
    expect(await submitInquiryCommand(ADDRESS, input)).toEqual(INVALID_INPUT);
    await expectNothingSaved();
  });

  it.each([
    ["name", "nameField"],
    ["phone", "phoneField"],
    ["company", "companyField"],
  ] as const)(
    "without a required %s, or with it when the form does not ask, saves nothing",
    async (field, setting) => {
      await changeStoredForm(formId, {
        [setting]: "required",
        updatedAt: SAVED_AT,
      });
      expect(
        await submitInquiryCommand(ADDRESS, inquiryInput({ [field]: " " })),
      ).toEqual(INVALID_INPUT);

      await changeStoredForm(formId, { [setting]: "off", updatedAt: SAVED_AT });
      expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(
        INVALID_INPUT,
      );
      await expectNothingSaved();

      expect(
        await submitInquiryCommand(ADDRESS, inquiryInput({ [field]: null })),
      ).toEqual(SENT);
    },
  );
});

describe("a form that changed while it was filled in", () => {
  it("is sent again with the new version, and keeps the new text", async () => {
    await changeStoredForm(formId, {
      consentText: "A new consent",
      updatedAt: new Date("2027-03-01T09:30:00.000Z"),
    });

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ version: SAVED_VERSION }),
      ),
    ).toEqual(RECORD_CHANGED);
    await expectNothingSaved();

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ version: "2027-03-01T09:30:00.000Z" }),
      ),
    ).toEqual(SENT);
    expect(await storedInquiries()).toMatchObject([
      { consentText: "A new consent" },
    ]);
  });
});

describe("a form that cannot be found", () => {
  it.each([
    ...MALFORMED_ADDRESSES,
    ["another organization", `${ORG_B_IN_ADDRESS}${KEY}`] as [string, unknown],
  ])("is closed for %s", async (_label, address) => {
    expect(await submitInquiryCommand(address, inquiryInput())).toEqual(
      FORM_CLOSED,
    );
    await expectNothingSaved();
  });

  it("is closed when somebody closed it after the page was opened", async () => {
    await changeStoredForm(formId, { closedAt: SAVED_AT });

    expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(
      FORM_CLOSED,
    );
    await expectNothingSaved();
  });
});

describe("the first problem is the one that is told", () => {
  it("a closed form before a wrong input", async () => {
    await changeStoredForm(formId, { closedAt: SAVED_AT });

    expect(await submitInquiryCommand(ADDRESS, {})).toEqual(FORM_CLOSED);
  });

  it("a wrong input before an old version", async () => {
    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ email: "abc", version: OLD_VERSION }),
      ),
    ).toEqual(INVALID_INPUT);
  });

  it("an old version before a missing tick", async () => {
    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ hasConsent: false, version: OLD_VERSION }),
      ),
    ).toEqual(RECORD_CHANGED);
  });
});
