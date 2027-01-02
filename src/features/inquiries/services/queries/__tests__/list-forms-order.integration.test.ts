import { afterAll, expect, it, vi } from "vitest";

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
import {
  KEY,
  ORG_A,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../../__tests__/inquiries-data";
import {
  createWorld,
  seedForm,
  signInAs,
} from "../../../__tests__/inquiries-fixture";
import { listFormsQuery } from "../list-forms-query";

const LOW_ID = "0190a000-0000-7000-8000-000000000001";
const MIDDLE_ID = "0190a000-0000-7000-8000-000000000002";
const HIGH_ID = "0190a000-0000-7000-8000-000000000003";

afterAll(async () => {
  await prisma.$disconnect();
});

it("the list has the oldest form first, and forms of one moment by id", async () => {
  const { olga } = await createWorld();
  const january = new Date("2027-01-01T00:00:00.000Z");
  await seedForm(ORG_A, {
    id: LOW_ID,
    key: KEY,
    title: "A",
    createdAt: new Date("2027-01-01T00:00:00.001Z"),
    updatedAt: january,
  });
  await seedForm(ORG_A, {
    id: HIGH_ID,
    key: OTHER_KEY,
    title: "B",
    createdAt: january,
  });
  await seedForm(ORG_A, {
    id: MIDDLE_ID,
    key: UNKNOWN_KEY,
    title: "C",
    createdAt: january,
  });
  await signInAs(olga, ORG_A);

  expect((await listFormsQuery()).map(({ id }) => id)).toEqual([
    MIDDLE_ID,
    HIGH_ID,
    LOW_ID,
  ]);
});
