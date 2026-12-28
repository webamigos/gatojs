import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).pageIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import { TransitionActions } from "@/features/workflows/components/transition-actions";
import { prisma } from "@/shared/lib/prisma";
import { pageLocale, type PageLocale } from "./next-fixture";
import { shownPage } from "./page-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

type Element = ReactElement<Record<string, unknown>>;

let world: World;
let id: string;

function elementsIn(node: unknown): Element[] {
  if (Array.isArray(node)) {
    return node.flatMap(elementsIn);
  }
  if (!isValidElement<Record<string, unknown>>(node)) {
    return [];
  }
  return [node, ...Object.values(node.props).flatMap(elementsIn)];
}

async function summaryOfPage(locale: PageLocale) {
  pageLocale.value = locale;
  const page = await RequestPage({ params: Promise.resolve({ locale, id }) });
  const menu = elementsIn(page).find(({ type }) => type === TransitionActions);
  return shownPage(menu?.props.summary as ReactNode, locale);
}

beforeEach(async () => {
  world = await createWorld();
  id = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/03/2027",
    title: "Server",
    status: "submitted",
    amount: 12_000,
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the page of a request", () => {
  it.each([
    ["en", "Amount: 12,000"],
    ["pl", "Kwota: 12\u00a0000"],
  ] as const)(
    "gives the menu the title and the amount to show in the dialog in %s",
    async (locale, amount) => {
      const summary = await summaryOfPage(locale);

      expect(summary.getByText("Server")).toBeDefined();
      expect(summary.getByText(/12/).textContent).toBe(amount);
    },
  );
});
