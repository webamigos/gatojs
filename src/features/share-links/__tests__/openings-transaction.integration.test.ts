import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("./openings-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("./openings-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./openings-mocks")).routingThatRedirects,
);
vi.mock("@/modules.data.generated", async (importOriginal) =>
  (await import("./openings-mocks")).withTestModule(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  ),
);
vi.mock("@/server-registry.generated", async (importOriginal) =>
  (await import("./openings-mocks")).withTestTargets(
    await importOriginal<typeof import("@/server-registry.generated")>(),
  ),
);

import { moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import { recordOpening } from "../services/commands/record-opening";
import { revokeShareLink } from "../services/commands/revoke-share-link";
import {
  audits,
  createWorld,
  NOW,
  received,
  recordTraces,
  seedLink,
  signInAs,
  storedLink,
  storedOpenings,
  type World,
  YESTERDAY,
} from "./openings-world";
import { ORG_A, TOKEN } from "./share-links-fixture";

const refusedJobs: string[] = [];

function queueThatRefuses(event: string) {
  return {
    id: `probe.refuse-${event}`,
    queued: {
      job: "probe.refused",
      payload: () => {
        refusedJobs.push(event);
        throw new Error("the queue refuses the job");
      },
    },
  };
}

let world: World;

beforeAll(() => {
  recordTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: {
      "share-links.opened": queueThatRefuses("share-links.opened"),
      "share-links.revoked": queueThatRefuses("share-links.revoked"),
    },
  });
});

beforeEach(async () => {
  world = await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  refusedJobs.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("an opening is not saved when the job of its event cannot be queued", async () => {
  const id = await seedLink(ORG_A, { lastOpenedAt: YESTERDAY });

  await expect(
    recordOpening({ token: TOKEN, target: "test.record" }),
  ).resolves.toBeUndefined();

  expect(refusedJobs).toEqual(["share-links.opened"]);
  expect(await storedOpenings(ORG_A)).toEqual([]);
  expect(await storedLink(ORG_A, id)).toMatchObject({
    lastOpenedAt: YESTERDAY,
  });
  expect(received).toEqual([]);
});

it("a link stays open when the job of its closing cannot be queued", async () => {
  const id = await seedLink(ORG_A);
  signInAs(world.paula, ORG_A);

  expect(await revokeShareLink({ id })).toEqual({
    success: false,
    code: "share-links.close-failed",
    error: "The link could not be closed. Try again",
  });

  expect(refusedJobs).toEqual(["share-links.revoked"]);
  expect(await storedLink(ORG_A, id)).toMatchObject({
    revokedAt: null,
    revokedById: null,
  });
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
});
