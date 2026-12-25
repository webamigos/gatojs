import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { isValidElement, type ReactNode } from "react";
import RequestsPage from "@/app/[locale]/(app)/requests/page";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";
import { CreateRequestForm } from "../components/create-request-form";
import { RequestsTable } from "../components/requests-table";
import { previewRequestNumber } from "../services/preview-request-number";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;

function contextOfA() {
  return { organizationId: world.orgA, timezone: "UTC" };
}

async function seedCounter(lastValue: number): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.numberSequence.create({
      data: {
        organizationId: world.orgA,
        key: "requests.request",
        period: "2027-01",
        lastValue,
      },
    }),
  );
}

function failCounterReads(error: Error): void {
  vi.spyOn(prisma.numberSequence, "findUnique").mockRejectedValue(error);
}

async function openPage(): Promise<{ form: unknown; numbers: string[] }> {
  const page = await RequestsPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve({}),
  });
  const children = (page.props as { children: ReactNode[] }).children;
  const propsOf = (component: unknown): unknown =>
    children.filter(isValidElement).find(({ type }) => type === component)
      ?.props;
  const { result } = propsOf(RequestsTable) as {
    result: { items: { number: string }[] };
  };
  return {
    form: propsOf(CreateRequestForm),
    numbers: result.items.map(({ number }) => number),
  };
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-05T10:00:00Z"),
  });
  world = await createWorld();
  await seedRequest({ organizationId: world.orgA, number: "REQ/7/01/2027" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("previewRequestNumber", () => {
  it("shows the last number of the period", async () => {
    await seedCounter(999_999_998);

    expect(await previewRequestNumber(contextOfA())).toBe(
      "REQ/999999999/01/2027",
    );
  });

  it("is null when the period has no numbers left", async () => {
    await seedCounter(999_999_999);

    expect(await previewRequestNumber(contextOfA())).toBeNull();
  });

  it.each([
    ["a failure of the database", new Error("connection lost")],
    [
      "a refusal for another reason",
      new DomainError("core.denied", { code: "core.denied" }),
    ],
  ])("passes on %s", async (_kind, error) => {
    failCounterReads(error);

    await expect(previewRequestNumber(contextOfA())).rejects.toBe(error);
  });
});

describe("the requests page", () => {
  it("shows the next number to a person who can set it", async () => {
    await seedCounter(7);
    await signInAs(world.anna, world.orgA);

    expect(await openPage()).toEqual({
      form: { nextNumber: "REQ/8/01/2027", canSetNumber: true },
      numbers: ["REQ/7/01/2027"],
    });
  });

  it("still lists the requests when the period has no numbers left", async () => {
    await seedCounter(999_999_999);
    await signInAs(world.anna, world.orgA);

    expect(await openPage()).toEqual({
      form: { nextNumber: null, canSetNumber: true },
      numbers: ["REQ/7/01/2027"],
    });
  });

  it("does not read the next number for a person who cannot set it", async () => {
    failCounterReads(new Error("the counter was read"));
    await signInAs(world.basia, world.orgA);

    expect(await openPage()).toEqual({
      form: { nextNumber: null, canSetNumber: false },
      numbers: ["REQ/7/01/2027"],
    });
  });
});
