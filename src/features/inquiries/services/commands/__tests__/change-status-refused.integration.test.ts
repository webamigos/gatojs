import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B, OTHER_KEY } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  NOW,
  received,
  recordEvents,
  seedForm,
  signInAs,
  storedInquiries,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  changeStatus,
  joinOrganization,
  NOT_ALLOWED,
  RESULT_MISSING,
  seedInquiry,
  STATUS_CHANGED,
  STATUS_RECORD_NOT_FOUND,
  storedHistory,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";

let world: World;
let formId: string;

async function expectNothingMoves(
  attempt: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await storedInquiries();
  expect(await attempt()).toEqual(answer);
  expect(await storedInquiries()).toEqual(before);
  expect(await storedHistory()).toEqual([]);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  await signInAs(world.marek, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("finishing an inquiry without a right result", () => {
  it.each<[string, Record<string, unknown> | undefined]>([
    ["no values", undefined],
    ["no result", {}],
    ["a result that is null", { result: null }],
    ["an empty result", { result: "" }],
    ["an unknown result", { result: "lost" }],
    ["a result with a space", { result: "quote " }],
    ["a list of results", { result: ["quote"] }],
  ])("is refused with %s", async (_label, values) => {
    const id = await seedInquiry(ORG_A, formId);

    await expectNothingMoves(
      () => changeStatus(id, "finish", "new", values),
      RESULT_MISSING,
    );
  });
});

describe("a change that does not fit the status", () => {
  it.each([
    ["start", "in_progress"],
    ["start", "done"],
    ["start", "spam"],
    ["finish", "done"],
    ["finish", "spam"],
    ["mark-spam", "done"],
    ["mark-spam", "spam"],
    ["not-spam", "new"],
    ["not-spam", "in_progress"],
    ["not-spam", "done"],
    ["reopen", "new"],
    ["reopen", "in_progress"],
    ["reopen", "spam"],
    ["delete", "new"],
  ])("%s of an inquiry that is %s is refused", async (transition, status) => {
    const id = await seedInquiry(ORG_A, formId, { status });

    await expectNothingMoves(
      () => changeStatus(id, transition, status, { result: "quote" }),
      NOT_ALLOWED,
    );
  });

  it("is refused when somebody changed the status in the meantime", async () => {
    const id = await seedInquiry(ORG_A, formId, { status: "done" });

    await expectNothingMoves(
      () => changeStatus(id, "start", "new"),
      STATUS_CHANGED,
    );
  });

  it("succeeds once when two people change the status at once", async () => {
    const id = await seedInquiry(ORG_A, formId);

    const results = await Promise.all([
      changeStatus(id, "start", "new"),
      changeStatus(id, "start", "new"),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results).toContainEqual(STATUS_CHANGED);
    expect(await storedHistory()).toHaveLength(1);
    expect(received).toHaveLength(1);
  });
});

describe("an inquiry that cannot be found", () => {
  it("does not exist for an unknown id", async () => {
    await seedInquiry(ORG_A, formId);

    await expectNothingMoves(
      () => changeStatus(UNKNOWN_ID, "start", "new"),
      STATUS_RECORD_NOT_FOUND,
    );
  });

  it.each([
    ["start", "new", undefined],
    ["finish", "new", { result: "quote" }],
    ["mark-spam", "new", undefined],
    ["not-spam", "spam", undefined],
    ["reopen", "done", undefined],
  ])(
    "does not exist for %s by a person of another organization",
    async (transition, status, values) => {
      const id = await seedInquiry(ORG_A, formId, { status });
      await signInAs(world.celina, ORG_B);

      await expectNothingMoves(
        () => changeStatus(id, transition, status, values),
        STATUS_RECORD_NOT_FOUND,
      );
    },
  );

  it("does not exist for a person of two organizations who works in the other one", async () => {
    const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
    const id = await seedInquiry(ORG_B, formOfB);
    await joinOrganization(world.marek, ORG_B);

    await expectNothingMoves(
      () => changeStatus(id, "start", "new"),
      STATUS_RECORD_NOT_FOUND,
    );
    expect(await storedInquiry(id)).toMatchObject({ ownerId: null });
  });
});
