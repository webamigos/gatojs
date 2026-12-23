// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { runInOrganizationScope } from "../organization-scope";
import { runInRequestOrganization } from "../request-organization";
import { tenantScopeExtension } from "../tenant-scope-extension";
import { hooksOf } from "./extension-hooks.fixture";
import {
  KEYS_DATA_MODEL,
  KEYS_SCHEMA_TEXT,
  keysSchemaTextWithout,
} from "./organization-key-data-model.fixture";

type Scope = "request" | "job";

const REFUSAL_TEXT = {
  request: " is outside the organization of this request.",
  job: " outside job organization",
};

const own = { organizationId: "org-a" };
const ownRow = { id: "x-1", organizationId: "org-a" };
const ownOrganization = { id: "org-a" };

async function ask(
  scope: Scope,
  model: string,
  operation: string,
  args: unknown,
  schemaText: string = KEYS_SCHEMA_TEXT,
) {
  const query = vi.fn<(args: unknown) => Promise<unknown>>(async () => "rows");
  const run = () =>
    hooksOf(
      tenantScopeExtension,
      schemaText,
      KEYS_DATA_MODEL,
    ).$allModels.$allOperations({ model, operation, args, query });
  const outcome = await (
    scope === "job"
      ? runInOrganizationScope("org-a", run)
      : runInRequestOrganization(own, run)
  ).catch((error: unknown) => error);
  return { outcome, query };
}

async function expectRuns(
  scope: Scope,
  model: string,
  operation: string,
  args: unknown,
) {
  const { outcome, query } = await ask(scope, model, operation, args);
  expect(outcome).toBe("rows");
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0]?.[0]).toBe(args);
}

async function expectRefused(
  scope: Scope,
  model: string,
  operation: string,
  args: unknown,
  schemaText?: string,
) {
  const { outcome, query } = await ask(
    scope,
    model,
    operation,
    args,
    schemaText,
  );
  expect(outcome).toMatchObject({
    name: "TenantScopeError",
    model,
    operation,
    message: expect.stringContaining(REFUSAL_TEXT[scope]),
  });
  expect(query).not.toHaveBeenCalled();
}

const scopes: [Scope][] = [["request"], ["job"]];

describe.each(scopes)(
  "the own organization's relations read in a %s",
  (scope) => {
    it.each([
      ["a list by partnerId", { include: { referrals: true } }],
      ["a selected list by partnerId", { select: { referrals: true } }],
      [
        "a count by partnerId",
        { select: { _count: { select: { referrals: true } } } },
      ],
      [
        "a list by partnerId filtered by that key",
        { include: { referrals: { where: { partnerId: "org-a" } } } },
      ],
      ["a second list by partnerId", { include: { partnerOf: true } }],
      ["a many-to-many list", { include: { labels: true } }],
      [
        "a key whose name ends like organizationId",
        { include: { loans: true } },
      ],
      ["a key of two fields", { include: { branches: true } }],
      ["a one-to-one relation by holderId", { include: { perk: true } }],
      ["a second one-to-one by holderId", { include: { heldSlot: true } }],
    ])("are refused without a filter: %s", async (_label, projection) => {
      await expectRefused(scope, "Organization", "findUnique", {
        where: ownOrganization,
        ...projection,
      });
    });

    it.each([
      ["a list", { include: { members: true, customers: true } }],
      ["a count", { select: { _count: { select: { members: true } } } }],
      ["a one-to-one relation", { include: { dataKey: true } }],
    ])(
      "run by organizationId without a filter: %s",
      async (_label, projection) => {
        await expectRuns(scope, "Organization", "findUnique", {
          where: ownOrganization,
          ...projection,
        });
      },
    );

    it.each([
      { include: { referrals: { where: own } } },
      { include: { partnerOf: { where: own }, links: { where: own } } },
      { include: { labels: { where: own } } },
      { include: { loans: { where: own }, branches: { where: own } } },
      { select: { _count: { select: { referrals: { where: own } } } } },
    ])("run by another key with a pinned filter: %j", async (projection) => {
      await expectRuns(scope, "Organization", "findUnique", {
        where: ownOrganization,
        ...projection,
      });
    });
  },
);

describe.each(scopes)("a write that detaches a row in a %s", (scope) => {
  const connect = { connect: ownRow };
  const create = { create: ownRow };
  const connectOrCreate = {
    connectOrCreate: { where: ownRow, create: ownRow },
  };

  it.each([
    ["partnerOf", { set: [] }],
    ["partnerOf", { set: [ownRow] }],
    ["referrals", { set: [] }],
    ["referrals", { set: [ownRow] }],
    ["labels", { set: [] }],
    ["loans", { set: [] }],
    ["branches", { set: [] }],
    ["heldSlot", connect],
    ["heldSlot", create],
    ["heldSlot", connectOrCreate],
    ["perk", connect],
    ["perk", create],
    ["perk", connectOrCreate],
  ])(
    "is refused by another key: organization.update with %s %j",
    async (relation, write) => {
      await expectRefused(scope, "Organization", "update", {
        where: ownOrganization,
        data: { [relation]: write },
      });
      await expectRefused(scope, "Organization", "upsert", {
        where: ownOrganization,
        create: { ...ownOrganization, name: "A" },
        update: { [relation]: write },
      });
    },
  );

  const holder = { connect: ownOrganization };

  it.each([
    ["Slot", "update", { where: ownRow, data: { holder } }],
    ["Perk", "update", { where: ownRow, data: { holder } }],
    ["Slot", "create", { data: { ...ownRow, holder } }],
    ["Slot", "upsert", { where: ownRow, create: ownRow, update: { holder } }],
    [
      "Organization",
      "update",
      {
        where: ownOrganization,
        data: { slots: { create: { ...ownRow, holder } } },
      },
    ],
    [
      "Organization",
      "update",
      {
        where: ownOrganization,
        data: { slots: { update: { where: ownRow, data: { holder } } } },
      },
    ],
  ])(
    "is refused from the row with the other key: %s.%s with %j",
    async (model, operation, args) => {
      await expectRefused(scope, model, operation, args);
    },
  );

  it.each([
    ["members", { set: [ownRow] }],
    ["members", { set: [] }],
    ["members", connect],
    ["members", create],
    ["dataKey", { connect: own }],
    ["dataKey", { create: { organizationId: "org-a", wrappedKey: "k" } }],
    [
      "dataKey",
      {
        connectOrCreate: {
          where: own,
          create: { organizationId: "org-a", wrappedKey: "k" },
        },
      },
    ],
  ])("runs by organizationId: %s %j", async (relation, write) => {
    await expectRuns(scope, "Organization", "update", {
      where: ownOrganization,
      data: { [relation]: write },
    });
  });

  it.each([
    ["DataKey", { where: own, data: { organization: holder } }],
    ["Slot", { where: ownRow, data: { organization: holder } }],
    ["Slot", { where: ownRow, data: { holderId: "org-a" } }],
    ["PartnerLink", { where: ownRow, data: { partner: holder } }],
    ["Referral", { where: ownRow, data: { partner: holder } }],
  ])(
    "runs when nothing is detached: %s.update with %j",
    async (model, args) => {
      await expectRuns(scope, model, "update", args);
    },
  );

  it.each([
    ["referrals", connect],
    ["referrals", create],
    ["partnerOf", connect],
    ["labels", connect],
    ["referrals", { disconnect: ownRow }],
  ])(
    "runs for own rows of a list by another key: %s %j",
    async (relation, write) => {
      await expectRuns(scope, "Organization", "update", {
        where: ownOrganization,
        data: { [relation]: write },
      });
    },
  );

  test.prop([
    fc.constantFrom("partnerOf", "referrals", "labels", "loans", "branches"),
    fc.array(
      fc.record({ id: fc.string(), organizationId: fc.constant("org-a") }),
      {
        maxLength: 3,
      },
    ),
    fc.constantFrom<object>({}, connect, create, { disconnect: ownRow }),
  ])(
    "never replaces a list by another key",
    async (relation, rows, sibling) => {
      const { outcome, query } = await ask(scope, "Organization", "update", {
        where: ownOrganization,
        data: { [relation]: { ...sibling, set: rows } },
      });

      expect(outcome).toMatchObject({ name: "TenantScopeError" });
      expect(query).not.toHaveBeenCalled();
    },
  );
});

describe.each(scopes)(
  "a relation the schema text does not describe in a %s",
  (scope) => {
    const members = { where: ownOrganization, include: { members: true } };

    it.each([
      ["Member", "Organization", "findUnique", members],
      ["Organization", "Organization", "findUnique", members],
      [
        "Member",
        "Organization",
        "update",
        { where: ownOrganization, data: { members: { set: [ownRow] } } },
      ],
      [
        "DataKey",
        "Organization",
        "update",
        { where: ownOrganization, data: { dataKey: { connect: own } } },
      ],
      [
        "DataKey",
        "DataKey",
        "update",
        {
          where: own,
          data: { organization: { connect: ownOrganization } },
        },
      ],
      [
        "Customer",
        "Customer",
        "findMany",
        { where: own, include: { organization: true } },
      ],
    ])(
      "is refused without the model %s: %s.%s",
      async (missing, model, operation, args) => {
        await expectRefused(
          scope,
          model,
          operation,
          args,
          keysSchemaTextWithout(missing),
        );
      },
    );
  },
);

describe("an organization reached in a job", () => {
  it.each([
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { partner: { include: { dataKey: true } } } },
    ],
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { partner: { include: { members: true } } } },
    ],
    [
      "PartnerLink",
      "findMany",
      {
        where: own,
        select: {
          partner: { select: { _count: { select: { members: true } } } },
        },
      },
    ],
    [
      "PartnerLink",
      "create",
      {
        data: { ...ownRow, partnerId: "org-b" },
        select: { partner: { select: { members: true } } },
      },
    ],
    ["Label", "findMany", { where: own, include: { organizations: true } }],
    [
      "Customer",
      "findMany",
      {
        where: own,
        include: { organization: { include: { partnerOf: true } } },
      },
    ],
    [
      "Customer",
      "findMany",
      {
        where: own,
        include: { organization: { include: { referrals: true } } },
      },
    ],
  ])(
    "is refused with unfiltered relations by another key: %s.%s with %j",
    async (model, operation, args) => {
      await expectRefused("job", model, operation, args);
    },
  );

  it.each([
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { organization: { include: { members: true } } } },
    ],
    [
      "Customer",
      "findMany",
      {
        where: own,
        select: {
          organization: {
            select: { members: true, _count: { select: { customers: true } } },
          },
        },
      },
    ],
    [
      "Organization",
      "findUnique",
      {
        where: ownOrganization,
        include: {
          members: { include: { organization: { include: { links: true } } } },
        },
      },
    ],
    [
      "Organization",
      "findUnique",
      { where: ownOrganization, include: { links: true } },
    ],
  ])(
    "runs by organizationId without a filter: %s.%s with %j",
    async (model, operation, args) => {
      await expectRuns("job", model, operation, args);
    },
  );

  it.each([
    ["PartnerLink", "findMany", { where: own, include: { partner: true } }],
    [
      "PartnerLink",
      "create",
      {
        data: { ...ownRow, partnerId: "org-b" },
        select: { partner: { select: { name: true } } },
      },
    ],
    [
      "PartnerLink",
      "findMany",
      {
        where: own,
        include: { partner: { include: { members: { where: own } } } },
      },
    ],
  ])(
    "still runs by another key without unfiltered relations: %s.%s with %j",
    async (model, operation, args) => {
      await expectRuns("job", model, operation, args);
    },
  );
});

describe("a list of organizations in a request", () => {
  it("is refused without a filter", async () => {
    await expectRefused("request", "Label", "findMany", {
      where: own,
      include: { organizations: true },
    });
  });

  it("runs with a filter by the own id", async () => {
    await expectRuns("request", "Label", "findMany", {
      where: own,
      include: { organizations: { where: { id: "org-a" } } },
    });
  });
});

describe("a relation field named like a relation operator", () => {
  it.each([
    { some: { id: "org-b" } },
    { every: { id: "org-b" } },
    { none: { id: "org-b" } },
    { is: { id: "org-b" } },
    { isNot: { id: "org-b" } },
    { some: { NOT: { id: "org-a" } } },
    { some: { is: { id: "org-b" } } },
    { some: { members: { some: { organizationId: "org-b" } } } },
    { name: "x", none: { id: { in: ["org-a", "org-b"] } } },
    { is: { some: { id: "org-b" } } },
    { is: { organizationId: "org-b" } },
    { isNot: { organizationId: "org-a" } },
  ])("does not hide a refused filter: %j", async (operator) => {
    await expectRefused("request", "OperatorUse", "findMany", {
      where: { ...own, operator },
    });
    await expectRefused("request", "OperatorUse", "updateMany", {
      where: { ...own, OR: [{ operator }] },
      data: { operatorId: "o-1" },
    });
  });

  it.each([
    { some: { id: "org-a" } },
    { every: { id: "org-a" } },
    { none: { id: "org-a" } },
    { some: { name: "Acme" } },
    { is: { name: "Acme" } },
    { is: { organizationId: "org-a" } },
    { isNot: { name: "Acme" } },
    { isNot: null },
  ])("runs with a filter within the organization: %j", async (operator) => {
    await expectRuns("request", "OperatorUse", "findMany", {
      where: { ...own, operator },
    });
  });

  it.each([
    { some: { id: "x" } },
    { every: { id: "x" } },
    { none: { id: "x" } },
  ])("stays an operator on a list: %j", async (someOf) => {
    await expectRuns("request", "Organization", "findMany", {
      where: { id: "org-a", someOf },
    });
  });

  it("is still checked below an operator on a list", async () => {
    await expectRefused("request", "Organization", "findMany", {
      where: { id: "org-a", someOf: { some: { some: { id: "org-b" } } } },
    });
  });
});

describe("a list named undefined", () => {
  it("is refused without a filter", async () => {
    await expectRefused("request", "Customer", "findMany", {
      where: own,
      include: { undefined: true },
    });
  });

  it("runs with a pinned filter", async () => {
    await expectRuns("request", "Customer", "findMany", {
      where: own,
      include: { undefined: { where: own } },
    });
  });
});

describe("a relation to a user in a request", () => {
  const user = { connect: { id: "u-1" } };

  it("is refused when the user's model is not in the schema text", async () => {
    await expectRefused(
      "request",
      "User",
      "update",
      { where: { id: "u-1" }, data: { profile: { connect: ownRow } } },
      keysSchemaTextWithout("User"),
    );
    await expectRefused(
      "request",
      "Box",
      "update",
      { where: ownRow, data: { listed: user } },
      keysSchemaTextWithout("User"),
    );
  });

  it("follows its own relation name next to another relation to the user", async () => {
    await expectRefused("request", "Box", "update", {
      where: ownRow,
      data: { single: user },
    });
    await expectRuns("request", "Box", "update", {
      where: ownRow,
      data: { listed: user },
    });
  });

  it("follows its own model when another model shares the relation name", async () => {
    await expectRefused("request", "Profile", "update", {
      where: ownRow,
      data: { user },
    });
  });
});

describe("a one-to-one child without an organization that holds the key", () => {
  it("is connected to an own customer", async () => {
    await expectRuns("request", "Customer", "update", {
      where: ownRow,
      data: { detail: { connect: { id: "d-1" } } },
    });
  });
});

describe.each(scopes)(
  "a one-to-one key on the organization in a %s",
  (scope) => {
    const holdOwnOrganization = { connect: ownOrganization };
    const connect = { connect: ownRow };
    const connectOrCreate = {
      connectOrCreate: { where: ownRow, create: ownRow },
    };

    it.each([
      [
        "Slot",
        "update",
        { where: ownRow, data: { mainOf: holdOwnOrganization } },
      ],
      [
        "Slot",
        "upsert",
        {
          where: ownRow,
          create: ownRow,
          update: { mainOf: holdOwnOrganization },
        },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { mainSlot: connect } },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { mainSlot: connectOrCreate } },
      ],
      [
        "Organization",
        "update",
        {
          where: ownOrganization,
          data: {
            slots: {
              update: { where: ownRow, data: { mainOf: holdOwnOrganization } },
            },
          },
        },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { parent: holdOwnOrganization } },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { child: holdOwnOrganization } },
      ],
    ])(
      "refuses a write that can clear it on another one: %s.%s with %j",
      async (model, operation, args) => {
        await expectRefused(scope, model, operation, args);
      },
    );

    it.each([
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { mainSlot: { create: ownRow } } },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { mainSlotId: "x-1" } },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { favoriteSlot: connect } },
      ],
      [
        "Organization",
        "update",
        { where: ownOrganization, data: { group: holdOwnOrganization } },
      ],
      [
        "Slot",
        "update",
        { where: ownRow, data: { favoriteOf: holdOwnOrganization } },
      ],
      ["Slot", "create", { data: { ...ownRow, mainOf: holdOwnOrganization } }],
    ])(
      "runs a write that clears nothing: %s.%s with %j",
      async (model, operation, args) => {
        await expectRuns(scope, model, operation, args);
      },
    );
  },
);

describe("a one-to-one write by another key than organizationId", () => {
  interface OneToOneWrite {
    model: "Organization" | "Slot" | "Perk";
    relation: string;
    operation: "connect" | "create" | "connectOrCreate";
    isRefused: boolean;
  }

  const refused = (
    model: OneToOneWrite["model"],
    relation: string,
    operation: OneToOneWrite["operation"],
  ): OneToOneWrite => ({ model, relation, operation, isRefused: true });
  const runs = (
    model: OneToOneWrite["model"],
    relation: string,
    operation: OneToOneWrite["operation"],
  ): OneToOneWrite => ({ model, relation, operation, isRefused: false });

  const write = fc.constantFrom(
    refused("Organization", "heldSlot", "connect"),
    refused("Organization", "heldSlot", "create"),
    refused("Organization", "heldSlot", "connectOrCreate"),
    refused("Organization", "perk", "connect"),
    refused("Organization", "perk", "create"),
    refused("Organization", "perk", "connectOrCreate"),
    refused("Organization", "mainSlot", "connect"),
    runs("Organization", "mainSlot", "create"),
    refused("Organization", "mainSlot", "connectOrCreate"),
    refused("Slot", "holder", "connect"),
    refused("Slot", "holder", "create"),
    refused("Slot", "holder", "connectOrCreate"),
    refused("Perk", "holder", "connect"),
    refused("Slot", "mainOf", "connect"),
    refused("Slot", "mainOf", "create"),
    refused("Slot", "mainOf", "connectOrCreate"),
  );

  const ownRowWithAnyId = fc.record({
    id: fc.string(),
    organizationId: fc.constant("org-a"),
  });

  test.prop([
    fc.constantFrom<Scope>("request", "job"),
    write,
    fc.constantFrom("update", "upsert"),
    ownRowWithAnyId,
    ownRowWithAnyId,
  ])(
    "runs only when no other row can lose its key",
    async (
      scope,
      { model, relation, operation, isRefused },
      root,
      row,
      target,
    ) => {
      const linked = model === "Organization" ? target : ownOrganization;
      const payloads = {
        connect: linked,
        create: linked,
        connectOrCreate: { where: linked, create: linked },
      };
      const where = model === "Organization" ? ownOrganization : row;
      const data = { [relation]: { [operation]: payloads[operation] } };
      const args =
        root === "update"
          ? { where, data }
          : { where, create: where, update: data };

      const { outcome, query } = await ask(scope, model, root, args);

      expect(query).toHaveBeenCalledTimes(isRefused ? 0 : 1);
      expect(outcome).toEqual(
        isRefused
          ? expect.objectContaining({ name: "TenantScopeError" })
          : "rows",
      );
    },
  );
});

describe.each(scopes)("a model without an organization in a %s", (scope) => {
  it("cannot reach an organization without a filter", async () => {
    await expectRefused(scope, "Memo", "findMany", {
      include: { keeper: true },
    });
  });

  it("can be listed below another organization", async () => {
    await expectRuns(scope, "Slot", "findMany", {
      where: own,
      include: { mainOf: { include: { memos: true } } },
    });
  });
});

describe("a connect to the own organization in a request", () => {
  it("is refused when another condition names another organization", async () => {
    await expectRefused("request", "Customer", "update", {
      where: ownRow,
      data: {
        organization: {
          connect: {
            id: "org-a",
            members: { some: { organizationId: "org-b" } },
          },
        },
      },
    });
  });

  it("runs when every condition names the own organization", async () => {
    await expectRuns("request", "Customer", "update", {
      where: ownRow,
      data: {
        organization: {
          connect: {
            id: "org-a",
            members: { some: { organizationId: "org-a" } },
          },
        },
      },
    });
  });
});

describe("a key named organizationId that points at another model", () => {
  const profile = { id: "p-1" };

  describe.each(scopes)("read in a %s", (scope) => {
    it.each([
      ["OrgProfile", { include: { contacts: true } }],
      ["OrgProfile", { select: { contacts: { select: { id: true } } } }],
      ["OrgProfile", { select: { _count: { select: { contacts: true } } } }],
      ["OrgProfile", { include: { badge: true } }],
      [
        "Contact",
        { where: own, include: { profile: { include: { contacts: true } } } },
      ],
    ])("is refused without a filter: %s with %j", async (model, args) => {
      await expectRefused(scope, model, "findMany", args);
    });

    it.each([
      ["OrgProfile", { include: { contacts: { where: own } } }],
      [
        "Contact",
        {
          where: own,
          include: { profile: { include: { contacts: { where: own } } } },
        },
      ],
    ])("runs with a pinned filter: %s with %j", async (model, args) => {
      await expectRuns(scope, model, "findMany", args);
    });
  });

  it.each([
    ["OrgProfile", { where: profile, data: { contacts: { set: [] } } }],
    ["OrgProfile", { where: profile, data: { contacts: { set: [ownRow] } } }],
    ["OrgProfile", { where: profile, data: { badge: { connect: ownRow } } }],
    ["OrgProfile", { where: profile, data: { badge: { create: ownRow } } }],
    ["Badge", { where: ownRow, data: { profile: { connect: profile } } }],
  ])(
    "refuses a write that detaches rows in a request: %s with %j",
    async (model, args) => {
      await expectRefused("request", model, "update", args);
    },
  );

  it("keeps the job rule for a list that is not the organization's", async () => {
    await expectRuns("job", "OrgProfile", "update", {
      where: profile,
      data: { contacts: { set: [] } },
    });
  });
});
