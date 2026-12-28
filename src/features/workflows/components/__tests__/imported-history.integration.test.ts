import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { invoiceConfig } =
    await import("../../__tests__/invoice-access-fixture");
  return {
    default: { ...invoiceConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  const invoices = { key: "invoices", nav: [], routePrefixes: [] };
  return { modules: [...invoiceModules, invoices] };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { prisma } from "@/shared/lib/prisma";
import {
  importInJob,
  oldChange,
  type OldChange,
} from "../../__tests__/imported-history-fixture";
import { invoiceWorkflow } from "../../__tests__/invoice-workflow-fixture";
import {
  createInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import type { RequestRow } from "../../__tests__/transition-world-fixture";
import { signInTo } from "../../__tests__/waiting-session-fixture";
import { StatusHistory } from "../status-history";

let world: InvoiceWorld;
let invoice: RequestRow;

beforeEach(async () => {
  probe.reset();
  requestLocale.value = "en";
  world = await createInvoiceWorld();
  invoice = await createInvoice(world.anna, "500", "approved");
  await prisma.user.update({
    where: { id: world.ola.userId },
    data: { name: "Runner" },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function shownAfterImport(changes?: OldChange[]): Promise<string> {
  await importInJob(invoice, {
    changes,
    workflow: invoiceWorkflow,
    actorUserId: world.ola.userId,
  });
  signInTo(world.anna);
  return renderToStaticMarkup(
    await StatusHistory({ workflow: invoiceWorkflow, recordId: invoice.id }),
  );
}

function rowsOf(html: string): string[] {
  return html
    .replace(/<time[^>]*>[^<]*<\/time>/g, "")
    .split("<li")
    .slice(1)
    .map((row) =>
      `<li${row}`
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    );
}

describe("the history of an imported invoice", () => {
  it.each([
    [
      "en",
      [
        "Submitted changed to Approved A. Jones Imported Within budget",
        "Draft changed to Submitted Unknown author Imported",
        "Created Draft J. Smith Imported",
      ],
    ],
    [
      "pl",
      [
        "Złożona zmieniono na Zatwierdzona A. Jones Import Within budget",
        "Szkic zmieniono na Złożona Nieznany autor Import",
        "Utworzono Szkic J. Smith Import",
      ],
    ],
  ] as const)(
    "shows in %s the old authors and dates, and not who ran the import",
    async (locale, rows) => {
      requestLocale.value = locale;

      const html = await shownAfterImport();

      expect(rowsOf(html)).toEqual(rows);
      expect(html).not.toContain("Runner");
      expect(
        [...html.matchAll(/<time dateTime="([^"]*)"/g)].map(([, at]) => at),
      ).toEqual([
        "2020-01-05T00:00:00.000Z",
        "2020-01-03T00:00:00.000Z",
        "2020-01-02T00:00:00.000Z",
      ]);
    },
  );

  it("keeps the order of changes of one day", async () => {
    const html = await shownAfterImport([
      oldChange(null, "draft", "2020-01-02", { author: "One" }),
      oldChange("draft", "submitted", "2020-01-02", { author: "Two" }),
      oldChange("submitted", "approved", "2020-01-02", { author: "Three" }),
    ]);

    expect(rowsOf(html)).toEqual([
      "Submitted changed to Approved Three Imported",
      "Draft changed to Submitted Two Imported",
      "Created Draft One Imported",
    ]);
  });
});
