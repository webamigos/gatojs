import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: {
        permissions: {
          "contacts.view": ["owner", "admin"],
          "contacts.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
      seller: {
        base: "member",
        label: { en: "Seller", pl: "Handlowiec" },
        permissions: ["contacts.edit", "contacts.archive"],
      },
    },
  },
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
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requireCompany } from "../api";
import { archiveCompanyCommand } from "../services/commands/archive-company-command";
import { createCompanyCommand } from "../services/commands/create-company-command";
import { restoreCompanyCommand } from "../services/commands/restore-company-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import { getCompanyQuery } from "../services/queries/get-company-query";
import { listCompaniesQuery } from "../services/queries/list-companies-query";
import { listOwnersQuery } from "../services/queries/list-owners-query";
import { searchCompaniesQuery } from "../services/queries/search-companies-query";
import {
  createWorld,
  DENIED,
  giveRole,
  INVALID_INPUT,
  NOT_FOUND,
  PAGE_NOT_FOUND,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  storedNames,
  type World,
} from "./contacts-fixture";

let world: World;
let own: string;
let ofOlga: string;

function change(id: string) {
  return updateCompanyCommand({ id, version: SAVED_VERSION, city: "Sopot" });
}

async function required(id: string) {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => requireCompany(tx, context, id)),
  );
}

beforeEach(async () => {
  world = await createWorld();
  own = await seedCompany(world.orgA, "Own", { ownerId: world.marek.id });
  ofOlga = await seedCompany(world.orgA, "Of Olga", {
    ownerId: world.olga.id,
  });
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without the right to see companies", () => {
  it("gets no answer from any query, also about an own company", async () => {
    await expect(listCompaniesQuery({})).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(getCompanyQuery(own)).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(searchCompaniesQuery("Own")).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
    await expect(listOwnersQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("cannot add or change a company", async () => {
    expect(await createCompanyCommand({ name: "New" })).toEqual(DENIED);
    expect(await change(own)).toEqual(DENIED);

    expect(await storedNames(world.orgA)).toEqual(["Of Olga", "Own"]);
    expect(await storedCompany(own)).toMatchObject({ city: null });
  });
});

describe("a role that may only see companies", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "reader"));

  it("sees them and the people", async () => {
    expect(await listCompaniesQuery({})).toMatchObject({ totalItems: 2 });
    expect(await getCompanyQuery(ofOlga)).toMatchObject({ name: "Of Olga" });
    expect(await searchCompaniesQuery("Own")).toMatchObject({
      options: [{ value: own }],
    });
    expect(await listOwnersQuery()).toHaveLength(2);
    expect(await required(ofOlga)).toMatchObject({ name: "Of Olga" });
  });

  it("cannot add, change or archive one", async () => {
    expect(await createCompanyCommand({ name: "New" })).toEqual(DENIED);
    expect(await change(own)).toEqual(DENIED);
    expect(await archiveCompanyCommand({ recordId: own })).toEqual(DENIED);

    expect(await storedNames(world.orgA)).toEqual(["Of Olga", "Own"]);
    expect(await storedCompany(own)).toMatchObject({
      city: null,
      archivedAt: null,
    });
  });
});

describe("a role that may change companies and not see all of them", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "seller"));

  it("changes only an own company", async () => {
    expect(await change(ofOlga)).toEqual(NOT_FOUND);
    expect(await change(own)).toEqual({ success: true });

    expect(await storedCompany(ofOlga)).toMatchObject({
      city: null,
      updatedAt: SAVED_AT,
    });
  });

  it("archives and restores only an own company", async () => {
    const archivedOfOlga = await seedCompany(world.orgA, "Old", {
      ownerId: world.olga.id,
      archivedAt: SAVED_AT,
    });

    expect(await archiveCompanyCommand({ recordId: ofOlga })).toEqual(
      NOT_FOUND,
    );
    expect(await restoreCompanyCommand({ recordId: archivedOfOlga })).toEqual(
      NOT_FOUND,
    );
    expect(await storedCompany(ofOlga)).toMatchObject({ archivedAt: null });
    expect(await storedCompany(archivedOfOlga)).toMatchObject({
      archivedAt: SAVED_AT,
    });

    expect(await archiveCompanyCommand({ recordId: own })).toMatchObject({
      success: true,
    });
    expect(await restoreCompanyCommand({ recordId: own })).toMatchObject({
      success: true,
    });
  });

  it("cannot name a company of somebody else as the better one", async () => {
    expect(
      await archiveCompanyCommand({ recordId: own, duplicateOfId: ofOlga }),
    ).toEqual(INVALID_INPUT);
    expect(await storedCompany(own)).toMatchObject({
      archivedAt: null,
      duplicateOfId: null,
    });
  });

  it("points another record only at an own company", async () => {
    await expect(required(ofOlga)).rejects.toMatchObject({
      code: "contacts.company-not-found",
    });
    expect(await required(own)).toMatchObject({ name: "Own" });
  });
});
