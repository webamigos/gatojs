import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import {
  ADDRESS,
  FORM_FIELDS,
  KEY,
  ORG_A,
  ORG_B,
  ORG_B_IN_ADDRESS,
} from "../../__tests__/inquiries-data";
import {
  changeStoredForm,
  createWorld,
  NOW,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  type World,
} from "../../__tests__/inquiries-fixture";
import { publicFormAt } from "../public-form";

const SHOWN = {
  ...FORM_FIELDS,
  organizationName: "Alfa",
  version: SAVED_VERSION,
  openedAt: Date.UTC(2027, 2, 1, 10),
};

let world: World;
let formId: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A, {
    isConfirmationOn: false,
    notifiedUserIds: [world.olga.id],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("a visitor sees the texts, the name of the company and the moment of opening, and no ids or settings of mails", async () => {
  expect(await publicFormAt(ADDRESS)).toStrictEqual(SHOWN);
});

it("somebody signed in to another organization sees the same", async () => {
  await signInAs(world.celina, ORG_B);

  expect(await publicFormAt(ADDRESS)).toStrictEqual(SHOWN);
});

it("a wrong address, another organization and a closed form look the same", async () => {
  expect(await publicFormAt("acme")).toBeNull();
  expect(await publicFormAt(`${ORG_B_IN_ADDRESS}${KEY}`)).toBeNull();
  await changeStoredForm(formId, { closedAt: SAVED_AT });
  expect(await publicFormAt(ADDRESS)).toBeNull();
});
