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
import { saveUnitCommand } from "../services/commands/save-unit-command";
import { deleteUnitCommand } from "../services/commands/delete-unit-command";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { archiveTaxRateCommand } from "../services/commands/archive-tax-rate-command";
import { updateProductCommand } from "../services/commands/update-product-command";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { restoreProductCommand } from "../services/commands/restore-product-command";
import { archiveVariantCommand } from "../services/commands/archive-variant-command";
import { restoreVariantCommand } from "../services/commands/restore-variant-command";
import { archivePriceListCommand } from "../services/commands/archive-price-list-command";
import { restorePriceListCommand } from "../services/commands/restore-price-list-command";
import { savePriceListCommand } from "../services/commands/save-price-list-command";
import { setPricesCommand } from "../services/commands/set-prices-command";
import { setCostsCommand } from "../services/commands/set-costs-command";
import {
  allowWrites,
  audits,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  forgetTraces,
  GROUP_NOT_FOUND,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  SAVED_VERSION,
  signInAs,
  signOut,
  storedCatalog,
  TAX_RATE_NOT_FOUND,
  UNIT_NOT_FOUND,
  VARIANT_NOT_FOUND,
  type World,
} from "./catalog-fixture";
import {
  COMMANDS,
  costsOf,
  priceListValues,
  pricesOf,
  productValues,
  seedRecords,
  type Records,
} from "./catalog-commands-fixture";

let world: World;
let own: Records;
let foreign: Records;

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  own = await seedRecords(world.orgA, world.inA);
  foreign = await seedRecords(world.orgB, world.inB);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingHappens(
  attempt: () => Promise<void>,
): Promise<void> {
  const before = await storedCatalog();
  await attempt();
  expect(await storedCatalog()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

describe.each(COMMANDS)("%s", (_name, command, input) => {
  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    await expectNothingHappens(async () => {
      expect(await command(input(world, own))).toEqual(CONFIRMATION_REQUIRED);
      expect(
        await command(input(world, own), {
          serviceModeConfirmed: true,
          organizationId: world.orgB,
        }),
      ).toEqual(CONFIRMATION_REQUIRED);
    });
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(
      await command(input(world, own), {
        serviceModeConfirmed: true,
        organizationId: world.orgA,
      }),
    ).toMatchObject({ success: true });
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("is not for a member or a visitor without a session", async () => {
    await expectNothingHappens(async () => {
      await signInAs(world.marek, world.orgA);
      expect(await command(input(world, own))).toEqual(DENIED);
      signOut();
      await expect(command(input(world, own))).rejects.toMatchObject(
        REDIRECT_TO_SIGN_IN,
      );
    });
  });

  it("refuses an input that is not one", async () => {
    await expectNothingHappens(async () => {
      for (const wrong of [undefined, null, {}, { recordId: "A1", id: "A1" }]) {
        expect(await command(wrong)).toEqual(INVALID_INPUT);
      }
    });
  });

  it("says that it failed when the database refuses the write", async () => {
    await refuseWrites();
    try {
      await expectNothingHappens(async () => {
        expect(await command(input(world, own))).toEqual(SAVE_FAILED);
      });
    } finally {
      await allowWrites();
    }
  });
});

describe("a record of another organization", () => {
  it.each<[string, () => Promise<unknown>, object]>([
    [
      "saveUnit",
      () =>
        saveUnitCommand({ id: foreign.unit, name: "box", quantityDigits: 3 }),
      UNIT_NOT_FOUND,
    ],
    [
      "deleteUnit",
      () => deleteUnitCommand({ id: foreign.unit }),
      UNIT_NOT_FOUND,
    ],
    [
      "saveTaxRate",
      () => saveTaxRateCommand({ id: foreign.taxRate, name: "Mine" }),
      TAX_RATE_NOT_FOUND,
    ],
    [
      "archiveTaxRate",
      () => archiveTaxRateCommand({ recordId: foreign.taxRate }),
      NOT_FOUND,
    ],
    [
      "updateProduct",
      () =>
        updateProductCommand({
          ...productValues(world),
          id: foreign.product,
          version: SAVED_VERSION,
          variants: [
            { id: foreign.variant, code: "A1", name: "10 m" },
            { id: foreign.lastVariant, code: "A3", name: "30 m" },
          ],
        }),
      NOT_FOUND,
    ],
    [
      "archiveProduct",
      () => archiveProductCommand({ recordId: foreign.product }),
      NOT_FOUND,
    ],
    [
      "restoreProduct",
      () => restoreProductCommand({ recordId: foreign.archivedProduct }),
      NOT_FOUND,
    ],
    [
      "archiveVariant",
      () => archiveVariantCommand({ recordId: foreign.variant }),
      NOT_FOUND,
    ],
    [
      "restoreVariant",
      () => restoreVariantCommand({ recordId: foreign.archivedVariant }),
      NOT_FOUND,
    ],
    [
      "savePriceList",
      () =>
        savePriceListCommand({
          ...priceListValues(own),
          id: foreign.priceList,
          version: SAVED_VERSION,
        }),
      NOT_FOUND,
    ],
    [
      "savePriceList with its group",
      () =>
        savePriceListCommand({
          ...priceListValues(own),
          groupIds: [own.group, foreign.group],
        }),
      GROUP_NOT_FOUND,
    ],
    [
      "setPrices",
      () => setPricesCommand(pricesOf(foreign.priceList, own.variant)),
      NOT_FOUND,
    ],
    [
      "setPrices with its variant",
      () => setPricesCommand(pricesOf(own.priceList, foreign.variant)),
      VARIANT_NOT_FOUND,
    ],
    [
      "setCosts",
      () => setCostsCommand(costsOf(foreign.product, foreign.variant)),
      NOT_FOUND,
    ],
    [
      "setCosts with its variant",
      () => setCostsCommand(costsOf(own.product, foreign.variant)),
      VARIANT_NOT_FOUND,
    ],
    [
      "archivePriceList",
      () => archivePriceListCommand({ recordId: foreign.priceList }),
      NOT_FOUND,
    ],
    [
      "restorePriceList",
      () => restorePriceListCommand({ recordId: foreign.archivedPriceList }),
      NOT_FOUND,
    ],
  ])("is not found by %s", async (_name, attempt, refusal) => {
    await expectNothingHappens(async () => {
      expect(await attempt()).toEqual(refusal);
    });
  });
});
