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
import { archiveCompanyCommand } from "../services/commands/archive-company-command";
import { createCompanyCommand } from "../services/commands/create-company-command";
import { restoreCompanyCommand } from "../services/commands/restore-company-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import {
  audits,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  forgetTraces,
  NOT_FOUND,
  NOW,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  signOut,
  storedCompany,
  storedNames,
  type World,
} from "./contacts-fixture";

let world: World;
let active: string;
let archived: string;
let foreign: string;
let foreignArchived: string;

const calls: [string, (confirmation?: unknown) => Promise<unknown>][] = [
  [
    "adding",
    (confirmation) => createCompanyCommand({ name: "New" }, confirmation),
  ],
  [
    "changing",
    (confirmation) =>
      updateCompanyCommand(
        { id: active, version: SAVED_VERSION, city: "Sopot" },
        confirmation,
      ),
  ],
  [
    "archiving",
    (confirmation) => archiveCompanyCommand({ recordId: active }, confirmation),
  ],
  [
    "restoring",
    (confirmation) =>
      restoreCompanyCommand({ recordId: archived }, confirmation),
  ],
];

async function expectNothingHappened(): Promise<void> {
  expect(await storedNames(world.orgA)).toEqual(["Active", "Old"]);
  expect(await storedNames(world.orgB)).toEqual(["Foreign", "Foreign old"]);
  for (const id of [active, foreign]) {
    expect(await storedCompany(id)).toMatchObject({
      city: "Gdynia",
      updatedAt: SAVED_AT,
      archivedAt: null,
    });
  }
  for (const id of [archived, foreignArchived]) {
    expect(await storedCompany(id)).toMatchObject({
      updatedAt: SAVED_AT,
      archivedAt: SAVED_AT,
    });
  }
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  const old = { archivedAt: SAVED_AT, city: "Gdynia" };
  active = await seedCompany(world.orgA, "Active", { city: "Gdynia" });
  archived = await seedCompany(world.orgA, "Old", old);
  foreign = await seedCompany(world.orgB, "Foreign", { city: "Gdynia" });
  foreignArchived = await seedCompany(world.orgB, "Foreign old", old);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a company of another organization", () => {
  it.each(["marek", "olga"] as const)(
    "is not found by a change of %s and stays as it was",
    async (name) => {
      await signInAs(world[name], world.orgA);

      for (const id of [foreign, foreignArchived]) {
        expect(
          await updateCompanyCommand({
            id,
            version: SAVED_VERSION,
            city: "Sopot",
          }),
        ).toEqual(NOT_FOUND);
      }
      await expectNothingHappened();
    },
  );

  it("is not found by an owner who archives or restores it", async () => {
    await signInAs(world.olga, world.orgA);

    for (const recordId of [foreign, foreignArchived]) {
      expect(await archiveCompanyCommand({ recordId })).toEqual(NOT_FOUND);
      expect(await restoreCompanyCommand({ recordId })).toEqual(NOT_FOUND);
    }
    await expectNothingHappened();
  });
});

describe("a member", () => {
  it("cannot archive or restore a company", async () => {
    for (const recordId of [active, archived, foreign]) {
      expect(await archiveCompanyCommand({ recordId })).toEqual(DENIED);
      expect(await restoreCompanyCommand({ recordId })).toEqual(DENIED);
    }
    await expectNothingHappened();
  });
});

describe.each(calls)("%s a company", (_name, call) => {
  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    expect(await call()).toEqual(CONFIRMATION_REQUIRED);
    expect(
      await call({ serviceModeConfirmed: true, organizationId: world.orgB }),
    ).toEqual(CONFIRMATION_REQUIRED);
    await expectNothingHappened();
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(
      await call({ serviceModeConfirmed: true, organizationId: world.orgA }),
    ).toMatchObject({ success: true });
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("without a session leads to the sign-in page", async () => {
    signOut();

    await expect(call()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expectNothingHappened();
  });
});
