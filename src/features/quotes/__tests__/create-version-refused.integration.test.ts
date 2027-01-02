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

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { createVersionCommand } from "../services/commands/create-version-command";
import { lockQuote } from "../services/quote-client";
import { ALREADY_ACCEPTED } from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  seedDraft,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  COMPANY_NOT_FOUND,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  signInAs,
  storedQuote,
  storedVersions,
  UNKNOWN_ID,
} from "./quotes-fixture";
import { changeQuote, seedSent } from "./send-fixture";
import {
  madeVersion,
  makeVersion,
  seedNext,
  VERSION_IN_WORK,
} from "./versions-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const IN_WORK = ["draft", "pending_approval", "approved"];

describe("a quote with a version in work", () => {
  it.each(IN_WORK)(
    "gets no other one while the newer is %s",
    async (status) => {
      const quote = await seedSent(world);
      const newer = await seedNext(world, quote, 2, status);

      await expectNothingMoves(() => makeVersion(quote), VERSION_IN_WORK);
      await expectNothingMoves(() => makeVersion(newer), VERSION_IN_WORK);
    },
  );

  it.each(IN_WORK)(
    "gets no other one while its only version is %s",
    async (status) => {
      const quote = await seedDraft(world, withinTheLimit(world), { status });

      await expectNothingMoves(() => makeVersion(quote), VERSION_IN_WORK);
    },
  );
});

describe("a quote that the customer accepted", () => {
  it("gets no new version", async () => {
    const quote = await seedSent(world, { status: "accepted" });

    await expectNothingMoves(() => makeVersion(quote), ALREADY_ACCEPTED);
  });

  it("gets none from a later version that is not the accepted one either", async () => {
    const quote = await seedSent(world, { status: "accepted" });
    const later = await seedNext(world, quote, 2, "rejected");

    await expectNothingMoves(() => makeVersion(later), ALREADY_ACCEPTED);
  });
});

describe("a version that is not the latest", () => {
  it.each([
    ["superseded", "sent"],
    ["superseded", "rejected"],
    ["rejected", "rejected"],
    ["expired", "expired"],
    ["sent", "sent"],
  ])(
    "gives no new one: it is %s and the latest is %s",
    async (status, latest) => {
      const quote = await seedSent(world, { status });
      const second = await seedNext(world, quote, 2, latest);

      await expectNothingMoves(() => makeVersion(quote), RECORD_CHANGED);
      expect(await makeVersion(second)).toEqual(madeVersion(3));
    },
  );
});

describe("a version that is not there", () => {
  it("is one of an archived quote, an unknown one, and the id of a quote", async () => {
    const quote = await seedSent(world, { status: "rejected" });
    for (const versionId of [UNKNOWN_ID, quote.id]) {
      await expectNothingMoves(() => makeVersion({ versionId }), NOT_FOUND);
    }

    await changeQuote(quote.id, { archivedAt: SAVED_AT });
    await expectNothingMoves(() => makeVersion(quote), NOT_FOUND);
  });

  it("is one of another organization", async () => {
    const quote = await seedSent(world);
    await signInAs(world.celina, world.orgB);

    await expectNothingMoves(() => makeVersion(quote), NOT_FOUND);
  });

  it.each([
    { versionId: "1" },
    { versionId: null },
    { versionNumber: 5 },
    { validUntil: "2099-01-01" },
    { items: [] },
    { organizationId: UNKNOWN_ID },
  ])("is not read for the input %j", async (fields) => {
    const { versionId } = await seedSent(world);

    await expectNothingMoves(
      () => createVersionCommand({ versionId, ...fields }),
      INVALID_INPUT,
    );
  });
});

describe("two requests at the same moment", () => {
  it("make one version, and the second says that it is in work", async () => {
    const quote = await seedSent(world);

    const answers = await Promise.all([makeVersion(quote), makeVersion(quote)]);

    expect(
      answers.toSorted((a, b) => Number(b.success) - Number(a.success)),
    ).toEqual([madeVersion(2), VERSION_IN_WORK]);
    const versions = await storedVersions(quote.id);
    expect(versions.map(({ versionNumber }) => versionNumber)).toEqual([1, 2]);
    expect(await historyOf(versions[1]?.id ?? "")).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("wait for each other: an acceptance that was not finished leaves no new version", async () => {
    const quote = await seedSent(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.quoteVersion.updateMany({
          where: { id: quote.versionId, organizationId: world.orgA },
          data: { status: "accepted" },
        });
      },
      () => makeVersion(quote),
    );

    expect(answer).toEqual(ALREADY_ACCEPTED);
    expect(await storedVersions(quote.id)).toHaveLength(1);
    expect(received).toEqual([]);
  });
});

describe("a part of the new version that the database refuses", () => {
  it.each([
    "quotes",
    "quote_versions",
    "quote_items",
    "status_changes",
  ] as const)("leaves nothing: %s", async (table) => {
    const quote = await seedSent(world);
    await refuseQuoteWrites([table]);
    try {
      await expectNothingMoves(() => makeVersion(quote), SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }

    expect(await makeVersion(quote)).toEqual(madeVersion(2));
  });
});

// WHY: an error of the database itself ends the transaction, so the next query would fail anyway.
// Only a failure outside the database shows that the command does not take it for a missing person.
function failTheCheckOfThePerson(failure: Error) {
  const transaction = prisma.$transaction.bind(prisma) as (
    run: (tx: object) => Promise<unknown>,
  ) => Promise<unknown>;
  const withFailure = (run: (tx: object) => Promise<unknown>) =>
    transaction((tx) =>
      run(
        new Proxy(tx, {
          get: (client, key) =>
            key === "companyPerson"
              ? { findFirst: () => Promise.reject(failure) }
              : Reflect.get(client, key),
        }),
      ),
    );
  return vi
    .spyOn(prisma, "$transaction")
    .mockImplementation(withFailure as never);
}

describe("a check of the recipient that fails", () => {
  it.each([
    ["a lost connection", new Error("Connection lost"), SAVE_FAILED],
    [
      "a foreign error with the code of a missing person",
      Object.assign(new Error("Gone"), { code: "contacts.person-not-found" }),
      SAVE_FAILED,
    ],
    [
      "a refusal about something else",
      new DomainError("No company", { code: "contacts.company-not-found" }),
      COMPANY_NOT_FOUND,
    ],
  ])(
    "makes no version and keeps the person: %s",
    async (_name, failure, refusal) => {
      const quote = await seedSent(world);
      const broken = failTheCheckOfThePerson(failure);
      try {
        await expectNothingMoves(() => makeVersion(quote), refusal);
      } finally {
        broken.mockRestore();
      }

      expect(await storedQuote(quote.id)).toMatchObject({
        personId: world.own.anna,
      });
      expect(await makeVersion(quote)).toEqual(madeVersion(2));
    },
  );
});
