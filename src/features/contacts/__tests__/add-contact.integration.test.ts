import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import type { CommandEmit } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { addCompany, addPerson } from "../api";
import {
  createWorld,
  SAVED_AT,
  seedCompany,
  signInAs,
  storedCompany,
  storedNames,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  storedLinks,
  storedPeople,
  storedPerson,
} from "./people-fixture";

type Transaction = Parameters<typeof addPerson>[0];
type Context = Parameters<typeof addPerson>[1];
type Emit = CommandEmit<
  | "contacts.company-created"
  | "contacts.person-created"
  | "contacts.person-linked"
>;

let world: World;
let announced: [string, unknown][];
let transactions: unknown[];

const emit = (async (name: string, payload: unknown, options: unknown) => {
  announced.push([name, payload]);
  transactions.push((options as { tx?: unknown } | undefined)?.tx);
}) as unknown as Emit;

async function inTransaction<T>(
  run: (tx: Transaction, context: Context) => Promise<T>,
): Promise<T> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => run(tx, context)),
  );
}

beforeEach(async () => {
  world = await createWorld();
  announced = [];
  transactions = [];
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a company and a person added by another module", () => {
  it("are saved with the organization, the link and the events of contacts", async () => {
    const ids = await inTransaction(async (tx, context) => {
      const company = await addCompany(tx, context, emit, {
        name: "Northwind",
        ownerId: world.marek.id,
      });
      const person = await addPerson(tx, context, emit, {
        ...ANNA,
        company: { id: company.id, jobTitle: "Accountant" },
      });
      expect(transactions).toEqual([tx, tx, tx]);
      return { company, person };
    });

    const companyId = ids.company.id;
    const personId = ids.person.id;
    expect(ids).toStrictEqual({
      company: { id: companyId },
      person: { id: personId },
    });
    expect(await storedCompany(companyId)).toMatchObject({
      organizationId: world.orgA,
      name: "Northwind",
      ownerId: world.marek.id,
    });
    expect(await storedPerson(personId)).toMatchObject({
      ...ANNA,
      organizationId: world.orgA,
    });
    expect(await storedLinks({ personId })).toEqual([
      { companyId, personId, jobTitle: "Accountant" },
    ]);
    expect(announced).toEqual([
      ["contacts.company-created", { companyId }],
      ["contacts.person-created", { personId }],
      ["contacts.person-linked", { companyId, personId }],
    ]);
  });

  it("are not there when the other module takes its work back", async () => {
    await expect(
      inTransaction(async (tx, context) => {
        const { id } = await addCompany(tx, context, emit, {
          name: "Northwind",
        });
        await addPerson(tx, context, emit, {
          ...ANNA,
          company: { id, jobTitle: null },
        });
        throw new Error("the inquiry was not saved");
      }),
    ).rejects.toThrow("the inquiry was not saved");

    expect(await storedNames(world.orgA)).toEqual([]);
    expect(await storedPeople(world.orgA)).toBe(0);
  });
});

describe("a person added by another module", () => {
  it("needs a company that is there", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    for (const id of [foreign, archived, UNKNOWN_ID]) {
      await expect(
        inTransaction((tx, context) =>
          addPerson(tx, context, emit, {
            ...ANNA,
            company: { id, jobTitle: null },
          }),
        ),
      ).rejects.toMatchObject({
        name: "DomainError",
        code: "contacts.company-not-found",
      });
    }
    expect(await storedPeople(world.orgA)).toBe(0);
  });
});

describe("a company added by another module", () => {
  it("cannot belong to somebody from outside", async () => {
    await expect(
      inTransaction((tx, context) =>
        addCompany(tx, context, emit, {
          name: "Northwind",
          ownerId: world.celina.id,
        }),
      ),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "contacts.owner-not-member",
    });
    expect(await storedNames(world.orgA)).toEqual([]);
    expect(announced).toEqual([]);
  });
});
