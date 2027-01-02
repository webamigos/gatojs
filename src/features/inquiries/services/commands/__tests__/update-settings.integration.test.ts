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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { ORG_A, ORG_B } from "../../../__tests__/inquiries-data";
import {
  allowWrites,
  confirmationOf,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  INVALID_INPUT,
  NOW,
  OLD_VERSION,
  PAGE_NOT_FOUND,
  received,
  RECORD_CHANGED,
  recordEvents,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  SAVED_VERSION,
  sentEvents,
  signInAs,
  signOut,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { SAVED } from "../../../__tests__/inquiry-contact-fixture";
import { keepFor } from "../../../__tests__/prune-fixture";
import { getSettingsQuery } from "../../queries/get-settings-query";
import { updateSettingsCommand } from "../update-settings-command";

const NEW_VERSION = "2027-03-01T10:00:00.000Z";

let world: World;

function save(
  keepMonths: unknown,
  version: unknown = null,
  confirmation?: unknown,
) {
  return updateSettingsCommand({ version, keepMonths }, confirmation);
}

function storedSettings() {
  return withoutTenantScope("test assertion", () =>
    prisma.inquirySettings.findMany({ orderBy: { organizationId: "asc" } }),
  );
}

async function expectNothingSaved(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedSettings();
  expect(await attempt()).toEqual(refusal);
  expect(await storedSettings()).toEqual(before);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the settings before the first save", () => {
  it("keep inquiries for 12 months", async () => {
    await keepFor(ORG_B, 3);

    expect(await getSettingsQuery()).toStrictEqual({
      version: null,
      keepMonths: 12,
    });
  });

  it("are saved without a version", async () => {
    expect(await save(24)).toEqual(SAVED);

    expect(await getSettingsQuery()).toStrictEqual({
      version: NEW_VERSION,
      keepMonths: 24,
    });
    expect(sentEvents()).toEqual([
      { name: "inquiries.settings-changed", payload: { keepMonths: 24 } },
    ]);
    expect(await storedSettings()).toMatchObject([
      { organizationId: ORG_A, keepMonths: 24 },
    ]);
  });

  it("refuse a version", async () => {
    await expectNothingSaved(() => save(24, SAVED_VERSION), RECORD_CHANGED);
  });

  it("saved with the same 12 months send no event", async () => {
    expect(await save(12)).toEqual(SAVED);

    expect(received).toEqual([]);
    expect(await getSettingsQuery()).toMatchObject({ keepMonths: 12 });
  });

  it("are saved once by two people at the same moment", async () => {
    const results = await Promise.all([save(7), save(14)]);

    expect(results).toContainEqual(SAVED);
    expect(results).toContainEqual(RECORD_CHANGED);
    expect(await storedSettings()).toHaveLength(1);
    expect(received).toHaveLength(1);
  });
});

describe("saved settings", () => {
  beforeEach(async () => {
    await keepFor(ORG_A, 6);
    await keepFor(ORG_B, 3);
  });

  it("are changed with the version that was read, only in this organization", async () => {
    expect(await save(120, SAVED_VERSION)).toEqual(SAVED);

    expect(await getSettingsQuery()).toStrictEqual({
      version: NEW_VERSION,
      keepMonths: 120,
    });
    expect(await storedSettings()).toMatchObject([
      { organizationId: ORG_A, keepMonths: 120 },
      { organizationId: ORG_B, keepMonths: 3 },
    ]);

    await signInAs(world.celina, ORG_B);
    expect(await getSettingsQuery()).toStrictEqual({
      version: SAVED_VERSION,
      keepMonths: 3,
    });
  });

  it.each([null, OLD_VERSION, NEW_VERSION])(
    "refuse another version: %j, also with the same months",
    async (version) => {
      await expectNothingSaved(() => save(24, version), RECORD_CHANGED);
      await expectNothingSaved(() => save(6, version), RECORD_CHANGED);
    },
  );

  it("with the same months write nothing and succeed", async () => {
    await expectNothingSaved(() => save(6, SAVED_VERSION), SAVED);
  });

  it("are saved once by two people at the same moment", async () => {
    const results = await Promise.all([
      save(7, SAVED_VERSION),
      save(14, SAVED_VERSION),
    ]);

    expect(results).toContainEqual(SAVED);
    expect(results).toContainEqual(RECORD_CHANGED);
    expect(received).toHaveLength(1);
  });

  it.each([0, 121, 1.5, "24", null, undefined])(
    "refuse %j months",
    async (keepMonths) => {
      await expectNothingSaved(
        () => save(keepMonths, SAVED_VERSION),
        INVALID_INPUT,
      );
    },
  );

  it("take 1 month", async () => {
    expect(await save(1, SAVED_VERSION)).toEqual(SAVED);
    expect(await getSettingsQuery()).toMatchObject({ keepMonths: 1 });
  });
});

describe("the right to change the settings", () => {
  it("belongs to an owner and an admin", async () => {
    await signInAs(world.paula, ORG_A);

    expect(await save(24)).toEqual(SAVED);
    expect(await getSettingsQuery()).toMatchObject({ keepMonths: 24 });
  });

  it("does not belong to a member", async () => {
    await signInAs(world.marek, ORG_A);

    await expectNothingSaved(() => save(24), DENIED);
    await expect(getSettingsQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("needs a session", async () => {
    signOut();

    await expect(save(24)).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expect(getSettingsQuery()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    expect(await storedSettings()).toEqual([]);
  });

  it("in service mode needs the confirmation of this organization", async () => {
    await signInAs(world.support, ORG_A);

    await expectNothingSaved(() => save(24), CONFIRMATION_REQUIRED);
    await expectNothingSaved(
      () => save(24, null, confirmationOf(ORG_B)),
      CONFIRMATION_REQUIRED,
    );

    expect(await save(24, null, confirmationOf(ORG_A))).toEqual(SAVED);
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: ORG_A,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("does not help when the database refuses the write", async () => {
    await refuseWrites();

    await expectNothingSaved(() => save(24), SAVE_FAILED);
  });
});
