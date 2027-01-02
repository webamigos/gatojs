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
const check = vi.hoisted(() => ({
  seen: [] as unknown[],
  answer: async (_email: string): Promise<"accept" | "reject"> => "accept",
}));
vi.mock("../../../inquiry-check", () => ({
  checkInquiry: async (inquiry: { email: string }) => {
    check.seen.push(inquiry);
    return check.answer(inquiry.email);
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { ADDRESS, ORG_A } from "../../../__tests__/inquiries-data";
import {
  allowWrites,
  createWorld,
  inquiryInput,
  INVALID_INPUT,
  NOW,
  OLD_VERSION,
  received,
  RECORD_CHANGED,
  recordEvents,
  refuseWrites,
  SAVE_FAILED,
  savedEmails,
  seedForm,
  SENT,
} from "../../../__tests__/inquiries-fixture";
import { submitInquiryCommand } from "../submit-inquiry-command";

const LESS_THAN_3_SECONDS_AGO = Date.parse("2027-03-01T09:59:57.001Z");
const THREE_SECONDS_AGO = Date.parse("2027-03-01T09:59:57.000Z");
const ONE_SECOND_AGO = Date.parse("2027-03-01T09:59:59.000Z");
const IN_A_MINUTE = Date.parse("2027-03-01T10:01:00.000Z");

class CheckDownError extends Error {
  name = "CheckDownError";
}

let formId: string;
let logs: LogCapture;

async function expectNothingSaved(): Promise<void> {
  expect(await savedEmails()).toEqual([]);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  formId = await seedForm(ORG_A);
  check.seen = [];
  check.answer = async () => "accept";
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a robot", () => {
  it.each([
    ["fills the hidden field", { trap: "https://spam.example" }],
    ["sends 1 second after opening", { openedAt: ONE_SECOND_AGO }],
    ["sends 2999 ms after opening", { openedAt: LESS_THAN_3_SECONDS_AGO }],
    ["says that it opened the form later", { openedAt: IN_A_MINUTE }],
  ])(
    "that %s gets the answer of a person, and nothing is saved",
    async (_label, fields) => {
      expect(
        await submitInquiryCommand(ADDRESS, inquiryInput(fields)),
      ).toStrictEqual(SENT);
      await expectNothingSaved();
      expect(check.seen).toEqual([]);
    },
  );

  it("is not somebody who sends exactly 3 seconds after opening", async () => {
    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ openedAt: THREE_SECONDS_AGO }),
      ),
    ).toStrictEqual(SENT);
    expect(await savedEmails()).toEqual(["anna@example.com"]);
  });

  it("learns about a wrong form as a person does", async () => {
    const trap = "https://spam.example";

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ trap, version: OLD_VERSION }),
      ),
    ).toEqual(RECORD_CHANGED);
    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ trap, hasConsent: false }),
      ),
    ).toEqual(INVALID_INPUT);
  });
});

describe("the check of the project", () => {
  it("gets the inquiry as it will be saved", async () => {
    await submitInquiryCommand(
      ADDRESS,
      inquiryInput({ email: " Anna@Example.COM ", phone: "" }),
    );

    expect(check.seen).toEqual([
      {
        formId,
        email: "anna@example.com",
        name: "Anna Nowak",
        phone: null,
        company: "Northwind",
        message: "How much is the cable?",
      },
    ]);
  });

  it("rejects one sender with the answer of a person, and lets another in", async () => {
    check.answer = async (email) =>
      email === "anna@example.com" ? "reject" : "accept";

    expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toStrictEqual(
      SENT,
    );
    await expectNothingSaved();

    await submitInquiryCommand(
      ADDRESS,
      inquiryInput({ email: "ewa@example.com" }),
    );
    expect(await savedEmails()).toEqual(["ewa@example.com"]);
  });

  it("that fails lets the inquiry in, and the log has only the form and the name of the error", async () => {
    check.answer = async () => {
      throw new CheckDownError("no answer about anna@example.com, SECRET");
    };

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ message: "SECRET-MESSAGE" }),
      ),
    ).toStrictEqual(SENT);

    expect(await savedEmails()).toEqual(["anna@example.com"]);
    expect(received).toHaveLength(1);
    const warnings = logs.records.filter(({ level }) => level === "warn");
    expect(warnings).toHaveLength(1);
    expect(Object.values(warnings[0]?.attributes ?? {}).toSorted()).toEqual([
      formId,
      "CheckDownError",
    ]);
    expect(JSON.stringify(logs.records)).not.toMatch(/SECRET|anna/i);
  });
});

describe("a database that refuses the inquiry", () => {
  it("is told to the sender, without an event and without personal data in the log", async () => {
    await refuseWrites();

    expect(
      await submitInquiryCommand(
        ADDRESS,
        inquiryInput({ message: "SECRET-MESSAGE" }),
      ),
    ).toEqual(SAVE_FAILED);

    await expectNothingSaved();
    expect(JSON.stringify(logs.records)).not.toMatch(/SECRET|anna/i);
  });
});
