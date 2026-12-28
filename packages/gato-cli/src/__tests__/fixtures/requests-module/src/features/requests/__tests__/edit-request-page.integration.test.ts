import { createElement, Fragment } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);
vi.mock("../components/edit-request-form", async (importOriginal) => {
  const { EditRequestForm } =
    await importOriginal<typeof import("../components/edit-request-form")>();
  type Props = Parameters<typeof EditRequestForm>[0];
  return {
    EditRequestForm: (props: Props) =>
      createElement(
        Fragment,
        null,
        createElement(EditRequestForm, props),
        createElement(
          "output",
          { "aria-label": "Version of the form" },
          props.request.version,
        ),
      ),
  };
});

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { shownPage } from "./page-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the form on the page of a request", () => {
  it("has the title, the amount and the moment of the last change", async () => {
    const id = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/1/03/2026",
      title: "Desk",
      amount: 12_000,
      createdAt: new Date("2026-02-01T08:00:00.000Z"),
    });
    await withoutTenantScope(
      "test seed",
      () =>
        prisma.$executeRaw`UPDATE requests SET updated_at = '2026-03-01T10:00:00.123456Z'::timestamptz WHERE id = ${id}::uuid`,
    );
    await signInAs(world.basia, world.orgA);

    const page = await shownPage(
      await RequestPage({ params: Promise.resolve({ locale: "en", id }) }),
    );

    expect(
      page.getByRole("textbox", { name: "Title" }).getAttribute("value"),
    ).toBe("Desk");
    expect(page.getByLabelText("Amount")).toHaveProperty("value", "12000");
    expect(page.getByRole("button", { name: "Save" })).toBeDefined();
    expect(
      page.getByRole("status", { name: "Version of the form" }).textContent,
    ).toBe("2026-03-01T10:00:00.123Z");
  });
});
