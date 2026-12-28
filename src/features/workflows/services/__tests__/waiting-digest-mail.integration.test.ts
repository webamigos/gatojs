import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../__tests__/digest-registry-fixture")).digestRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import { prisma } from "@/shared/lib/prisma";
import {
  mailQueue,
  type QueuedMail,
} from "../../__tests__/digest-registry-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import { runDigest } from "../../__tests__/digest-world-fixture";
import { withInvoiceApprove } from "../../__tests__/invoice-workflow-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  invoices,
  orders,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";

const TUESDAY = "2027-03-02T07:00:00.000Z";
const INCOMPLETE =
  "Części rekordów nie udało się wczytać. Otwórz listę, aby sprawdzić.";
const DAYS = /od dziś|od \d+ dni\p{L}*/gu;

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(TUESDAY) });
  probe.reset();
  mailQueue.reset();
  registerOnly({
    invoices: [
      invoices({
        describe: ({ id, email }) => ({
          label: email.split("@")[0] ?? "",
          href: `/invoices/${id}`,
        }),
      }),
    ],
  });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function mailToHead(
  at = TUESDAY,
  timezone = "Europe/Warsaw",
): Promise<QueuedMail> {
  await runDigest({ organizationId: world.orgA, at, timezone });
  const mail = (await takeMails()).find(({ to }) => to === "head@example.com");
  if (mail === undefined) {
    throw new Error("HEAD got no mail");
  }
  return { ...mail, text: mail.text.replaceAll(/\s+/g, " ") };
}

function linksIn({ html }: QueuedMail): string[] {
  const links = [...html.matchAll(/href="([^"]+\/invoices\/[^"]+)"/g)].map(
    ([, href]) => href ?? "",
  );
  return [...new Set(links)];
}

function seedInvoices(count: number): Promise<{ id: string }[]> {
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      seedRecord(world.anna, {
        amount: "500",
        email: `faktura-${String(index + 1).padStart(2, "0")}@example.com`,
        since: minuteOf("2027-03-01", index),
      }),
    ),
  );
}

describe("a record in the mail", () => {
  it("has its kind, its name, its days and an absolute link", async () => {
    const { id } = await seedRecord(world.anna, {
      amount: "500",
      email: "faktura-marcowa@example.com",
      since: "2027-03-01T10:00:00.000Z",
    });

    const mail = await mailToHead();

    expect(mail.subject).toBe("1 rekord czeka na Ciebie");
    expect(mail.text).toContain("Faktura");
    expect(mail.text).toContain("faktura-marcowa");
    expect(mail.text.match(DAYS)).toEqual(["od 1 dnia"]);
    expect(linksIn(mail)).toEqual([`http://localhost:3000/invoices/${id}`]);
    expect(mail.html).toContain('href="http://localhost:3000/waiting"');
    expect(mail.text).toContain("Otwórz listę");
    expect(mail.html).toContain('lang="pl"');
    expect(mail.html).toContain("Acme");
  });

  it("stands between an introduction and the way to turn the mail off, which is under the button", async () => {
    const { id } = await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });

    const { html, text } = await mailToHead();

    const inOrder = [
      "Te rekordy czekają na Twoją decyzję:",
      `href="http://localhost:3000/invoices/${id}"`,
      'href="http://localhost:3000/waiting"',
      "Ten e-mail możesz wyłączyć u góry listy.",
    ].map((part) => html.indexOf(part));
    expect(inOrder).not.toContain(-1);
    expect(inOrder).toEqual(inOrder.toSorted((one, other) => one - other));
    expect(text.split("Te rekordy czekają na Twoją decyzję:")).toHaveLength(2);
    expect(text.split("Ten e-mail możesz wyłączyć u góry listy.")).toHaveLength(
      2,
    );
  });

  it("has the kind of its own workflow", async () => {
    registerOnly({ invoices: [invoices()], requests: [orders()] });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "7",
      since: "2027-03-01T11:00:00.000Z",
      status: "open",
    });
    await runDigest({ organizationId: world.orgA, at: TUESDAY });

    const mail = (await takeMails()).find(({ to }) => to === "ola@example.com");

    expect(
      mail?.text.match(/Faktura|FV 500|Zamówienie|PO 7/g)?.toSorted(),
    ).toEqual(["FV 500", "Faktura", "PO 7", "Zamówienie"]);
  });

  it.each([
    [
      "the days of Warsaw, also when the clock changed in between",
      "Europe/Warsaw",
      "2027-03-29T06:00:00.000Z",
      [
        "2027-03-27T22:30:00.000Z",
        "2027-03-27T23:30:00.000Z",
        "2027-03-28T21:59:00.000Z",
        "2027-03-28T22:00:00.000Z",
      ],
      ["od 2 dni", "od 1 dnia", "od 1 dnia", "od dziś"],
    ],
    [
      "the days of New York, not of the server",
      "America/New_York",
      "2027-03-02T13:00:00.000Z",
      ["2027-02-25T04:30:00.000Z", "2027-03-02T04:30:00.000Z"],
      ["od 6 dni", "od 1 dnia"],
    ],
  ])("counts %s", async (_name, timezone, at, sinces, days) => {
    for (const since of sinces) {
      await seedRecord(world.anna, { amount: "500", since });
    }

    const mail = await mailToHead(at, timezone);

    expect(mail.text.match(DAYS)).toEqual(days);
  });

  it("shows no amount, no reason, no kept value and no supplier", async () => {
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id }) => ({
            label: "Faktura marcowa",
            href: `/invoices/${id}`,
          }),
        }),
      ],
    });
    const { id } = await seedRecord(world.anna, {
      amount: "9871",
      email: "supplier@example.com",
      since: "2027-03-01T10:00:00.000Z",
    });
    await prisma.statusChange.create({
      data: {
        organizationId: world.orgA,
        workflow: "invoices.invoice",
        recordId: id,
        transition: "submit",
        fromStatus: "rejected",
        toStatus: "submitted",
        reason: "Supplier Kowalski asked twice",
        keptValues: { method: "transfer-kept" },
        actorUserId: world.anna.userId,
      },
    });

    const { subject, html, text } = await mailToHead();
    const everything = `${subject} ${html} ${text}`;

    expect(everything).toContain("Faktura marcowa");
    expect(everything).not.toContain("9871");
    expect(everything).not.toContain("Kowalski");
    expect(everything).not.toContain("transfer-kept");
    expect(everything).not.toContain("supplier@example.com");
  });

  it("cannot bring HTML or a new line of the header into the mail", async () => {
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id }) => ({
            label:
              '<img src=x onerror="alert(1)">\r\nBcc: everybody@example.com',
            href: `/invoices/${id}`,
          }),
        }),
      ],
    });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    await runDigest({ organizationId: world.orgA, at: TUESDAY });

    const [mail] = await takeMails();

    expect(mail?.subject).toBe("1 rekord czeka na Ciebie");
    expect(mail?.html).not.toContain("<img src=x");
    expect(mail?.html).toContain("&lt;img src=x");
    expect(mail?.text).not.toMatch(/^Bcc:/m);
  });
});

describe("the length of the mail", () => {
  it("is 10 links for 10 records, the oldest first, and nothing more", async () => {
    const seeded = await seedInvoices(10);

    const mail = await mailToHead();

    expect(mail.subject).toBe("10 rekordów czeka na Ciebie");
    expect(linksIn(mail)).toEqual(
      seeded.map(({ id }) => `http://localhost:3000/invoices/${id}`),
    );
    expect(mail.text).not.toContain("i jeszcze");
    expect(mail.text).not.toContain("Może być ich więcej");
    expect(mail.text).not.toContain(INCOMPLETE);
    expect(mail.html).not.toMatch(/<p[^>]*><\/p>/);
  });

  it.each([
    [11, "11 rekordów czeka na Ciebie", "i jeszcze 1"],
    [12, "12 rekordów czeka na Ciebie", "i jeszcze 2"],
  ])(
    "is 10 links for %i records, and the number of the others",
    async (count, subject, more) => {
      await seedInvoices(count);

      const mail = await mailToHead();

      expect(mail.subject).toBe(subject);
      expect(linksIn(mail)).toHaveLength(10);
      expect(mail.text).toContain("faktura-01");
      expect(mail.text).toContain("faktura-10");
      expect(mail.text).not.toContain("faktura-11");
      expect(mail.text).toMatch(new RegExp(`${more}(?!\\d)`));
      expect(mail.html).toContain('href="http://localhost:3000/waiting"');
    },
  );

  it("has no exact number when more records wait than are read", async () => {
    await seedMany(world.anna, 501, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));

    const mail = await mailToHead();

    expect(mail.subject).toBe("Rekordy czekają na Ciebie");
    expect(linksIn(mail)).toHaveLength(10);
    expect(mail.text).toContain("Może być ich więcej");
    expect(mail.text).not.toContain("i jeszcze");
  });

  it("has no exact number either when only one of the records that were read is for this person", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceApprove({
            refuse: ({ email }) =>
              email === "shown@example.com" ? null : "invoices.hidden",
          }),
        }),
      ],
    });
    await seedMany(world.anna, 501, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
      email: index === 3 ? "shown@example.com" : "hidden@example.com",
    }));

    const mail = await mailToHead();

    expect(mail.subject).toBe("Rekordy czekają na Ciebie");
    expect(linksIn(mail)).toHaveLength(1);
    expect(mail.text).toContain("Może być ich więcej");
  });
});

describe("a mail without the records that could not be read", () => {
  const unnamed = () =>
    invoices({
      describe: ({ id, role }) => {
        if (role === "500") {
          throw new Error("Supplier Kowalski has no name");
        }
        return { label: `FV ${role}`, href: `/invoices/${id}` };
      },
    });

  it("says so, and counts and links only the others", async () => {
    registerOnly({ invoices: [unnamed()] });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T09:00:00.000Z",
    });
    const { id } = await seedRecord(world.anna, {
      amount: "600",
      since: "2027-03-01T10:00:00.000Z",
    });

    const mail = await mailToHead();

    expect(mail.subject).toBe("1 rekord czeka na Ciebie");
    expect(linksIn(mail)).toEqual([`http://localhost:3000/invoices/${id}`]);
    expect(mail.text.split(INCOMPLETE)).toHaveLength(2);
    expect(mail.text).not.toContain("FV 500");
    expect(mail.text).not.toContain("Kowalski");
  });

  it("says so next to the number of the records that are not listed", async () => {
    registerOnly({ invoices: [unnamed()] });
    await seedMany(world.anna, 12, (index) => ({
      amount: index === 0 ? "500" : "600",
      since: minuteOf("2027-03-01", index),
    }));

    const mail = await mailToHead();

    expect(mail.subject).toBe("11 rekordów czeka na Ciebie");
    expect(mail.text).toMatch(/i jeszcze 1(?!\d)/);
    expect(mail.text).toContain(INCOMPLETE);
  });

  it("says so when there may be more records too", async () => {
    registerOnly({ invoices: [unnamed()] });
    await seedMany(world.anna, 501, (index) => ({
      amount: index === 0 ? "500" : "600",
      since: minuteOf("2027-03-01", index),
    }));

    const mail = await mailToHead();

    expect(mail.subject).toBe("Rekordy czekają na Ciebie");
    expect(mail.text).toContain("Może być ich więcej");
    expect(mail.text).toContain(INCOMPLETE);
  });

  it("says so when a whole workflow could not be read", async () => {
    registerOnly({
      invoices: [
        invoices({
          where: () => {
            throw new Error("no filter");
          },
        }),
      ],
      requests: [orders()],
    });
    await seedRecord(world.anna, {
      amount: "7",
      since: "2027-03-01T10:00:00.000Z",
      status: "open",
    });
    await runDigest({ organizationId: world.orgA, at: TUESDAY });

    const mail = (await takeMails()).find(({ to }) => to === "ola@example.com");

    expect(mail?.subject).toBe("1 rekord czeka na Ciebie");
    expect(mail?.text.replaceAll(/\s+/g, " ")).toContain(INCOMPLETE);
  });
});

describe("a long name of a record", () => {
  const named = (label: string) =>
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id }) => ({ label, href: `/invoices/${id}` }),
        }),
      ],
    });

  async function mailedLabel(label: string): Promise<string | undefined> {
    named(label);
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    const { html } = await mailToHead();
    return html.match(/x{100,}[xy…\uD800-\uDFFF\uFFFD]*/)?.[0];
  }

  it("is whole up to 200 characters", async () => {
    expect(await mailedLabel(`${"x".repeat(199)}y`)).toBe(
      `${"x".repeat(199)}y`,
    );
  });

  it("is cut to 200 characters with an ellipsis as the last one", async () => {
    expect(await mailedLabel(`${"x".repeat(200)}y`)).toBe(
      `${"x".repeat(199)}…`,
    );
  });

  it("is not cut through the middle of an emoji", async () => {
    const label = await mailedLabel(`${"x".repeat(198)}😀${"y".repeat(20)}`);

    expect([`${"x".repeat(198)}…`, `${"x".repeat(198)}😀…`]).toContain(label);
  });

  it("keeps a whole emoji that is before the cut", async () => {
    expect(await mailedLabel(`${"x".repeat(100)}😀${"x".repeat(200)}`)).toBe(
      `${"x".repeat(100)}😀${"x".repeat(97)}…`,
    );
  });

  it("can break anywhere, so it does not make the mail wider than a phone", async () => {
    named("x".repeat(150));
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });

    const { html } = await mailToHead();

    expect(html.match(/<a [^>]*\/invoices\/[^>]*>/)?.[0]).toContain(
      "overflow-wrap:anywhere",
    );
  });

  it("does not stop a mail with ten names of 2,500 two-byte characters", async () => {
    named("ż".repeat(2_500));
    await seedInvoices(10);

    const mail = await mailToHead();

    expect(mail.subject).toBe("10 rekordów czeka na Ciebie");
    expect(linksIn(mail)).toHaveLength(10);
  });
});
