import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import {
  contextOf,
  countersOf,
  createWorld,
  inRequestOf,
  requests,
  seedCounter,
  type Tx,
  type World,
} from "../../__tests__/numbering-database-fixture";
import {
  claimNumber,
  nextNumber,
  previewNextNumber,
  raiseSequence,
} from "../../api";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await seedCounter(world.orgB, 5);
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Context = ReturnType<typeof contextOf>;

const day = "2027-01-05";

const calls: [string, (tx: Tx, context: Context) => Promise<unknown>][] = [
  ["nextNumber", (tx, context) => nextNumber(tx, context, requests, { day })],
  [
    "claimNumber",
    (tx, context) => claimNumber(tx, context, requests, "REQ/9/01/2027"),
  ],
  [
    "previewNextNumber",
    (_tx, context) => previewNextNumber(context, requests, { day }),
  ],
  [
    "raiseSequence",
    (tx, context) => raiseSequence(tx, context, requests, { day, value: 9 }),
  ],
];

const scopes = [
  ["a request", inRequestOf],
  ["a job", runInOrganizationScope],
] as const;

describe.each(scopes)("in %s of organization A", (_scope, runInScope) => {
  it.each(calls)(
    "%s refuses the context of organization B",
    async (_name, call) => {
      await expect(
        runInScope(world.orgA, () =>
          prisma.$transaction((tx) => call(tx, contextOf(world.orgB))),
        ),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "NumberSequence",
      });
      expect(await countersOf(world.orgB)).toEqual([
        { key: "requests.request", period: "2027-01", lastValue: 5 },
      ]);
    },
  );
});
