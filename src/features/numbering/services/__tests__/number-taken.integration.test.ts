import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import {
  createWorld,
  requests,
  type World,
} from "../../__tests__/numbering-database-fixture";
import { withUniqueNumber } from "../../api";

let world: World;
let record: Prisma.OrganizationModuleSetupUncheckedCreateInput;

beforeEach(async () => {
  world = await createWorld();
  record = await prisma.organizationModuleSetup.create({
    data: {
      organizationId: world.orgA,
      moduleKey: "REQ/1/01/2027",
      moduleVersion: "1.0.0",
      finishedAt: new Date("2027-01-05T10:00:00.000Z"),
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function failureOf(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("the write did not fail");
}

function uniqueViolation(
  modelName: string,
  table: string,
  index: string,
  code = "P2002",
) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code,
    clientVersion: "7.10.1",
    meta: {
      modelName,
      driverAdapterError: {
        name: "DriverAdapterError",
        cause: {
          originalCode: "23505",
          originalMessage: `duplicate key value violates unique constraint "${index}"`,
          kind: "UniqueConstraintViolation",
          constraint: { index },
          table,
        },
      },
    },
  });
}

const NUMBER_TAKEN = {
  name: "DomainError",
  code: "numbering.number-taken",
};

const duplicateNumber = () =>
  prisma.organizationModuleSetup.create({ data: { ...record, id: undefined } });

const duplicateId = () =>
  prisma.organizationModuleSetup.create({
    data: { ...record, moduleKey: "REQ/2/01/2027" },
  });

const duplicateMember = () =>
  prisma.member.create({
    data: { organizationId: world.orgA, userId: world.userId },
  });

describe("withUniqueNumber", () => {
  it("returns what the work returns", async () => {
    expect(await withUniqueNumber(requests, async () => "saved")).toBe("saved");
  });

  it("knows a violation from the index name the driver reports", async () => {
    expect(await failureOf(duplicateNumber)).toMatchObject({
      code: "P2002",
      meta: {
        modelName: "OrganizationModuleSetup",
        driverAdapterError: {
          cause: {
            kind: "UniqueConstraintViolation",
            table: "organization_module_setups",
            constraint: {
              index:
                "organization_module_setups_organization_id_module_key_key",
            },
          },
        },
      },
    });
  });

  it("reports a used number after a create, a createMany, an update and a transaction", async () => {
    await expect(
      withUniqueNumber(requests, duplicateNumber),
    ).rejects.toMatchObject(NUMBER_TAKEN);
    await expect(
      withUniqueNumber(requests, () =>
        prisma.organizationModuleSetup.createMany({
          data: [{ ...record, id: undefined }],
        }),
      ),
    ).rejects.toMatchObject(NUMBER_TAKEN);
    await prisma.organizationModuleSetup.create({
      data: { ...record, id: undefined, moduleKey: "REQ/2/01/2027" },
    });
    await expect(
      withUniqueNumber(requests, () =>
        prisma.organizationModuleSetup.updateMany({
          where: { organizationId: world.orgA, moduleKey: "REQ/2/01/2027" },
          data: { moduleKey: "REQ/1/01/2027" },
        }),
      ),
    ).rejects.toMatchObject(NUMBER_TAKEN);
    await expect(
      withUniqueNumber(requests, () =>
        prisma.$transaction(async (tx) => {
          await tx.organizationModuleSetup.create({
            data: { ...record, id: undefined },
          });
        }),
      ),
    ).rejects.toMatchObject(NUMBER_TAKEN);
  });

  it("recognises an index name that Prisma cut to 63 characters", async () => {
    const longField = { ...requests, field: "externalDocumentReference" };

    await expect(
      withUniqueNumber(longField, async () => {
        throw uniqueViolation(
          "OrganizationModuleSetup",
          "organization_module_setups",
          "organization_module_setups_organization_id_externalDocument_key",
        );
      }),
    ).rejects.toMatchObject(NUMBER_TAKEN);
  });

  it("passes on a thrown null", async () => {
    await expect(
      withUniqueNumber(requests, () => Promise.reject(null)),
    ).rejects.toBeNull();
  });

  it.each([
    ["another unique field of the same model", duplicateId],
    ["a unique field of another model", duplicateMember],
    [
      "the same field of another model",
      async () => {
        throw uniqueViolation(
          "Invoice",
          "invoices",
          "invoices_organization_id_module_key_key",
        );
      },
    ],
    [
      "a field of the same model with a longer name",
      async () => {
        throw uniqueViolation(
          "OrganizationModuleSetup",
          "organization_module_setups",
          "organization_module_setups_organization_id_parent_module_key_key",
        );
      },
    ],
    [
      "another error code with the index of the number",
      async () => {
        throw uniqueViolation(
          "OrganizationModuleSetup",
          "organization_module_setups",
          "organization_module_setups_organization_id_module_key_key",
          "P2010",
        );
      },
    ],
    [
      "a foreign key",
      () =>
        prisma.organizationModuleSetup.create({
          data: {
            ...record,
            id: undefined,
            organizationId: "0190a000-0000-7000-8000-00000000dead",
          },
        }),
    ],
    [
      "anything else",
      async () => {
        throw new Error("mail server is down");
      },
    ],
  ] as [string, () => Promise<unknown>][])(
    "passes on the original error of %s",
    async (_violation, work) => {
      let original: unknown;

      const received = await failureOf(() =>
        withUniqueNumber(requests, async () => {
          try {
            return await work();
          } catch (error) {
            original = error;
            throw error;
          }
        }),
      );

      expect(original).toBeInstanceOf(Error);
      expect(received).toBe(original);
    },
  );
});
