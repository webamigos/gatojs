import { within } from "@testing-library/dom";
// @ts-expect-error jsdom ships no types and the project does not install them
import { JSDOM } from "jsdom";
import { createElement, type ComponentProps } from "react";
import { prerender } from "react-dom/static";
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

import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "@/features/workflows/__tests__/invoice-world-fixture";
import {
  MESSAGES,
  requestLocale,
  type TestLocale,
} from "@/features/workflows/__tests__/request-intl-fixture";
import { probe } from "@/features/workflows/__tests__/requests-module-fixture";
import {
  registerEverything,
  registerOnly,
} from "@/features/workflows/__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "@/features/workflows/__tests__/waiting-rows-fixture";
import { signInTo } from "@/features/workflows/__tests__/waiting-session-fixture";
import { prisma } from "@/shared/lib/prisma";
import { TestIntlProvider } from "@/test/intl";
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
  const props: ComponentProps<typeof TestIntlProvider> = {
    locale,
    timeZone: "UTC",
    messages: MESSAGES[locale],
    children: await WaitingPage({ params: Promise.resolve({ locale }) }),
  };
  const { prelude } = await prerender(createElement(TestIntlProvider, props));
  const html = await new Response(prelude).text();
  return within(new JSDOM(html).window.document.body as HTMLElement);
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

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(openPage()).rejects.toThrow(
      new Error("NEXT_REDIRECT /sign-in"),
    );
  });
});
