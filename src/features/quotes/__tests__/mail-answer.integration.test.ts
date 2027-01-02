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
    modules: (await import("./installed-modules")).disabledIfInstalled(
      "jobs",
      "webhooks",
    ),
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import {
  captureMail,
  useMailTransport as replaceMailTransport,
  type MailCapture,
} from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { mailAnswer } from "../services/mail-answer";
import {
  accept,
  record,
  recordRejection,
  reject,
  savedOn,
  seedShared,
  storedAnswers,
} from "./answer-fixture";
import {
  createApprovalWorld,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { textOf } from "./customer-fixture";
import {
  confirmationOf,
  leaveOrganization,
  NOW,
  signInAs,
} from "./quotes-fixture";

let mails: MailCapture;
let logs: LogCapture;

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  mails = captureMail();
  logs = captureLogs();
});

afterEach(() => {
  mails.restore();
  logs.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function recipients(): string[] {
  return mails.sent.map(({ to }) => to);
}

describe("the mail about an answer", () => {
  it.each([
    ["an acceptance", accept, "Oferta Q/1/2027 została zaakceptowana"],
    ["a rejection", reject, "Oferta Q/1/2027 została odrzucona"],
  ])(
    "goes to the owner of the quote in the default language: %s",
    async (_name, answer, subject) => {
      const quote = await seedShared(world);

      await answer(quote);

      expect(mails.sent).toHaveLength(1);
      const [mail] = mails.sent;
      expect(mail).toMatchObject({
        templateId: "quotes.quote-answered",
        to: "marek@example.com",
        locale: "pl",
        organizationId: world.orgA,
        subject,
      });
      expect(textOf(mail?.html ?? "")).toContain(subject);
      expect(mail?.text).toContain(subject);
      const address = `http://localhost:3000/quotes/${quote.id}`;
      expect(mail?.html).toContain(`href="${address}"`);
      expect(textOf(mail?.html ?? "")).toContain("Otwórz ofertę");
      expect(mail?.text).toContain(address);
    },
  );

  it.each([
    ["an acceptance", accept],
    ["a rejection", reject],
  ])(
    "is sent directly without the module of jobs: %s",
    async (_name, answer) => {
      await answer(await seedShared(world));

      expect(mails.sent).toMatchObject([
        { to: "marek@example.com", delivery: "direct", error: null },
      ]);
      expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    },
  );

  it("has no amount, comment, name or address of the customer", async () => {
    const quote = await seedShared(world);

    await reject(quote, { comment: "Too <b>expensive</b>" });
    await prisma.quoteAnswer.deleteMany({
      where: { quoteId: quote.id, organizationId: world.orgA },
    });
    await prisma.quoteVersion.updateMany({
      where: { id: quote.versionId, organizationId: world.orgA },
      data: { status: "sent" },
    });
    await accept(quote);

    expect(mails.sent).toHaveLength(2);
    for (const { subject, html, text } of mails.sent) {
      for (const part of [subject, text, textOf(html)]) {
        const shown = part.replaceAll(quote.id, "");
        expect(shown).not.toMatch(
          /331|275|PLN|zł|Ewa|Adamska|ewa@|expensive|Northwind|Nowak/,
        );
      }
      expect(html).not.toMatch(/Ewa|Adamska|ewa@|expensive|Northwind|Nowak/);
    }
  });

  it("is not sent again when the same answer is given again", async () => {
    const quote = await seedShared(world);
    await accept(quote);

    await accept(quote);
    await reject(quote);

    expect(recipients()).toEqual(["marek@example.com"]);
  });

  it("is not sent for an answer that was refused", async () => {
    await accept(await seedShared(world, { status: "expired" }));

    expect(recipients()).toEqual([]);
  });
});

describe("who gets the mail", () => {
  it("is nobody for a quote without an owner", async () => {
    const quote = await seedShared(world, {}, { ownerId: null });

    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

    expect(recipients()).toEqual([]);
    expect(await storedAnswers(quote.id)).toHaveLength(1);
  });

  it.each<[string, Date | null, string[]]>([
    ["suspended", null, []],
    ["suspended until tomorrow", new Date("2027-03-02T10:00:00.000Z"), []],
    [
      "no longer suspended",
      new Date("2027-02-28T10:00:00.000Z"),
      ["marek@example.com"],
    ],
  ])("depends on an owner who is %s", async (_name, banExpires, sent) => {
    await prisma.user.update({
      where: { id: world.marek.id },
      data: { banned: true, banExpires },
    });
    const quote = await seedShared(world);

    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

    expect(recipients()).toEqual(sent);
    expect(await storedAnswers(quote.id)).toHaveLength(1);
  });

  it("is not an owner who left the organization, also for another one", async () => {
    await leaveOrganization(world.marek, world.orgA);
    await prisma.member.create({
      data: {
        organizationId: world.orgB,
        userId: world.marek.id,
        role: "owner",
      },
    });
    const quote = await seedShared(world);

    expect(await reject(quote)).toEqual(savedOn("2027-03-01"));

    expect(recipients()).toEqual([]);
  });

  it.each([
    ["an acceptance", record],
    ["a rejection", recordRejection],
  ])("is not an owner who wrote the answer down: %s", async (_name, write) => {
    await signInAs(world.marek, world.orgA);

    expect(await write(await seedShared(world))).toEqual(savedOn("2027-03-01"));

    expect(recipients()).toEqual([]);
  });

  it.each([
    ["another person", () => world.olga, undefined],
    ["the service team", () => world.support, () => confirmationOf(world.orgA)],
  ] as const)(
    "is the owner when %s wrote the answer down",
    async (_name, person, confirmation) => {
      await signInAs(person(), world.orgA);

      await record(await seedShared(world), {}, confirmation?.());

      expect(recipients()).toEqual(["marek@example.com"]);
    },
  );

  it("is nobody for an event of another organization", async () => {
    const quote = await seedShared(world);
    const event = {
      id: "0190a000-0000-7000-8000-0000000000e1",
      occurredAt: "2027-03-01T10:00:00.000Z",
      name: "quotes.rejected",
      scope: "organization",
      actorUserId: null,
      serviceMode: false,
      impersonatedBy: null,
      payload: {
        quoteId: quote.id,
        number: "Q/1/2027",
        versionId: quote.versionId,
        versionNumber: 7,
      },
    } as const;

    await mailAnswer({ ...event, organizationId: world.orgB });
    expect(recipients()).toEqual([]);

    await mailAnswer({ ...event, organizationId: world.orgA });
    expect(recipients()).toEqual(["marek@example.com"]);
  });
});

describe("a mail that cannot be sent", () => {
  function expectErrorWithoutAddress(): void {
    expect(logs.records.some(({ level }) => level === "error")).toBe(true);
    expect(JSON.stringify(logs.records)).not.toMatch(
      /marek@example|Ewa|Adamska|ewa@/,
    );
  }

  it("leaves the answer, and an error in the log", async () => {
    mails.restore();
    mails = captureMail({ fail: "mail.provider-failed" });
    const quote = await seedShared(world);

    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

    expect(recipients()).toEqual(["marek@example.com"]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "accepted",
    });
    expectErrorWithoutAddress();
  });

  it("leaves the answer also when the error names the address", async () => {
    mails.restore();
    const transport = replaceMailTransport({
      id: "broken",
      send: async ({ to }) => {
        throw new Error(`550 no such mailbox: ${to}`);
      },
    });
    try {
      const quote = await seedShared(world);

      expect(await reject(quote)).toEqual(savedOn("2027-03-01"));

      expect(await storedAnswers(quote.id)).toHaveLength(1);
      expectErrorWithoutAddress();
    } finally {
      transport.restore();
    }
  });
});
