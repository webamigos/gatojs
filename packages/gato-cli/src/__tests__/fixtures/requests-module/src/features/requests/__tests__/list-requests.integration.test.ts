import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { listRequestsQuery } from "../services/queries/list-requests-query";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;

async function shownNumbers(input: unknown): Promise<string[]> {
  const { items } = await listRequestsQuery(input);
  return items.map(({ number }) => number);
}

beforeEach(async () => {
  world = await createWorld();
  await seedRequest({
    organizationId: world.orgA,
    number: "REQ/2/01/2027",
    title: "Desk",
    createdAt: new Date("2027-01-02T10:00:00Z"),
  });
  await seedRequest({
    organizationId: world.orgA,
    number: "REQ/9/01/2027",
    title: "Lamp",
    status: "submitted",
    createdAt: new Date("2027-01-09T10:00:00Z"),
  });
  await seedRequest({
    organizationId: world.orgA,
    number: "REQ/10/01/2027",
    title: "Desk",
    createdAt: new Date("2027-01-10T10:00:00Z"),
  });
  await seedRequest({
    organizationId: world.orgB,
    number: "REQ/3/01/2027",
    title: "Desk",
    createdAt: new Date("2027-01-03T10:00:00Z"),
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("listRequestsQuery", () => {
  it("shows the requests of the active organization, the newest first and not in the order of the text", async () => {
    await signInAs(world.anna, world.orgA);

    const page = await listRequestsQuery({});

    expect(page).toMatchObject({
      totalItems: 3,
      totalPages: 1,
      currentPage: 1,
    });
    expect(page.items).toHaveLength(3);
    expect(page.items).toMatchObject([
      {
        id: expect.any(String),
        number: "REQ/10/01/2027",
        title: "Desk",
        status: "draft",
        createdAt: new Date("2027-01-10T10:00:00Z"),
      },
      {
        id: expect.any(String),
        number: "REQ/9/01/2027",
        title: "Lamp",
        status: "submitted",
        createdAt: new Date("2027-01-09T10:00:00Z"),
      },
      {
        id: expect.any(String),
        number: "REQ/2/01/2027",
        title: "Desk",
        status: "draft",
        createdAt: new Date("2027-01-02T10:00:00Z"),
      },
    ]);
  });

  it("shows another organization only its own request", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await shownNumbers({})).toEqual(["REQ/3/01/2027"]);
  });

  it.each([
    ["title", "desk", ["REQ/10/01/2027", "REQ/2/01/2027"]],
    ["number", "REQ/9/", ["REQ/9/01/2027"]],
    ["number of another organization", "REQ/3/", []],
  ])(
    "searches by %s in the active organization only",
    async (_field, search, numbers) => {
      await signInAs(world.anna, world.orgA);

      const page = await listRequestsQuery({ search });

      expect(page.items.map(({ number }) => number)).toEqual(numbers);
      expect(page.totalItems).toBe(numbers.length);
    },
  );

  it("sorts by title and puts the newer of two equal titles first", async () => {
    await signInAs(world.anna, world.orgA);

    expect(await shownNumbers({ sortBy: "title", sortDir: "asc" })).toEqual([
      "REQ/10/01/2027",
      "REQ/2/01/2027",
      "REQ/9/01/2027",
    ]);
  });

  it("keeps the default order for an unknown column", async () => {
    await signInAs(world.anna, world.orgA);

    expect(await shownNumbers({ sortBy: "organizationId" })).toEqual([
      "REQ/10/01/2027",
      "REQ/9/01/2027",
      "REQ/2/01/2027",
    ]);
  });

  it("shows the last page for a page after the end", async () => {
    await signInAs(world.anna, world.orgA);

    const page = await listRequestsQuery({ page: "7" });

    expect(page.currentPage).toBe(1);
    expect(page.items).toHaveLength(3);
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(listRequestsQuery({})).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  });
});
