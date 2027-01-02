import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { getStatusHistoryQuery } from "@/features/workflows/server";
import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B, OTHER_KEY } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  SAVED_AT,
  seedForm,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  ERASED,
  linkPerson,
  seedCompany,
  seedPerson,
} from "../../../__tests__/inquiry-contact-fixture";
import {
  changeStatus,
  seedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { inquiryWorkflow } from "../../../inquiry-workflow";
import { getInquiryQuery } from "../get-inquiry-query";
import { getStatusChangesQuery } from "../get-status-changes-query";

let world: World;
let formId: string;
let foreign: string;

async function offered(id: string): Promise<string[]> {
  return (await getStatusChangesQuery(id)).map(({ name }) => name);
}

beforeEach(async () => {
  world = await createWorld();
  formId = await seedForm(ORG_A);
  const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
  foreign = await seedInquiry(ORG_B, formOfB);
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("one inquiry", () => {
  it("has what was sent, and the work on it", async () => {
    const id = await seedInquiry(ORG_A, formId, {
      status: "done",
      result: "not-for-us",
      note: "Call on Monday",
      ownerId: world.olga.id,
    });

    expect(await getInquiryQuery(id)).toStrictEqual({
      id,
      sender: "Anna Nowak",
      email: "anna@example.com",
      name: "Anna Nowak",
      phone: "+48 600 700 800",
      company: "Northwind",
      message: "How much is the cable?",
      consentText: "I agree to an answer by email",
      formTitle: "Ask us",
      status: "done",
      result: "not-for-us",
      note: "Call on Monday",
      owner: { value: world.olga.id, label: "olga" },
      contact: null,
      createdAt: SAVED_AT,
    });
  });

  it("has null in place of what was not typed or done", async () => {
    const id = await seedInquiry(ORG_A, formId, {
      name: null,
      phone: null,
      company: null,
      consentText: null,
    });

    expect(await getInquiryQuery(id)).toMatchObject({
      sender: "anna@example.com",
      name: null,
      phone: null,
      company: null,
      consentText: null,
      status: "new",
      result: null,
      note: null,
      owner: null,
    });
  });

  it("is null when it is of another organization, unknown or has no right id", async () => {
    expect(await getInquiryQuery(foreign)).toBeNull();
    expect(await getInquiryQuery(UNKNOWN_ID)).toBeNull();
    expect(await getInquiryQuery("forms")).toBeNull();
    expect(await getInquiryQuery("")).toBeNull();
  });
});

describe("the contact of an inquiry", () => {
  const ANNA = { firstName: "Anna", lastName: "Nowak" };

  it("has the names from contacts, not the typed ones", async () => {
    const personId = await seedPerson(ORG_A, { ...ANNA, lastName: "Lis" });
    const companyId = await seedCompany(ORG_A, "Northwind Traders");
    await linkPerson(ORG_A, companyId, personId);
    const id = await seedInquiry(ORG_A, formId, { personId, companyId });

    expect(await getInquiryQuery(id)).toMatchObject({
      name: "Anna Nowak",
      company: "Northwind",
      contact: {
        personId,
        personName: "Anna Lis",
        company: { id: companyId, name: "Northwind Traders" },
      },
    });
  });

  it("can be a person without a company", async () => {
    const personId = await seedPerson(ORG_A, ANNA);
    const id = await seedInquiry(ORG_A, formId, { personId });

    expect((await getInquiryQuery(id))?.contact).toStrictEqual({
      personId,
      personName: "Anna Nowak",
      company: null,
    });
  });

  it("stays with its names when it is archived", async () => {
    const archived = { archivedAt: SAVED_AT };
    const personId = await seedPerson(ORG_A, { ...ANNA, ...archived });
    const companyId = await seedCompany(ORG_A, "Old", archived);
    const id = await seedInquiry(ORG_A, formId, { personId, companyId });

    expect((await getInquiryQuery(id))?.contact).toStrictEqual({
      personId,
      personName: "Anna Nowak",
      company: { id: companyId, name: "Old" },
    });
  });

  it("has no name after the personal data was removed", async () => {
    const personId = await seedPerson(ORG_A, ERASED);
    const id = await seedInquiry(ORG_A, formId, {
      personId,
      name: null,
      email: null,
      message: null,
    });

    expect(await getInquiryQuery(id)).toMatchObject({
      sender: null,
      email: null,
      message: null,
      contact: { personId, personName: null, company: null },
    });
  });
});

describe("the changes offered for an inquiry", () => {
  it.each([
    ["new", ["start", "finish", "mark-spam"]],
    ["in_progress", ["finish", "mark-spam"]],
    ["done", ["reopen"]],
    ["spam", ["not-spam"]],
  ])("that is %s are %j", async (status, names) => {
    expect(await offered(await seedInquiry(ORG_A, formId, { status }))).toEqual(
      names,
    );
  });

  it("have a choice of the result for the end, and a warning for spam", async () => {
    const id = await seedInquiry(ORG_A, formId, { status: "in_progress" });

    expect(await getStatusChangesQuery(id)).toMatchObject([
      {
        name: "finish",
        to: "done",
        label: "Finish",
        destructive: false,
        fields: [
          {
            name: "result",
            label: "How it ended",
            kind: "choice",
            required: true,
            options: [
              { value: "quote", label: "Quote" },
              { value: "answered", label: "Answered" },
              { value: "not-for-us", label: "Not for us" },
            ],
          },
        ],
      },
      { name: "mark-spam", label: "Mark as spam", destructive: true },
    ]);
  });

  it("are none for an unknown or foreign inquiry", async () => {
    for (const id of [foreign, UNKNOWN_ID, "forms", ""]) {
      expect(await offered(id)).toEqual([]);
    }
  });
});

describe("the history of an inquiry", () => {
  it("has the person and the result, and nothing for another organization", async () => {
    const id = await seedInquiry(ORG_A, formId);
    await changeStatus(id, "finish", "new", { result: "answered" });

    expect(await getStatusHistoryQuery(inquiryWorkflow, id)).toMatchObject({
      rows: [
        {
          transition: "finish",
          fromStatus: "new",
          toStatus: "done",
          actor: { kind: "user", name: "marek" },
          values: [{ label: "How it ended", text: "Answered" }],
        },
      ],
      limited: false,
    });

    await signInAs(world.celina, ORG_B);
    expect(await getStatusHistoryQuery(inquiryWorkflow, id)).toEqual({
      rows: [],
      limited: false,
    });
  });
});
