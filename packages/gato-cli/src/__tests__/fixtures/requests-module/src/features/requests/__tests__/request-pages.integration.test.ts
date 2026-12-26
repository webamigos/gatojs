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

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import RequestsPage from "@/app/[locale]/(app)/requests/page";
import { prisma } from "@/shared/lib/prisma";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { shownPage, within, type Shown } from "./page-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

let world: World;

async function openList(): Promise<Shown> {
  return shownPage(
    await RequestsPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

async function openRequest(id: string): Promise<Shown> {
  return shownPage(
    await RequestPage({ params: Promise.resolve({ locale: "en", id }) }),
  );
}

async function rowOf(title: string): Promise<Shown> {
  const list = await openList();
  return within(list.getByRole("row", { name: new RegExp(title) }));
}

function changeStatus(scope: Shown, number: string): HTMLElement | null {
  return scope.queryByRole("button", { name: `Change status: ${number}` });
}

beforeEach(async () => {
  world = await createWorld();
  await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    title: "Desk",
    createdById: world.anna.id,
  });
  await seedRequest({
    organizationId: world.orgA,
    number: "REQ/2/01/2027",
    title: "Lamp",
    status: "in-review",
    createdById: world.anna.id,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of requests", () => {
  it("shows the status and the menu of each request", async () => {
    await signInAs(world.anna, world.orgA);

    const desk = await rowOf("Desk");

    expect(desk.getByText("Draft")).toBeDefined();
    expect(changeStatus(desk, "REQ/1/01/2027")).not.toBeNull();
  });

  it("links the number to the page of the request", async () => {
    const chair = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/3/01/2027",
      title: "Chair",
    });
    await signInAs(world.anna, world.orgA);

    const link = (await rowOf("Chair")).getByRole("link", {
      name: "REQ/3/01/2027",
    });

    expect(link.getAttribute("href")).toBe(`/requests/${chair}`);
  });

  it("still shows every request when a status was renamed in the definition only", async () => {
    await signInAs(world.anna, world.orgA);

    const lamp = await rowOf("Lamp");

    expect(lamp.getByText("in-review")).toBeDefined();
    expect(lamp.queryByRole("button", { name: /^Change status/ })).toBeNull();
    expect((await rowOf("Desk")).getByText("Draft")).toBeDefined();
  });
});

describe("the page of a request", () => {
  it("shows the number, the title, the menu and the history", async () => {
    const chair = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/3/01/2027",
      title: "Chair",
      createdById: world.basia.id,
    });
    await signInAs(world.basia, world.orgA);
    await transitionRequestCommand({
      recordId: chair,
      transition: "submit",
      from: "draft",
    });

    const page = await openRequest(chair);

    expect(page.getAllByText(/REQ\/3\/01\/2027/)).not.toEqual([]);
    expect(page.getAllByText(/Chair/)).not.toEqual([]);
    expect(changeStatus(page, "REQ/3/01/2027")).not.toBeNull();
    const change = within(page.getByRole("listitem"));
    expect(change.getByText("Draft")).toBeDefined();
    expect(change.getByText("Submitted")).toBeDefined();
    expect(change.getByText("basia")).toBeDefined();
  });

  it("does not exist for a request of another organization", async () => {
    const foreign = await seedRequest({
      organizationId: world.orgB,
      number: "REQ/1/01/2027",
      title: "Secret",
    });
    await signInAs(world.anna, world.orgA);

    await expect(openRequest(foreign)).rejects.toMatchObject(NOT_FOUND);
  });

  it.each([UNKNOWN_ID, "1"])("does not exist for the id %s", async (id) => {
    await signInAs(world.anna, world.orgA);

    await expect(openRequest(id)).rejects.toMatchObject(NOT_FOUND);
  });
});
