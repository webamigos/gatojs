import { afterAll, beforeEach, expect, it, vi } from "vitest";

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
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { listGroupOptionsQuery } from "../services/queries/list-group-options-query";
import { listGroupsQuery } from "../services/queries/list-groups-query";
import { searchCompaniesQuery } from "../services/queries/search-companies-query";
import { listGroups } from "../services/references";
import {
  createWorld,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedGroup } from "./people-fixture";

const FIRST = "0190a000-0000-7000-8000-000000000a01";
const SECOND = "0190a000-0000-7000-8000-000000000a02";
const THIRD = "0190a000-0000-7000-8000-000000000a03";
const FOURTH = "0190a000-0000-7000-8000-000000000a04";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("groups are in the order of their names, and the size of letters does not count", async () => {
  for (const name of ["Zeta", "beta", "Contoso", "alpine"]) {
    await seedGroup(world.orgA, name);
  }
  const context = await getOrgContext();

  const options = await listGroupOptionsQuery();
  const rows = await listGroupsQuery();
  const forOthers = await runInRequestOrganization(context, () =>
    listGroups(prisma, context),
  );

  expect(options.map(({ label }) => label)).toEqual([
    "alpine",
    "beta",
    "Contoso",
    "Zeta",
  ]);
  expect(rows.map(({ name }) => name)).toEqual([
    "alpine",
    "beta",
    "Contoso",
    "Zeta",
  ]);
  expect(forOthers.map(({ name }) => name)).toEqual([
    "alpine",
    "beta",
    "Contoso",
    "Zeta",
  ]);
});

it.each([undefined, "north"])(
  "companies with one name are in the order of their ids, with the text %j",
  async (search) => {
    await seedCompany(world.orgA, "Northwind", { id: THIRD });
    await seedCompany(world.orgA, "Northwind", { id: FIRST });
    await seedCompany(world.orgA, "Northwind", { id: FOURTH });
    await seedCompany(world.orgA, "Northwind", { id: SECOND });
    await seedCompany(world.orgA, "Alpine North", {
      id: "0190a000-0000-7000-8000-000000000a09",
    });

    expect((await searchCompaniesQuery(search)).options).toEqual([
      { value: "0190a000-0000-7000-8000-000000000a09", label: "Alpine North" },
      { value: FIRST, label: "Northwind" },
      { value: SECOND, label: "Northwind" },
      { value: THIRD, label: "Northwind" },
      { value: FOURTH, label: "Northwind" },
    ]);
  },
);
