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

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  DECIDE,
  invoiceWorkflow,
  withInvoiceNeeds,
} from "../../__tests__/invoice-workflow-fixture";
import {
  announced,
  approve,
  createInvoice,
  createInvoiceWorld,
  outcomeOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { startWorkflow } from "../../api";
import { StatusHistory } from "../status-history";

let world: InvoiceWorld;
let big: RequestRow;

beforeEach(async () => {
  probe.reset();
  announced.length = 0;
  requestLocale.value = "en";
  world = await createInvoiceWorld();
  big = await createInvoice(world.anna, "12000", "draft");
  await inRequestOf(world.anna, () =>
    prisma.$transaction((tx) =>
      startWorkflow(tx, invoiceWorkflow, world.anna, big.id),
    ),
  );
  expect(
    await outcomeOf(world.anna, {
      recordId: big.id,
      transition: "submit",
      from: "draft",
    }),
  ).toBe("draft -> submitted");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function signIn({ userId, organizationId }: OrgContext): void {
  probe.session = {
    user: { id: userId, role: "user" },
    session: {
      id: "session-1",
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  };
}

async function shownTo(
  person: OrgContext,
  workflow = invoiceWorkflow,
): Promise<string[]> {
  signIn(person);
  const html = renderToStaticMarkup(
    await StatusHistory({ workflow, recordId: big.id }),
  );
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

describe("the history of an invoice that two people approved", () => {
  it.each([
    [
      "en",
      [
        "Submitted changed to Approved fin",
        "Approval given: Approve head",
        "Draft changed to Submitted anna",
        "Created Draft anna",
      ],
    ],
    [
      "pl",
      [
        "Złożona zmieniono na Zatwierdzona fin",
        "Zatwierdzenie: Zatwierdź head",
        "Szkic zmieniono na Złożona anna",
        "Utworzono Szkic anna",
      ],
    ],
  ] as const)("shows in %s both people, newest first", async (locale, rows) => {
    expect(await approve(world.head, big)).toBe("submitted -> submitted");
    expect(await approve(world.fin, big)).toBe("submitted -> approved");
    requestLocale.value = locale;

    expect(await shownTo(world.anna)).toEqual(rows);
  });

  it("names an approval of any two people once, without a permission key", async () => {
    const workflow = withInvoiceNeeds(() => [DECIDE, DECIDE]);
    await approve(world.head, big, workflow);
    const { approvalFor } = await prisma.statusChange.findFirstOrThrow({
      where: { organizationId: world.orgA, actorUserId: world.head.userId },
      select: { approvalFor: true },
    });
    expect(approvalFor).toEqual(["invoices.decide", "invoices.decide"]);

    expect(await shownTo(world.anna, workflow)).toEqual([
      "Approval given: Approve head",
      "Draft changed to Submitted anna",
      "Created Draft anna",
    ]);
  });

  it("is empty for the owner of another organization", async () => {
    await approve(world.head, big);

    expect(await shownTo(world.neighbour)).toEqual([]);
  });
});
