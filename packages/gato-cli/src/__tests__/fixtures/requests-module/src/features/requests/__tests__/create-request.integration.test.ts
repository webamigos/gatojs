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

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { createRequestCommand } from "../services/commands/create-request-command";
import {
  amountOf,
  countersOf,
  createWorld,
  historyOf,
  savedNumbers,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const NUMBER_TAKEN = {
  success: false,
  code: "numbering.number-taken",
  error: "This number is already taken",
};

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};

const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

let world: World;

function saved(number: string) {
  return { success: true, data: { id: expect.any(String), number } };
}

function januaryCounter(lastValue: number) {
  return [{ key: "requests.request", period: "2027-01", lastValue }];
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-05T10:00:00Z"),
  });
  world = await createWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.create with the next number", () => {
  it("saves a draft of the signed-in person as REQ/1/01/2027", async () => {
    await signInAs(world.anna, world.orgA);

    expect(await createRequestCommand({ title: "Desk" })).toEqual(
      saved("REQ/1/01/2027"),
    );
    expect(
      await withoutTenantScope("test assertion", () =>
        prisma.request.findMany({
          select: {
            organizationId: true,
            createdById: true,
            number: true,
            title: true,
            status: true,
          },
        }),
      ),
    ).toEqual([
      {
        organizationId: world.orgA,
        createdById: world.anna.id,
        number: "REQ/1/01/2027",
        title: "Desk",
        status: "draft",
      },
    ]);
  });

  it("starts the history of the request with the person who created it", async () => {
    await signInAs(world.basia, world.orgA);

    const { data } = await createRequestCommand({ title: "Desk" });

    expect(await historyOf(data?.id ?? "")).toEqual([
      {
        organizationId: world.orgA,
        workflow: "requests.request",
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        reason: null,
        source: "user",
        actorUserId: world.basia.id,
        serviceMode: false,
      },
    ]);
  });

  it("counts each organization on its own", async () => {
    await signInAs(world.anna, world.orgA);
    await createRequestCommand({ title: "Desk" });
    await signInAs(world.celina, world.orgB);

    expect(await createRequestCommand({ title: "Desk" })).toEqual(
      saved("REQ/1/01/2027"),
    );
    expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
    expect(await savedNumbers(world.orgB)).toEqual(["REQ/1/01/2027"]);
  });

  it("lets a member create a request with the next number", async () => {
    await signInAs(world.basia, world.orgA);

    expect(await createRequestCommand({ title: "Desk" })).toEqual(
      saved("REQ/1/01/2027"),
    );
  });

  it("takes the month from the time zone of the organization", async () => {
    await prisma.organization.update({
      where: { id: world.orgA },
      data: { timezone: "Europe/Warsaw" },
    });
    vi.setSystemTime(new Date("2027-01-31T23:30:00Z"));
    await signInAs(world.anna, world.orgA);

    expect(await createRequestCommand({ title: "Desk" })).toEqual(
      saved("REQ/1/02/2027"),
    );
  });

  it("gives 20 creates at once the numbers 1 to 20", async () => {
    await signInAs(world.anna, world.orgA);

    const results = await Promise.all(
      Array.from({ length: 20 }, () => createRequestCommand({ title: "Desk" })),
    );

    expect(results.filter(({ success }) => !success)).toEqual([]);
    expect(await savedNumbers(world.orgA)).toHaveLength(20);
    expect(new Set(await savedNumbers(world.orgA))).toEqual(
      new Set([
        "REQ/1/01/2027",
        "REQ/2/01/2027",
        "REQ/3/01/2027",
        "REQ/4/01/2027",
        "REQ/5/01/2027",
        "REQ/6/01/2027",
        "REQ/7/01/2027",
        "REQ/8/01/2027",
        "REQ/9/01/2027",
        "REQ/10/01/2027",
        "REQ/11/01/2027",
        "REQ/12/01/2027",
        "REQ/13/01/2027",
        "REQ/14/01/2027",
        "REQ/15/01/2027",
        "REQ/16/01/2027",
        "REQ/17/01/2027",
        "REQ/18/01/2027",
        "REQ/19/01/2027",
        "REQ/20/01/2027",
      ]),
    );
    expect(await countersOf(world.orgA)).toEqual(januaryCounter(20));
  });

  it("takes the number back when the request cannot be saved", async () => {
    await seedRequest({
      organizationId: world.orgA,
      number: "REQ/1/01/2027",
    });
    await signInAs(world.anna, world.orgA);

    expect(await createRequestCommand({ title: "Desk" })).toEqual(NUMBER_TAKEN);
    expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
    expect(await countersOf(world.orgA)).toEqual([]);
  });
});

describe("requests.create with a number entered by hand", () => {
  it("saves the number of an owner and continues after it", async () => {
    await signInAs(world.anna, world.orgA);

    expect(
      await createRequestCommand({ title: "Desk", number: "REQ/50/01/2027" }),
    ).toEqual(saved("REQ/50/01/2027"));
    expect(await createRequestCommand({ title: "Chair" })).toEqual(
      saved("REQ/51/01/2027"),
    );
  });

  it.each([
    ["a free number", "REQ/50/01/2027"],
    ["a number that is taken", "REQ/1/01/2027"],
    ["a number in a wrong format", "OLD-17"],
    ["a number too far ahead", "REQ/10002/01/2027"],
  ])(
    "refuses %s from a member because of the missing permission",
    async (_kind, number) => {
      await signInAs(world.basia, world.orgA);
      await createRequestCommand({ title: "Desk" });

      expect(await createRequestCommand({ title: "Chair", number })).toEqual(
        DENIED,
      );
      expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
      expect(await countersOf(world.orgA)).toEqual(januaryCounter(1));
    },
  );

  it("refuses a number that exists in the organization", async () => {
    await signInAs(world.anna, world.orgA);
    await createRequestCommand({ title: "Desk" });

    expect(
      await createRequestCommand({ title: "Chair", number: "REQ/1/01/2027" }),
    ).toEqual(NUMBER_TAKEN);
    expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
    expect(await countersOf(world.orgA)).toEqual(januaryCounter(1));
  });

  it("leaves the counter alone when an imported request already has the number", async () => {
    await seedRequest({
      organizationId: world.orgA,
      number: "REQ/50/01/2027",
    });
    await signInAs(world.anna, world.orgA);

    expect(
      await createRequestCommand({ title: "Desk", number: "REQ/50/01/2027" }),
    ).toEqual(NUMBER_TAKEN);
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it("accepts a number that only another organization uses", async () => {
    await seedRequest({
      organizationId: world.orgB,
      number: "REQ/50/01/2027",
    });
    await signInAs(world.anna, world.orgA);

    expect(
      await createRequestCommand({ title: "Desk", number: "REQ/50/01/2027" }),
    ).toEqual(saved("REQ/50/01/2027"));
  });

  it("saves one of two requests sent at once with the same number", async () => {
    await signInAs(world.anna, world.orgA);
    const input = { title: "Desk", number: "REQ/50/01/2027" };

    const results = await Promise.all([
      createRequestCommand(input),
      createRequestCommand(input),
    ]);

    expect(results).toHaveLength(2);
    expect(results).toContainEqual(saved("REQ/50/01/2027"));
    expect(results).toContainEqual(NUMBER_TAKEN);
    expect(await savedNumbers(world.orgA)).toEqual(["REQ/50/01/2027"]);
  });

  it("refuses a number in a wrong format", async () => {
    await signInAs(world.anna, world.orgA);

    expect(
      await createRequestCommand({ title: "Desk", number: "OLD-17" }),
    ).toEqual({
      success: false,
      code: "numbering.number-invalid",
      error: "The number does not match the required format",
    });
    expect(await savedNumbers(world.orgA)).toEqual([]);
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it.each(["REQ/10002/01/2027", "REQ/999999999/01/2027"])(
    "refuses %s, which is 10,001 or more ahead of the last number",
    async (number) => {
      await signInAs(world.anna, world.orgA);
      await createRequestCommand({ title: "Desk" });

      expect(await createRequestCommand({ title: "Chair", number })).toEqual({
        success: false,
        code: "numbering.number-too-far-ahead",
        error: "This number is too far ahead of the last one",
      });
      expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
      expect(await countersOf(world.orgA)).toEqual(januaryCounter(1));
    },
  );

  it("accepts a number exactly 10,000 ahead of the last number", async () => {
    await signInAs(world.anna, world.orgA);
    await createRequestCommand({ title: "Desk" });

    expect(
      await createRequestCommand({
        title: "Chair",
        number: "REQ/10001/01/2027",
      }),
    ).toEqual(saved("REQ/10001/01/2027"));
  });
});

describe("requests.create with an amount", () => {
  it.each([
    ["the amount that was sent", { amount: 12_000 }, 12_000],
    ["0 when no amount was sent", {}, 0],
  ])("saves %s", async (_kind, input, amount) => {
    await signInAs(world.basia, world.orgA);

    const { data } = await createRequestCommand({ title: "Desk", ...input });

    expect(await amountOf(data?.id ?? "")).toBe(amount);
  });

  it.each([-1, 1.5, "12000", null, 2_147_483_648])(
    "refuses the amount %j",
    async (amount) => {
      await signInAs(world.basia, world.orgA);

      expect(await createRequestCommand({ title: "Desk", amount })).toEqual({
        success: false,
        code: "core.invalid-input",
        error: "Invalid data",
      });
      expect(await savedNumbers(world.orgA)).toEqual([]);
    },
  );
});

describe("requests.create in service mode", () => {
  beforeEach(async () => {
    await signInAs(world.support, world.orgB);
  });

  it.each([
    ["the next number", { title: "Desk" }],
    ["a manual number", { title: "Desk", number: "REQ/50/01/2027" }],
  ])("refuses %s without the confirmation", async (_kind, input) => {
    expect(await createRequestCommand(input)).toEqual(CONFIRMATION_REQUIRED);
    expect(await savedNumbers(world.orgB)).toEqual([]);
    expect(await countersOf(world.orgB)).toEqual([]);
  });

  it("refuses the confirmation of another organization", async () => {
    expect(
      await createRequestCommand(
        { title: "Desk" },
        { serviceModeConfirmed: true, organizationId: world.orgA },
      ),
    ).toEqual(CONFIRMATION_REQUIRED);
    expect(await savedNumbers(world.orgA)).toEqual([]);
    expect(await savedNumbers(world.orgB)).toEqual([]);
  });

  it("saves in the confirmed organization only", async () => {
    expect(
      await createRequestCommand(
        { title: "Desk" },
        { serviceModeConfirmed: true, organizationId: world.orgB },
      ),
    ).toEqual(saved("REQ/1/01/2027"));
    expect(await savedNumbers(world.orgA)).toEqual([]);
    expect(await savedNumbers(world.orgB)).toEqual(["REQ/1/01/2027"]);
  });
});

describe("requests.create with a bad call", () => {
  it.each([
    ["nothing", null],
    ["no title", {}],
    ["an empty title", { title: "" }],
    ["a title that is not text", { title: 5 }],
    ["a number that is not text", { title: "Desk", number: 7 }],
  ])("refuses %s", async (_problem, input) => {
    await signInAs(world.anna, world.orgA);

    expect(await createRequestCommand(input)).toEqual({
      success: false,
      code: "core.invalid-input",
      error: "Invalid data",
    });
    expect(await savedNumbers(world.orgA)).toEqual([]);
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it("never saves in an organization named in the input", async () => {
    await signInAs(world.anna, world.orgA);

    await createRequestCommand({ title: "Desk", organizationId: world.orgB });

    expect(await savedNumbers(world.orgB)).toEqual([]);
    expect(await countersOf(world.orgB)).toEqual([]);
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(createRequestCommand({ title: "Desk" })).rejects.toMatchObject(
      { digest: "NEXT_REDIRECT;replace;/sign-in;307;" },
    );
    expect(await savedNumbers(world.orgA)).toEqual([]);
  });
});
