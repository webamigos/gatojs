import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("../../../__tests__/waiting-session-fixture")).waitingIntl,
);
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { prisma } from "@/shared/lib/prisma";
import {
  approve,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../../__tests__/invoice-world-fixture";
import { requestLocale } from "../../../__tests__/request-intl-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import type { RequestRow } from "../../../__tests__/transition-world-fixture";
import {
  invoices,
  orders,
  registerEverything,
  registerOnly,
} from "../../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../../__tests__/waiting-rows-fixture";
import { signInTo } from "../../../__tests__/waiting-session-fixture";
import { getWaitingQuery } from "../../../server";

let world: InvoiceWorld;
let invoice: RequestRow;
let order: RequestRow;

beforeEach(async () => {
  probe.reset();
  registerEverything();
  requestLocale.value = "en";
  world = await createInvoiceWorld();
  invoice = await seedRecord(world.anna, {
    amount: "12000",
    since: "2027-03-01T10:00:00.000Z",
  });
  order = await seedRecord(world.anna, {
    amount: "7",
    since: "2027-03-02T10:00:00.000Z",
    status: "open",
  });
  await seedRecord(world.neighbour, {
    amount: "900",
    since: "2027-02-01T10:00:00.000Z",
    status: "open",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the rows of the waiting list", () => {
  it.each([
    ["en", "Invoice", "Submitted", "1 of 2", "Order", "Open"],
    ["pl", "Faktura", "Złożona", "1 z 2", "Zamówienie", "Otwarte"],
  ] as const)(
    "have the kind, the status and the count in %s",
    async (locale, invoiceKind, submitted, count, orderKind, open) => {
      expect(await approve(world.head, invoice)).toBe("submitted -> submitted");
      requestLocale.value = locale;
      signInTo(world.ola);

      expect(await getWaitingQuery()).toStrictEqual({
        rows: [
          {
            workflow: "invoices.invoice",
            recordId: invoice.id,
            kind: invoiceKind,
            label: "FV 12000",
            href: `/invoices/${invoice.id}`,
            statusView: { label: submitted, badge: "info" },
            approvalNote: count,
            since: new Date("2027-03-01T10:00:00.000Z"),
          },
          {
            workflow: "requests.order",
            recordId: order.id,
            kind: orderKind,
            label: "PO 7",
            href: `/orders/${order.id}`,
            statusView: { label: open, badge: "warning" },
            approvalNote: null,
            since: new Date("2027-03-02T10:00:00.000Z"),
          },
        ],
        limited: false,
        incomplete: false,
      });
    },
  );

  it("are only those of the active organization", async () => {
    signInTo(world.neighbour);

    expect(await getWaitingQuery()).toMatchObject({
      rows: [{ label: "PO 900" }],
    });
  });

  it("are those of the visited organization in service mode", async () => {
    signInTo(
      { userId: world.support, organizationId: world.orgA },
      "superadmin",
    );

    expect(await getWaitingQuery()).toMatchObject({
      rows: [{ label: "FV 12000" }, { label: "PO 7" }],
    });
  });
});

describe("the waiting list with a broken registration", () => {
  it("has the rows of the others and says that it is not complete", async () => {
    registerOnly({
      invoices: [
        invoices({
          where: () => {
            throw new RangeError("no department");
          },
        }),
      ],
      requests: [orders()],
    });
    signInTo(world.ola);

    expect(await getWaitingQuery()).toMatchObject({
      rows: [{ label: "PO 7" }],
      limited: false,
      incomplete: true,
    });
  });
});

describe("a visitor", () => {
  it("without a session goes to the sign-in page", async () => {
    await expect(getWaitingQuery()).rejects.toThrow(
      new Error("NEXT_REDIRECT /sign-in"),
    );
  });

  it("who does not belong to the active organization goes to its own page", async () => {
    signInTo({ userId: world.anna.userId, organizationId: world.orgB });

    await expect(getWaitingQuery()).rejects.toThrow(
      new Error("NEXT_REDIRECT /no-organization"),
    );
  });
});
