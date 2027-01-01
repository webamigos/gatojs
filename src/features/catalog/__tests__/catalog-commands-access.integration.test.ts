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
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { createProductCommand } from "../services/commands/create-product-command";
import { updateProductCommand } from "../services/commands/update-product-command";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { restoreProductCommand } from "../services/commands/restore-product-command";
import { archiveVariantCommand } from "../services/commands/archive-variant-command";
import { restoreVariantCommand } from "../services/commands/restore-variant-command";
import {
  allowWrites,
  audits,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  forgetTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  signInAs,
  signOut,
  storedCatalog,
  TAX_RATE_NOT_FOUND,
  UNIT_NOT_FOUND,
  type Dictionaries,
  type World,
} from "./catalog-fixture";

let world: World;
let own: Records;
let foreign: Records;

interface Records {
  unit: string;
  taxRate: string;
  product: string;
  variant: string;
  lastVariant: string;
  archivedProduct: string;
  archivedVariant: string;
}

async function seedRecords(
  organizationId: string,
  dictionaries: Dictionaries,
): Promise<Records> {
  const cable = await seedProduct(organizationId, dictionaries, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    { code: "A3", name: "30 m" },
  ]);
  const old = await seedProduct(
    organizationId,
    dictionaries,
    "Old",
    [{ code: "O1" }],
    { archivedAt: SAVED_AT },
  );
  await seedSettings(organizationId);
  const [variant = "", archivedVariant = "", lastVariant = ""] =
    cable.variantIds;
  return {
    unit: dictionaries.hour,
    taxRate: dictionaries.reduced,
    product: cable.id,
    variant,
    lastVariant,
    archivedProduct: old.id,
    archivedVariant,
  };
}

const productValues = () => ({
  name: "New",
  description: "",
  unitId: world.inA.pcs,
  taxRateId: world.inA.standard,
});

type Command = (input: unknown, confirmation?: unknown) => Promise<unknown>;

const commands: [string, Command, () => object][] = [
  ["saveUnit", saveUnitCommand, () => ({ name: "box", quantityDigits: 0 })],
  ["deleteUnit", deleteUnitCommand, () => ({ id: own.unit })],
  ["saveTaxRate", saveTaxRateCommand, () => ({ name: "Zero", percent: "0" })],
  ["archiveTaxRate", archiveTaxRateCommand, () => ({ recordId: own.taxRate })],
  [
    "updateSettings",
    updateSettingsCommand,
    () => ({
      version: SAVED_VERSION,
      currency: "EUR",
      defaultTaxRateId: null,
      defaultUnitId: null,
    }),
  ],
  [
    "createProduct",
    createProductCommand,
    () => ({ ...productValues(), variants: [{ code: "N1", name: "" }] }),
  ],
  [
    "updateProduct",
    updateProductCommand,
    () => ({
      ...productValues(),
      id: own.product,
      version: SAVED_VERSION,
      variants: [
        { id: own.variant, code: "A1", name: "10 m" },
        { id: own.lastVariant, code: "A3", name: "30 m" },
      ],
    }),
  ],
  ["archiveProduct", archiveProductCommand, () => ({ recordId: own.product })],
  [
    "restoreProduct",
    restoreProductCommand,
    () => ({ recordId: own.archivedProduct }),
  ],
  ["archiveVariant", archiveVariantCommand, () => ({ recordId: own.variant })],
  [
    "restoreVariant",
    restoreVariantCommand,
    () => ({ recordId: own.archivedVariant }),
  ],
];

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

describe.each(commands)("%s", (_name, command, input) => {
  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(CONFIRMATION_REQUIRED);
      expect(
        await command(input(), {
          serviceModeConfirmed: true,
          organizationId: world.orgB,
        }),
      ).toEqual(CONFIRMATION_REQUIRED);
    });
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(
      await command(input(), {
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
      expect(await command(input())).toEqual(DENIED);
      signOut();
      await expect(command(input())).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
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
        expect(await command(input())).toEqual(SAVE_FAILED);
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
          ...productValues(),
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
  ])("is not found by %s", async (_name, attempt, refusal) => {
    await expectNothingHappens(async () => {
      expect(await attempt()).toEqual(refusal);
    });
  });
});
