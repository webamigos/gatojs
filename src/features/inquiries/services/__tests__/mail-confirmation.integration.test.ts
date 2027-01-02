import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: (
      await import("../../__tests__/installed-modules")
    ).disabledIfInstalled("jobs", "webhooks"),
  },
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
vi.mock("../../inquiry-check", () => ({
  checkInquiry: async () => "accept",
}));

import {
  captureMail,
  useMailTransport as replaceMailTransport,
  type MailCapture,
} from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  ADDRESS,
  ORG_A,
  ORG_A_IN_ADDRESS,
  ORG_B,
  ORG_B_IN_ADDRESS,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../__tests__/inquiries-data";
import {
  allowWrites,
  changeStoredForm,
  createWorld,
  inquiryInput,
  NOW,
  refuseCommits,
  SAVE_FAILED,
  SAVED_AT,
  savedEmails,
  seedForm,
  SENT,
  storedInquiries,
  UNKNOWN_ID,
} from "../../__tests__/inquiries-fixture";
import { seedInquiry } from "../../__tests__/inquiry-work-fixture";
import { submitInquiryCommand } from "../commands/submit-inquiry-command";
import { mailConfirmation } from "../mail-received";

const TYPED =
  /Anna|Nowak|anna@|600 700|Northwind|SECRET-MESSAGE|SECRET-CONSENT/i;

let mails: MailCapture;
let logs: LogCapture;
let formId: string;

const submit = (fields: object = {}, address = ADDRESS) =>
  submitInquiryCommand(
    address,
    inquiryInput({
      openedAt: Date.now() - 60_000,
      message: "SECRET-MESSAGE",
      ...fields,
    }),
  );

const at = (time: string) => vi.setSystemTime(new Date(`2027-03-01T${time}Z`));

function recipients(): string[] {
  return mails.sent.map(({ to }) => to);
}

function errorsInLog() {
  return logs.records
    .filter(({ level }) => level === "error")
    .map(({ attributes }) => attributes);
}

// WHY: the mail of the core logs an error of its own, and that one does not know the inquiry.
function errorsAboutInquiries() {
  return errorsInLog().filter((attributes) => "inquiryId" in attributes);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  formId = await seedForm(ORG_A, { consentText: "SECRET-CONSENT" });
  mails = captureMail();
  logs = captureLogs();
});

afterEach(async () => {
  mails.restore();
  logs.restore();
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the confirmation for the sender", () => {
  it.each([
    [
      "en",
      "Alfa: we have your inquiry",
      "Thank you. Your inquiry has reached Alfa.",
    ],
    [
      "pl",
      "Alfa: mamy Twoje zapytanie",
      "Dziękujemy. Twoje zapytanie dotarło do: Alfa.",
    ],
  ])(
    "is in the language of the form, %s, and has nothing that was typed",
    async (locale, subject, body) => {
      await changeStoredForm(formId, { locale, updatedAt: SAVED_AT });

      expect(await submit({ email: " Anna@Example.COM " })).toEqual(SENT);

      expect(mails.sent).toEqual([
        expect.objectContaining({
          templateId: "inquiries.confirmation",
          to: "anna@example.com",
          locale,
          organizationId: ORG_A,
          subject,
          replyTo: null,
          error: null,
        }),
      ]);
      const [mail] = mails.sent;
      expect(mail?.text).toContain(body);
      expect(mail?.html).toContain(body);
      expect(`${mail?.subject}${mail?.text}${mail?.html}`).not.toMatch(TYPED);
    },
  );

  it("that was sent leaves no error in the log", async () => {
    await submit();

    expect(recipients()).toEqual(["anna@example.com"]);
    expect(errorsInLog()).toEqual([]);
  });

  it("is in the default language when the project has dropped the one of the form", async () => {
    await changeStoredForm(formId, { locale: "de", updatedAt: SAVED_AT });

    await submit();

    expect(mails.sent).toMatchObject([
      { locale: "pl", subject: "Alfa: mamy Twoje zapytanie" },
    ]);
  });

  it("is not sent when it is turned off, and the inquiry is saved", async () => {
    await changeStoredForm(formId, {
      isConfirmationOn: false,
      updatedAt: SAVED_AT,
    });

    expect(await submit()).toStrictEqual(SENT);

    expect(mails.sent).toEqual([]);
    expect(await storedInquiries()).toMatchObject([
      { email: "anna@example.com", confirmationSentAt: null },
    ]);
  });

  it("is not sent to a robot", async () => {
    expect(await submit({ trap: "https://spam.example" })).toStrictEqual(SENT);

    expect(mails.sent).toEqual([]);
  });

  it("is not sent when the inquiry is not saved in the end", async () => {
    await refuseCommits();

    expect(await submit()).toEqual(SAVE_FAILED);

    expect(mails.sent).toEqual([]);
  });
});

describe("a second inquiry with the same email", () => {
  it.each([
    ["through the same form", {}, ADDRESS],
    ["through another form", {}, `${ORG_A_IN_ADDRESS}${OTHER_KEY}`],
    ["in other capital letters", { email: "ANNA@example.com" }, ADDRESS],
  ])(
    "%s within an hour is saved and gets no confirmation",
    async (_label, fields, address) => {
      await seedForm(ORG_A, { key: OTHER_KEY });
      await submit();
      at("10:59:59.999");

      expect(await submit(fields, address)).toStrictEqual(SENT);

      expect(await savedEmails()).toEqual([
        "anna@example.com",
        "anna@example.com",
      ]);
      expect(recipients()).toEqual(["anna@example.com"]);
    },
  );

  it("gets a confirmation an hour after the last mail, also when one in between got none", async () => {
    await submit();
    at("10:30:00.000");
    await submit();
    expect(recipients()).toHaveLength(1);

    at("11:00:00.000");
    await submit();

    expect(recipients()).toEqual(["anna@example.com", "anna@example.com"]);
  });

  it("gets a confirmation when the first one came through a form without mails", async () => {
    await seedForm(ORG_A, { key: OTHER_KEY, isConfirmationOn: false });
    await submit({}, `${ORG_A_IN_ADDRESS}${OTHER_KEY}`);
    expect(recipients()).toEqual([]);

    await submit();

    expect(recipients()).toEqual(["anna@example.com"]);
  });

  it("gets a confirmation from another organization", async () => {
    await seedForm(ORG_B, { key: UNKNOWN_KEY });
    await submit();

    await submit({}, `${ORG_B_IN_ADDRESS}${UNKNOWN_KEY}`);

    expect(mails.sent).toMatchObject([
      { organizationId: ORG_A, subject: "Alfa: we have your inquiry" },
      { organizationId: ORG_B, subject: "Beta: we have your inquiry" },
    ]);
  });

  it("does not stop a mail to another sender", async () => {
    await submit();
    await submit({ email: "ewa@example.com" });

    expect(recipients()).toEqual(["anna@example.com", "ewa@example.com"]);
  });
});

describe("an event about an inquiry", () => {
  it("of another organization, or about a deleted one, sends nothing", async () => {
    const inquiryId = await seedInquiry(ORG_A, formId);
    const event = {
      id: "0190a000-0000-7000-8000-0000000000e1",
      occurredAt: "2027-03-01T10:00:00.000Z",
      name: "inquiries.received",
      scope: "organization",
      actorUserId: null,
      serviceMode: false,
      impersonatedBy: null,
    } as const;

    await mailConfirmation({
      ...event,
      organizationId: ORG_B,
      payload: { inquiryId, formId },
    });
    await mailConfirmation({
      ...event,
      organizationId: ORG_A,
      payload: { inquiryId: UNKNOWN_ID, formId },
    });
    expect(recipients()).toEqual([]);

    await mailConfirmation({
      ...event,
      organizationId: ORG_A,
      payload: { inquiryId, formId },
    });
    expect(recipients()).toEqual(["anna@example.com"]);
  });
});

describe("a confirmation that cannot be sent", () => {
  it("leaves the inquiry, and an error in the log with the ids and the code only", async () => {
    mails.restore();
    mails = captureMail({ fail: "mail.provider-failed" });

    expect(await submit()).toStrictEqual(SENT);

    expect(recipients()).toEqual(["anna@example.com"]);
    const [inquiry] = await storedInquiries();
    expect(errorsAboutInquiries()).toEqual([
      {
        organizationId: ORG_A,
        inquiryId: inquiry?.id,
        code: "mail.provider-failed",
      },
    ]);
    expect(JSON.stringify(logs.records)).not.toMatch(TYPED);
  });

  it("leaves the inquiry also when the error names the address", async () => {
    mails.restore();
    const transport = replaceMailTransport({
      id: "broken",
      send: async ({ to }) => {
        throw new Error(`550 no such mailbox: ${to}`);
      },
    });
    try {
      expect(await submit()).toStrictEqual(SENT);

      expect(await savedEmails()).toEqual(["anna@example.com"]);
      expect(logs.records.some(({ level }) => level === "error")).toBe(true);
      expect(JSON.stringify(logs.records)).not.toMatch(/anna@example/i);
    } finally {
      transport.restore();
    }
  });
});
