import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.hoisted(() => {
  process.env.APP_URL = "https://app.example.com/";
});

vi.mock("@/i18n/locales.generated", () => ({
  locales: ["pl", "en"],
  defaultLocale: "en",
}));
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
import { mailQueue } from "../../__tests__/digest-registry-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import { runDigest } from "../../__tests__/digest-world-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  invoices,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";

const TUESDAY = "2027-03-02T07:00:00.000Z";

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(TUESDAY) });
  probe.reset();
  mailQueue.reset();
  registerOnly({ invoices: [invoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function mailToHead() {
  await runDigest({ organizationId: world.orgA, at: TUESDAY });
  const mails = await takeMails();
  const mail = mails.find(({ to }) => to === "head@example.com");
  return {
    subject: mail?.subject ?? "",
    html: mail?.html ?? "",
    text: (mail?.text ?? "").replaceAll(/\s+/g, " "),
  };
}

describe("the mail of a project whose default language is English", () => {
  it("has English texts, and links with one slash after the address of the app", async () => {
    const { id } = await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "600",
      since: "2027-03-02T06:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "400",
      since: "2027-02-25T10:00:00.000Z",
    });

    const { subject, html, text } = await mailToHead();

    expect(subject).toBe("3 records are waiting for you");
    expect(text).toContain("Invoice");
    expect(text.match(/since today|for \d+ days?/g)).toEqual([
      "for 5 days",
      "for 1 day",
      "since today",
    ]);
    expect(text).toContain("Open the list");
    expect(html).toContain('lang="en"');
    expect(html).toContain(`href="https://app.example.com/invoices/${id}"`);
    expect(html).toContain('href="https://app.example.com/waiting"');
  });

  it("starts with an introduction and ends with the way to turn it off", async () => {
    const { id } = await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });

    const { html } = await mailToHead();

    const inOrder = [
      "These records are waiting for your decision:",
      `href="https://app.example.com/invoices/${id}"`,
      'href="https://app.example.com/waiting"',
      "You can turn this e-mail off at the top of the list.",
    ].map((part) => html.indexOf(part));
    expect(inOrder).not.toContain(-1);
    expect(inOrder).toEqual(inOrder.toSorted((one, other) => one - other));
  });

  it("says one record in the singular", async () => {
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });

    expect((await mailToHead()).subject).toBe("1 record is waiting for you");
  });

  it("says that records are missing", async () => {
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id, role }) => {
            if (role === "500") {
              throw new Error("Supplier Kowalski has no name");
            }
            return { label: `FV ${role}`, href: `/invoices/${id}` };
          },
        }),
      ],
    });
    for (const amount of ["500", "600"]) {
      await seedRecord(world.anna, {
        amount,
        since: "2027-03-01T10:00:00.000Z",
      });
    }

    const { subject, text } = await mailToHead();

    expect(subject).toBe("1 record is waiting for you");
    expect(text).toContain(
      "Some records could not be loaded. Open the list to check.",
    );
  });

  it.each([
    [10, "10 records are waiting for you", null],
    [12, "12 records are waiting for you", "and 2 more"],
    [501, "Records are waiting for you", "There may be more"],
  ])("shows 10 of %i records", async (count, subject, more) => {
    await seedMany(world.anna, count, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));

    const mail = await mailToHead();

    expect(mail.subject).toBe(subject);
    expect(
      new Set(mail.html.match(/https:\/\/app\.example\.com\/invoices\/[^"]+/g))
        .size,
    ).toBe(10);
    expect(mail.text.match(/and \d+ more|There may be more/)?.[0] ?? null).toBe(
      more,
    );
  });
});
