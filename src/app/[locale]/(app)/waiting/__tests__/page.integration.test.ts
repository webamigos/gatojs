import type { ComponentProps } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("@/features/workflows/__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("@/features/workflows/__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("@/features/workflows/__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/workflows/__tests__/waiting-session-fixture"))
      .waitingIntl,
);
vi.mock("@/i18n/routing", async () => {
  const { createElement: element } = await import("react");
  return {
    redirect: ({ href }: { href: string }) => {
      throw new Error(`NEXT_REDIRECT ${href}`);
    },
    Link: (props: ComponentProps<"a">) => element("a", props),
  };
});
vi.mock("@/shared/lib/auth", async () => {
  const { probe } =
    await import("@/features/workflows/__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});
// WHY: request-auth imports auth on each read, and vitest gives the real module to parallel imports.
vi.mock("@/shared/lib/auth/request-auth", async (importOriginal) => {
  const { probe } =
    await import("@/features/workflows/__tests__/requests-module-fixture");
  return {
    ...(await importOriginal<typeof RequestAuthModule>()),
    readAuthoritativeSession: async () => probe.session,
  };
});

import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "@/features/workflows/__tests__/invoice-world-fixture";
import {
  requestLocale,
  type TestLocale,
} from "@/features/workflows/__tests__/request-intl-fixture";
import { probe } from "@/features/workflows/__tests__/requests-module-fixture";
import {
  shownPage,
  within,
} from "@/features/workflows/__tests__/waiting-page-fixture";
import {
  invoices,
  orders,
  registerEverything,
  registerOnly,
} from "@/features/workflows/__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "@/features/workflows/__tests__/waiting-rows-fixture";
import { signInTo } from "@/features/workflows/__tests__/waiting-session-fixture";
import type * as RequestAuthModule from "@/shared/lib/auth/request-auth";
import { prisma } from "@/shared/lib/prisma";
import WaitingPage from "../page";

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  registerEverything();
  requestLocale.value = "en";
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function openPage(locale: TestLocale = "en") {
  requestLocale.value = locale;
  return shownPage(
    await WaitingPage({ params: Promise.resolve({ locale }) }),
    locale,
  );
}

const LIMITED = "The oldest records are shown. There may be more";
const EMPTY = "Nothing is waiting for you";

describe("the page of the records that wait for me", () => {
  it.each([
    ["en", "Waiting for me", "Invoice", "Submitted · 0 of 2"],
    ["pl", "Czeka na mnie", "Faktura", "Złożona · 0 z 2"],
  ] as const)(
    "has its title and a link to the record in %s",
    async (locale, title, kind, status) => {
      const { id } = await seedRecord(world.anna, {
        amount: "12000",
        since: "2027-03-01T10:00:00.000Z",
      });
      signInTo(world.head);

      const page = await openPage(locale);

      expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeDefined();
      const row = within(page.getByRole("row", { name: /FV 12000/ }));
      expect(row.getByText(kind)).toBeDefined();
      expect(row.getByText(status)).toBeDefined();
      expect(
        row.getByRole("link", { name: "FV 12000" }).getAttribute("href"),
      ).toBe(`/invoices/${id}`);
    },
  );

  it("shows 50 of 60 records, the oldest first, and says that there may be more", async () => {
    await seedMany(world.anna, 60, (index) => ({
      amount: String(1_000 + index),
      since: minuteOf("2027-03-01", index),
    }));
    signInTo(world.head);

    const links = (await openPage()).getAllByRole("link");

    expect(links).toHaveLength(50);
    expect(links[0]?.textContent).toBe("FV 1000");
    expect(links[49]?.textContent).toBe("FV 1049");
    expect((await openPage()).getByText(LIMITED)).toBeDefined();
  });

  it("shows a long name whole, although the mail cuts it", async () => {
    const label = "x".repeat(300);
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id }) => ({ label, href: `/invoices/${id}` }),
        }),
      ],
    });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    signInTo(world.head);

    expect((await openPage()).getByRole("link", { name: label })).toBeDefined();
  });

  it("shows all 50 records without that sentence", async () => {
    await seedMany(world.anna, 50, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));
    signInTo(world.head);

    const page = await openPage();

    expect(page.getAllByRole("link")).toHaveLength(50);
    expect(page.queryByText(LIMITED)).toBeNull();
  });

  it("is empty for the author, who decides about nothing", async () => {
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    signInTo(world.anna);

    const page = await openPage();

    expect(page.getByText(EMPTY)).toBeDefined();
    expect(page.queryByRole("link")).toBeNull();
  });

  it("is empty when no workflow is registered", async () => {
    registerOnly({});
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
    });
    signInTo(world.ola);

    expect((await openPage()).getByText(EMPTY)).toBeDefined();
  });

  it.each([
    [
      "en",
      "Some records could not be loaded, so this list is not complete.",
      EMPTY,
    ],
    [
      "pl",
      "Nie udało się wczytać części rekordów, więc ta lista jest niepełna.",
      "Nic na Ciebie nie czeka",
    ],
  ] as const)(
    "says in %s that records are missing when a workflow is broken, with and without a row",
    async (locale, notice, empty) => {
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

      const withoutRow = await openPage(locale);
      expect(withoutRow.getByText(notice)).toBeDefined();
      expect(withoutRow.queryByText(empty)).toBeNull();

      await seedRecord(world.anna, {
        amount: "7",
        since: "2027-03-01T10:00:00.000Z",
        status: "open",
      });
      const withRow = await openPage(locale);
      expect(withRow.getByText(notice)).toBeDefined();
      expect(withRow.getByRole("link", { name: "PO 7" })).toBeDefined();
    },
  );

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(openPage()).rejects.toThrow(
      new Error("NEXT_REDIRECT /sign-in"),
    );
  });
});
