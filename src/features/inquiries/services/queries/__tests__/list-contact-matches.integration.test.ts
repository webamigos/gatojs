import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { createPersonCommand } from "@/features/contacts/services/commands/create-person-command";
import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  SAVED_AT,
  signInAs,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  linkPerson,
  seedCompany,
  seedPerson,
} from "../../../__tests__/inquiry-contact-fixture";
import { listContactMatchesQuery } from "../list-contact-matches-query";

const EMAIL = "anna@example.com";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the contacts offered for an inquiry", () => {
  it("have the same email, however it was typed in contacts", async () => {
    const result = await createPersonCommand({
      firstName: "Anna",
      lastName: "Nowak",
      email: "Anna@Example.com",
      phone: null,
    });

    expect(await listContactMatchesQuery(EMAIL)).toStrictEqual([
      { personId: result.data?.id, personName: "Anna Nowak", company: null },
    ]);
  });

  it("are none for another email, also one that is only similar", async () => {
    await seedPerson(ORG_A, { lastName: "Nowak", email: EMAIL });
    await seedPerson(ORG_A, { lastName: "Without an email" });

    for (const email of [
      "ewa@example.com",
      "nna@example.com",
      "anna@example.co",
      "ann_@example.com",
      "%",
      "",
    ]) {
      expect(await listContactMatchesQuery(email)).toEqual([]);
    }
  });

  it("have a row for each company that is not archived, by its name", async () => {
    const anna = await seedPerson(ORG_A, {
      firstName: "Anna",
      lastName: "Nowak",
      email: EMAIL,
    });
    const northwind = await seedCompany(ORG_A, "Northwind");
    const contoso = await seedCompany(ORG_A, "Contoso");
    const old = await seedCompany(ORG_A, "Old", { archivedAt: SAVED_AT });
    for (const companyId of [northwind, old, contoso]) {
      await linkPerson(ORG_A, companyId, anna);
    }

    expect(await listContactMatchesQuery(EMAIL)).toStrictEqual([
      {
        personId: anna,
        personName: "Anna Nowak",
        company: { id: contoso, name: "Contoso" },
      },
      {
        personId: anna,
        personName: "Anna Nowak",
        company: { id: northwind, name: "Northwind" },
      },
    ]);
  });

  it("have no company when the only one is archived", async () => {
    const anna = await seedPerson(ORG_A, { lastName: "Nowak", email: EMAIL });
    const old = await seedCompany(ORG_A, "Old", { archivedAt: SAVED_AT });
    await linkPerson(ORG_A, old, anna);

    expect(await listContactMatchesQuery(EMAIL)).toStrictEqual([
      { personId: anna, personName: "Nowak", company: null },
    ]);
  });

  it("are not archived and not from another organization", async () => {
    await seedPerson(ORG_A, {
      lastName: "Old",
      email: EMAIL,
      archivedAt: SAVED_AT,
    });
    const foreign = await seedPerson(ORG_B, {
      lastName: "Foreign",
      email: EMAIL,
    });
    await linkPerson(ORG_B, await seedCompany(ORG_B, "Foreign"), foreign);

    expect(await listContactMatchesQuery(EMAIL)).toEqual([]);

    await signInAs(world.celina, ORG_B);
    expect(await listContactMatchesQuery(EMAIL)).toMatchObject([
      { personId: foreign, company: { name: "Foreign" } },
    ]);
  });

  it("are at most ten, by the last name", async () => {
    const names = ["L", "B", "K", "A", "J", "C", "I", "D", "H", "E", "G", "F"];
    for (const lastName of names) {
      await seedPerson(ORG_A, { lastName, email: EMAIL });
    }

    expect(
      (await listContactMatchesQuery(EMAIL)).map(
        ({ personName }) => personName,
      ),
    ).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]);
  });
});
