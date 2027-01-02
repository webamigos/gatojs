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
import { ADDRESS, ORG_A, ORG_B } from "../../__tests__/inquiries-data";
import {
  changeStoredForm,
  createWorld,
  inquiryInput,
  NOW,
  SAVED_AT,
  savedEmails,
  seedForm,
  SENT,
  storedInquiries,
  type World,
} from "../../__tests__/inquiries-fixture";
import {
  joinOrganization,
  leaveOrganization,
  seedInquiry,
} from "../../__tests__/inquiry-work-fixture";
import { submitInquiryCommand } from "../commands/submit-inquiry-command";
import { mailNewInquiry } from "../mail-received";

const PERSONAL = /Anna|Nowak|anna@|600 700|Northwind|SECRET-MESSAGE/i;

let mails: MailCapture;
let logs: LogCapture;
let world: World;
let formId: string;

const submit = () =>
  submitInquiryCommand(ADDRESS, inquiryInput({ message: "SECRET-MESSAGE" }));

function recipients(): string[] {
  return mails.sent.map(({ to }) => to).toSorted();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A, {
    isConfirmationOn: false,
    notifiedUserIds: [world.olga.id, world.marek.id],
  });
  mails = captureMail();
  logs = captureLogs();
});

afterEach(async () => {
  mails.restore();
  logs.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the mail about a new inquiry", () => {
  it("goes to the chosen people with a link and without personal data", async () => {
    expect(await submit()).toStrictEqual(SENT);

    expect(recipients()).toEqual(["marek@example.com", "olga@example.com"]);
    const [inquiry] = await storedInquiries();
    const url = `http://localhost:3000/inquiries/${inquiry?.id}`;
    for (const mail of mails.sent) {
      expect(mail).toMatchObject({
        templateId: "inquiries.new-inquiry",
        organizationId: ORG_A,
        locale: "pl",
        subject: "Nowe zapytanie",
        replyTo: null,
        error: null,
      });
      expect(mail.html).toContain(`href="${url}"`);
      expect(mail.html).toContain("Przyszło nowe zapytanie z formularza.");
      expect(mail.text).toContain(url);
      expect(`${mail.subject}${mail.text}${mail.html}`).not.toMatch(PERSONAL);
    }
  });

  it("is not sent when nobody is chosen", async () => {
    await changeStoredForm(formId, {
      notifiedUserIds: [],
      updatedAt: SAVED_AT,
    });

    expect(await submit()).toStrictEqual(SENT);

    expect(mails.sent).toEqual([]);
    expect(await savedEmails()).toEqual(["anna@example.com"]);
  });

  it("goes also when the sender gets a confirmation", async () => {
    await changeStoredForm(formId, {
      isConfirmationOn: true,
      updatedAt: SAVED_AT,
    });

    await submit();

    expect(recipients()).toEqual([
      "anna@example.com",
      "marek@example.com",
      "olga@example.com",
    ]);
  });

  it("is sent for every inquiry, also for the second one from one sender", async () => {
    await submit();
    await submit();

    expect(recipients()).toEqual([
      "marek@example.com",
      "marek@example.com",
      "olga@example.com",
      "olga@example.com",
    ]);
  });
});

describe("a chosen person", () => {
  it("who left for another organization gets nothing", async () => {
    await leaveOrganization(world.marek, ORG_A);
    await joinOrganization(world.marek, ORG_B, "owner");

    await submit();

    expect(recipients()).toEqual(["olga@example.com"]);
  });

  it.each<[string, Date | null, string[]]>([
    ["suspended", null, ["olga@example.com"]],
    [
      "suspended until tomorrow",
      new Date("2027-03-02T10:00:00.000Z"),
      ["olga@example.com"],
    ],
    [
      "no longer suspended",
      new Date("2027-02-28T10:00:00.000Z"),
      ["marek@example.com", "olga@example.com"],
    ],
  ])("who is %s", async (_label, banExpires, expected) => {
    await prisma.user.update({
      where: { id: world.marek.id },
      data: { banned: true, banExpires },
    });

    await submit();

    expect(recipients()).toEqual(expected);
  });
});

describe("an event of another organization", () => {
  it("tells nobody about the inquiry", async () => {
    const inquiryId = await seedInquiry(ORG_A, formId);
    await joinOrganization(world.olga, ORG_B);
    const event = {
      id: "0190a000-0000-7000-8000-0000000000e1",
      occurredAt: "2027-03-01T10:00:00.000Z",
      name: "inquiries.received",
      scope: "organization",
      actorUserId: null,
      serviceMode: false,
      impersonatedBy: null,
      payload: { inquiryId, formId },
    } as const;

    await mailNewInquiry({ ...event, organizationId: ORG_B });
    expect(recipients()).toEqual([]);

    await mailNewInquiry({ ...event, organizationId: ORG_A });
    expect(recipients()).toEqual(["marek@example.com", "olga@example.com"]);
  });
});

describe("a mail that cannot be sent", () => {
  it("does not stop the other one, and the log has no address", async () => {
    mails.restore();
    const attempted: string[] = [];
    const transport = replaceMailTransport({
      id: "broken-once",
      send: async ({ to }) => {
        attempted.push(to);
        if (attempted.length === 1) {
          throw new Error(`550 no such mailbox: ${to}`);
        }
        return { id: null };
      },
    });
    try {
      expect(await submit()).toStrictEqual(SENT);

      expect(attempted.toSorted()).toEqual([
        "marek@example.com",
        "olga@example.com",
      ]);
      expect(await savedEmails()).toEqual(["anna@example.com"]);
      expect(JSON.stringify(logs.records)).not.toMatch(
        /(marek|olga|anna)@example/i,
      );
    } finally {
      transport.restore();
    }
  });

  it("leaves an error in the log with the ids and the code", async () => {
    mails.restore();
    mails = captureMail({ fail: "mail.provider-failed" });

    expect(await submit()).toStrictEqual(SENT);

    expect(recipients()).toEqual(["marek@example.com", "olga@example.com"]);
    const [inquiry] = await storedInquiries();
    const errors = logs.records.filter(({ level }) => level === "error");
    expect(
      errors.map(({ attributes }) => Object.values(attributes ?? {})),
    ).toContainEqual(
      expect.arrayContaining([ORG_A, inquiry?.id, "mail.provider-failed"]),
    );
    expect(JSON.stringify(logs.records)).not.toMatch(
      /(marek|olga|anna)@example/i,
    );
  });
});
