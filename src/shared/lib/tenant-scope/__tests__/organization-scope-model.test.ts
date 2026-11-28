// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import { runInOrganizationScope } from "../organization-scope";
import {
  SCOPE_WRITABLE_IDENTITY_MODELS,
  TenantScopeError,
  isModelQueryWithinOrganization,
} from "../tenant-scope";
import {
  guardRawQuery,
  guardTenantQuery,
  readScopeDataModel,
} from "../tenant-scope-extension";
import { SCOPE_DATA_MODEL } from "./scope-data-model.fixture";

function within(model: string, operation: string, args: unknown): boolean {
  return isModelQueryWithinOrganization(
    SCOPE_DATA_MODEL,
    model,
    operation,
    args,
    "org-a",
  );
}

function guardInScope(
  model: string,
  operation: string,
  args: unknown,
  query: (args: unknown) => Promise<unknown>,
) {
  return runInOrganizationScope("org-a", () =>
    guardTenantQuery(
      { model, operation, args, query },
      undefined,
      undefined,
      SCOPE_DATA_MODEL,
    ),
  );
}

const PINNED_AUDIT_LOG = { organizationId: "org-a", id: "x" };

beforeEach(() => {
  mockLogger.debug.mockReset();
});

describe("isModelQueryWithinOrganization: wiersz Organization przypięty po id", () => {
  it.each([
    ["findUnique", { where: { id: "org-a" } }],
    ["findUniqueOrThrow", { where: { id: "org-a" } }],
    ["findMany", { where: { id: { equals: "org-a" } } }],
    ["count", { where: { id: { in: ["org-a"] } } }],
    ["update", { where: { id: "org-a" }, data: { name: "n" } }],
    ["findFirst", { where: { AND: [{ id: "org-a" }, { slug: "s" }] } }],
    [
      "findUnique",
      { where: { id: "org-a" }, include: { apiKeys: true, members: true } },
    ],
    [
      "findUnique",
      {
        where: { id: "org-a" },
        select: { _count: { select: { apiKeys: true } } },
      },
    ],
  ])("organization.%s z %j mieści się w org-a", (operation, args) => {
    expect(within("Organization", operation, args)).toBe(true);
  });

  it.each([
    ["delete", { where: { id: "org-b" } }],
    ["findUnique", { where: { id: "org-b" } }],
    ["findMany", {}],
    ["findMany", { where: {} }],
    ["findMany", { where: { slug: "s" } }],
    ["count", {}],
    ["aggregate", {}],
    ["groupBy", { by: ["id"] }],
    ["findMany", { where: { id: { in: ["org-a", "org-b"] } } }],
    ["findMany", { where: { id: { in: ["org-b", "org-a"] } } }],
    ["findMany", { where: { id: { in: [] } } }],
    ["findMany", { where: { id: { not: "org-b" } } }],
    ["findMany", { where: { id: { equals: "org-b" } } }],
    ["findMany", { where: { OR: [{ id: "org-a" }, { id: "org-b" }] } }],
    [
      "update",
      { where: { id: "org-b" }, data: { auditLogs: { deleteMany: {} } } },
    ],
    ["update", { where: { id: "org-a" }, data: { id: "org-b" } }],
    ["updateMany", { where: { slug: "s" }, data: { name: "n" } }],
    ["create", { data: { name: "n", slug: "s" } }],
    ["createMany", { data: [{ name: "n", slug: "s" }] }],
    [
      "upsert",
      {
        where: { id: "org-a" },
        create: { name: "n", slug: "s" },
        update: {},
      },
    ],
    ["findMany", { include: { apiKeys: true } }],
  ])("organization.%s z %j wychodzi poza org-a", (operation, args) => {
    expect(within("Organization", operation, args)).toBe(false);
  });

  test.prop([fc.string({ minLength: 1 }).filter((id) => id !== "org-a")])(
    "id innej organizacji nigdy nie przypina wiersza Organization",
    (otherId) => {
      expect(
        within("Organization", "findUnique", { where: { id: otherId } }),
      ).toBe(false);
      expect(within("Organization", "delete", { where: { id: otherId } })).toBe(
        false,
      );
      expect(
        within("Organization", "findMany", {
          where: { id: { in: ["org-a", otherId] } },
        }),
      ).toBe(false);
    },
  );

  test.prop([fc.string({ minLength: 1 })])(
    "id organizacji zakresu przypina jej wiersz Organization",
    (organizationId) => {
      expect(
        isModelQueryWithinOrganization(
          SCOPE_DATA_MODEL,
          "Organization",
          "findUnique",
          { where: { id: organizationId } },
          organizationId,
        ),
      ).toBe(true);
    },
  );
});

describe("isModelQueryWithinOrganization: modele tożsamości", () => {
  it("lista modeli tożsamości z prawem zapisu jest pusta", () => {
    expect(SCOPE_WRITABLE_IDENTITY_MODELS).toEqual([]);
  });

  it.each([
    ["User", "update", { where: { id: "u" }, data: { name: "n" } }],
    ["User", "create", { data: { name: "n", email: "e@x.pl" } }],
    ["User", "delete", { where: { id: "u" } }],
    ["User", "deleteMany", { where: { id: "u" } }],
    ["User", "updateMany", { where: { id: "u" }, data: { name: "n" } }],
    [
      "User",
      "upsert",
      {
        where: { id: "u" },
        create: { name: "n", email: "e@x.pl" },
        update: {},
      },
    ],
    [
      "User",
      "update",
      { where: { id: "u" }, data: { members: { deleteMany: {} } } },
    ],
    [
      "Session",
      "update",
      { where: { id: "s" }, data: { activeOrganizationId: "org-b" } },
    ],
    [
      "Session",
      "update",
      { where: { id: "s" }, data: { activeOrganizationId: "org-a" } },
    ],
    [
      "Session",
      "create",
      { data: { token: "t", userId: "u", expiresAt: "2026-12-01" } },
    ],
    ["Account", "update", { where: { id: "a" }, data: { password: "p" } }],
  ])("%s.%s z %j wychodzi poza org-a", (model, operation, args) => {
    expect(within(model, operation, args)).toBe(false);
  });

  it.each([
    ["User", "findUnique", { where: { id: "u" }, select: { name: true } }],
    ["User", "findMany", { where: { id: "x" } }],
    ["User", "findUnique", { where: { id: "u" }, include: { members: false } }],
    ["Session", "findFirst", { where: { token: "t" } }],
  ])("odczyt %s.%s z %j mieści się w org-a", (model, operation, args) => {
    expect(within(model, operation, args)).toBe(true);
  });

  test.prop([
    fc.constantFrom("User", "Session", "Account"),
    fc.constantFrom(
      "create",
      "createMany",
      "update",
      "updateMany",
      "upsert",
      "delete",
      "deleteMany",
    ),
    fc.string({ minLength: 1 }),
  ])(
    "każdy zapis do modelu tożsamości wychodzi poza zakres",
    (model, operation, id) => {
      expect(
        within(model, operation, {
          where: { id },
          data: { id },
          create: { id },
          update: {},
        }),
      ).toBe(false);
    },
  );
});

describe("isModelQueryWithinOrganization: zagnieżdżone zapisy do modelu tożsamości", () => {
  it.each([
    [
      "create",
      {
        data: {
          organizationId: "org-a",
          action: "a",
          entityType: "e",
          user: { connect: { id: "u" } },
        },
      },
    ],
    [
      "update",
      { where: PINNED_AUDIT_LOG, data: { user: { disconnect: true } } },
    ],
  ])("auditLog.%s z %j mieści się w org-a", (operation, args) => {
    expect(within("AuditLog", operation, args)).toBe(true);
  });

  it.each([
    { user: { update: { members: { deleteMany: {} } } } },
    { user: { update: { name: "n" } } },
    { user: { create: { name: "n", email: "e@x.pl" } } },
    {
      user: {
        connectOrCreate: {
          where: { id: "u" },
          create: { name: "n", email: "e@x.pl" },
        },
      },
    },
    {
      user: {
        upsert: { create: { name: "n", email: "e@x.pl" }, update: {} },
      },
    },
    { user: { delete: true } },
  ])("auditLog.update z data %j wychodzi poza org-a", (data) => {
    expect(
      within("AuditLog", "update", { where: PINNED_AUDIT_LOG, data }),
    ).toBe(false);
  });
});

describe("isModelQueryWithinOrganization: zagnieżdżone zapisy do modelu organizacji", () => {
  function updateOwnOrganization(data: unknown): boolean {
    return within("Organization", "update", { where: { id: "org-a" }, data });
  }

  it.each([
    { auditLogs: { deleteMany: { organizationId: "org-a" } } },
    {
      auditLogs: {
        deleteMany: [{ organizationId: "org-a" }, { organizationId: "org-a" }],
      },
    },
    { members: { connect: { id: "m", organizationId: "org-a" } } },
    {
      members: {
        connect: [
          { id: "m", organizationId: "org-a" },
          { id: "n", organizationId: "org-a" },
        ],
      },
    },
    { members: { set: [{ id: "m", organizationId: "org-a" }] } },
    { members: { disconnect: { id: "m", organizationId: "org-a" } } },
    { members: { delete: { id: "m", organizationId: "org-a" } } },
    {
      members: {
        delete: [
          { id: "m", organizationId: "org-a" },
          { id: "n", organizationId: "org-a" },
        ],
      },
    },
    {
      members: {
        updateMany: {
          where: { organizationId: "org-a" },
          data: { role: "admin" },
        },
      },
    },
    {
      members: {
        update: {
          where: { id: "m", organizationId: "org-a" },
          data: { role: "admin" },
        },
      },
    },
    {
      members: {
        upsert: {
          where: { id: "m", organizationId: "org-a" },
          create: { organizationId: "org-a", userId: "u" },
          update: { role: "admin" },
        },
      },
    },
    {
      members: {
        connectOrCreate: {
          where: { id: "m", organizationId: "org-a" },
          create: { organizationId: "org-a", userId: "u" },
        },
      },
    },
    { members: { create: { organizationId: "org-a", userId: "u" } } },
    {
      auditLogs: {
        create: [
          { organizationId: "org-a", action: "a", entityType: "e" },
          { organizationId: "org-a", action: "b", entityType: "e" },
        ],
      },
    },
    {
      members: {
        createMany: {
          data: [
            { organizationId: "org-a", userId: "u" },
            { organizationId: "org-a", userId: "v" },
          ],
        },
      },
    },
  ])("organization.update org-a z data %j mieści się w org-a", (data) => {
    expect(updateOwnOrganization(data)).toBe(true);
  });

  it.each([
    { auditLogs: { deleteMany: {} } },
    { auditLogs: { deleteMany: { organizationId: "org-b" } } },
    { auditLogs: { deleteMany: [{ organizationId: "org-a" }, {}] } },
    { members: { connect: { id: "m-b" } } },
    {
      members: {
        connect: [{ id: "m", organizationId: "org-a" }, { id: "m-b" }],
      },
    },
    { members: { connect: { id: "m", organizationId: "org-b" } } },
    { members: { set: [{ id: "m-b" }] } },
    {
      members: {
        set: [
          { id: "m", organizationId: "org-a" },
          { id: "m-b", organizationId: "org-b" },
        ],
      },
    },
    { members: { disconnect: { id: "m-b" } } },
    { members: { disconnect: true } },
    { members: { delete: { id: "m-b" } } },
    {
      members: {
        delete: [{ id: "m", organizationId: "org-a" }, { id: "m-b" }],
      },
    },
    { members: { delete: true } },
    { members: { updateMany: { where: {}, data: { role: "admin" } } } },
    {
      members: {
        updateMany: [
          { where: { organizationId: "org-a" }, data: { role: "admin" } },
          { where: {}, data: { role: "admin" } },
        ],
      },
    },
    { members: { update: { data: { role: "admin" } } } },
    { members: { update: { where: { id: "m-b" }, data: { role: "admin" } } } },
    {
      members: {
        update: {
          where: { id: "m", organizationId: "org-a" },
          data: { organizationId: "org-b" },
        },
      },
    },
    {
      members: {
        update: {
          where: { id: "m", organizationId: "org-a" },
          data: { user: { update: { name: "n" } } },
        },
      },
    },
    {
      members: {
        upsert: {
          where: { id: "m-b" },
          create: { organizationId: "org-a", userId: "u" },
          update: { role: "admin" },
        },
      },
    },
    {
      members: {
        upsert: {
          where: { id: "m", organizationId: "org-a" },
          create: { userId: "u" },
          update: { role: "admin" },
        },
      },
    },
    {
      members: {
        connectOrCreate: {
          where: { id: "m-b" },
          create: { organizationId: "org-a", userId: "u" },
        },
      },
    },
    {
      members: {
        connectOrCreate: {
          where: { id: "m", organizationId: "org-a" },
          create: { userId: "u" },
        },
      },
    },
    { members: { create: { userId: "u" } } },
    {
      auditLogs: {
        create: [
          { organizationId: "org-a", action: "a", entityType: "e" },
          { organizationId: "org-b", action: "b", entityType: "e" },
        ],
      },
    },
    {
      members: {
        createMany: {
          data: [{ organizationId: "org-a", userId: "u" }, { userId: "v" }],
        },
      },
    },
    { members: { frobnicate: { id: "m", organizationId: "org-a" } } },
  ])("organization.update org-a z data %j wychodzi poza org-a", (data) => {
    expect(updateOwnOrganization(data)).toBe(false);
  });

  it.each([
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { organization: { connect: { id: "org-a" } } },
      },
      true,
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { organization: { connect: { id: "org-b" } } },
      },
      false,
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { organization: { update: { name: "n" } } },
      },
      false,
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { organization: { delete: true } },
      },
      false,
    ],
  ])(
    "auditLog.%s z %j ma relację do Organization tylko przez connect org-a: %s",
    (operation, args, expected) => {
      expect(within("AuditLog", operation, args)).toBe(expected);
    },
  );
});

describe("isModelQueryWithinOrganization: include i select", () => {
  it.each([
    [
      "AuditLog",
      "findMany",
      { where: { organizationId: "org-a" }, include: { organization: true } },
    ],
    [
      "AuditLog",
      "findMany",
      { where: { organizationId: "org-a" }, include: { user: true } },
    ],
    [
      "AuditLog",
      "findMany",
      {
        where: { organizationId: "org-a" },
        select: { id: true, user: { select: { name: true } } },
      },
    ],
    [
      "User",
      "findUnique",
      {
        where: { id: "u" },
        include: {
          members: {
            where: { organizationId: "org-a" },
            include: { organization: true },
          },
        },
      },
    ],
    [
      "User",
      "findUnique",
      {
        where: { id: "u" },
        select: { members: { where: { organizationId: "org-a" } } },
      },
    ],
    [
      "Member",
      "findMany",
      { where: { organizationId: "org-a" }, include: { organization: true } },
    ],
    [
      "AuditLog",
      "create",
      {
        data: { organizationId: "org-a", action: "a", entityType: "e" },
        include: { organization: true },
      },
    ],
  ])("%s.%s z %j mieści się w org-a", (model, operation, args) => {
    expect(within(model, operation, args)).toBe(true);
  });

  it.each([
    [
      "AuditLog",
      "findMany",
      {
        where: { organizationId: "org-a" },
        include: {
          user: {
            include: { members: { include: { organization: true } } },
          },
        },
      },
    ],
    [
      "AuditLog",
      "findMany",
      {
        where: { organizationId: "org-a" },
        include: { user: { include: { members: true } } },
      },
    ],
    [
      "AuditLog",
      "findMany",
      {
        where: { organizationId: "org-a" },
        select: { user: { select: { auditLogs: true } } },
      },
    ],
    [
      "AuditLog",
      "findMany",
      {
        where: { organizationId: "org-a" },
        include: { user: { select: { members: { include: { user: true } } } } },
      },
    ],
    ["User", "findUnique", { where: { id: "u" }, include: { members: true } }],
    ["User", "findUnique", { where: { id: "u" }, select: { members: true } }],
    [
      "User",
      "findUnique",
      {
        where: { id: "u" },
        include: { members: { where: { organizationId: "org-b" } } },
      },
    ],
    [
      "User",
      "findUnique",
      {
        where: { id: "u" },
        include: {
          members: {
            where: { organizationId: "org-a" },
            include: { user: { include: { invitations: true } } },
          },
        },
      },
    ],
    [
      "Member",
      "findMany",
      {
        where: { organizationId: "org-a" },
        include: { user: { include: { invitations: true } } },
      },
    ],
    [
      "Session",
      "findMany",
      {
        select: {
          user: { select: { members: { select: { organization: true } } } },
        },
      },
    ],
    [
      "User",
      "findUnique",
      { where: { id: "u" }, select: { _count: { select: { members: true } } } },
    ],
    ["User", "findUnique", { where: { id: "u" }, select: { _count: true } }],
    ["User", "findUnique", { where: { id: "u" }, include: { _count: true } }],
    [
      "Organization",
      "findUnique",
      {
        where: { id: "org-a" },
        include: {
          apiKeys: { include: { createdBy: { include: { members: true } } } },
        },
      },
    ],
    [
      "AuditLog",
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { action: "b" },
        include: { user: { include: { members: true } } },
      },
    ],
    [
      "AuditLog",
      "create",
      {
        data: { organizationId: "org-a", action: "a", entityType: "e" },
        select: { user: { select: { members: true } } },
      },
    ],
  ])("%s.%s z %j wychodzi poza org-a", (model, operation, args) => {
    expect(within(model, operation, args)).toBe(false);
  });
});

describe("isModelQueryWithinOrganization: pola Json", () => {
  it.each([
    [
      "create",
      {
        data: {
          organizationId: "org-a",
          action: "a",
          entityType: "e",
          oldData: { organizationId: "org-b" },
          newData: { organization: { connect: { id: "org-b" } } },
        },
      },
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: {
          oldData: { organizationId: "org-b" },
          newData: [{ organizationId: "org-b" }],
        },
      },
    ],
    [
      "upsert",
      {
        where: PINNED_AUDIT_LOG,
        create: {
          organizationId: "org-a",
          action: "a",
          entityType: "e",
          oldData: { organizationId: "org-b" },
        },
        update: { newData: { organizationId: "org-b" } },
      },
    ],
  ])("auditLog.%s z %j mieści się w org-a", (operation, args) => {
    expect(within("AuditLog", operation, args)).toBe(true);
  });

  it.each([
    [
      "create",
      {
        data: {
          organizationId: "org-b",
          action: "a",
          entityType: "e",
          oldData: { organizationId: "org-a" },
        },
      },
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { organizationId: "org-b", newData: { organizationId: "org-a" } },
      },
    ],
    [
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: {
          oldData: { organizationId: "org-b" },
          organization: { connect: { id: "org-b" } },
        },
      },
    ],
  ])("auditLog.%s z %j wychodzi poza org-a", (operation, args) => {
    expect(within("AuditLog", operation, args)).toBe(false);
  });

  test.prop([fc.jsonValue(), fc.jsonValue()])(
    "dowolna wartość pól Json nie zmienia wyniku zapisu w org-a",
    (oldData, newData) => {
      expect(
        within("AuditLog", "create", {
          data: {
            organizationId: "org-a",
            action: "a",
            entityType: "e",
            oldData,
            newData,
          },
        }),
      ).toBe(true);
    },
  );
});

describe("isModelQueryWithinOrganization: modele organizacji na górnym poziomie i modele spoza modelu danych", () => {
  it.each([
    ["AuditLog", "findMany", { where: { organizationId: "org-a" } }, true],
    ["AuditLog", "findMany", { where: { organizationId: "org-b" } }, false],
    ["ApiKey", "findMany", {}, false],
    ["Member", "findMany", {}, false],
    ["Invitation", "findMany", { where: { organizationId: "org-a" } }, true],
    ["Verification", "findMany", {}, true],
    ["Ghost", "findMany", { where: { organizationId: "org-a" } }, false],
  ])("%s.%s z %j daje %s", (model, operation, args, expected) => {
    expect(within(model, operation, args)).toBe(expected);
  });
});

describe("guardTenantQuery w zakresie z modelem danych", () => {
  it.each([
    [
      "Organization",
      "delete",
      { where: { id: "org-b" } },
      "organization.delete outside job organization",
    ],
    [
      "Organization",
      "findMany",
      { include: { apiKeys: true } },
      "organization.findMany outside job organization",
    ],
    [
      "User",
      "update",
      { where: { id: "u" }, data: { members: { deleteMany: {} } } },
      "user.update outside job organization",
    ],
    [
      "Session",
      "update",
      { where: { id: "s" }, data: { activeOrganizationId: "org-b" } },
      "session.update outside job organization",
    ],
    [
      "AuditLog",
      "update",
      {
        where: PINNED_AUDIT_LOG,
        data: { user: { update: { members: { deleteMany: {} } } } },
      },
      "auditLog.update outside job organization",
    ],
  ])(
    "%s.%s z %j rzuca TenantScopeError z komunikatem modelu najwyższego poziomu i nie wywołuje query",
    async (model, operation, args, message) => {
      const query = vi.fn(async () => "ok");

      const result = guardInScope(model, operation, args, query);

      await expect(result).rejects.toBeInstanceOf(TenantScopeError);
      await expect(result).rejects.toMatchObject({
        name: "TenantScopeError",
        model,
        operation,
        message,
      });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it("organization.findUnique org-a wywołuje query raz z tymi samymi args i zwraca wynik", async () => {
    const args = { where: { id: "org-a" }, include: { apiKeys: true } };
    const query = vi.fn<(args: unknown) => Promise<unknown>>(async () => ({
      id: "org-a",
    }));

    const result = await guardInScope(
      "Organization",
      "findUnique",
      args,
      query,
    );

    expect(result).toEqual({ id: "org-a" });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toBe(args);
  });

  it.each([
    ["AuditLog", "auditLog.findMany outside job organization"],
    ["Verification", "verification.findMany outside job organization"],
  ])(
    "%s w zakresie bez modelu danych odrzuca nawet przypięte zapytanie",
    async (model, message) => {
      const query = vi.fn(async () => []);

      const result = runInOrganizationScope("org-a", () =>
        guardTenantQuery({
          model,
          operation: "findMany",
          args: { where: { organizationId: "org-a" } },
          query,
        }),
      );

      await expect(result).rejects.toMatchObject({
        name: "TenantScopeError",
        model,
        operation: "findMany",
        message,
      });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it("w zakresie hasOrganization nie zwalnia modelu z kolumną organizationId", async () => {
    const query = vi.fn(async () => []);

    const result = runInOrganizationScope("org-a", () =>
      guardTenantQuery(
        {
          model: "AuditLog",
          operation: "findMany",
          args: { where: { organizationId: "org-b" } },
          query,
        },
        () => false,
        () => false,
        SCOPE_DATA_MODEL,
      ),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "auditLog.findMany outside job organization",
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("w zakresie hasOrganization nie blokuje odczytu modelu tożsamości", async () => {
    const query = vi.fn(async () => [{ id: "u" }]);

    await expect(
      runInOrganizationScope("org-a", () =>
        guardTenantQuery(
          {
            model: "User",
            operation: "findMany",
            args: { where: { id: "u" } },
            query,
          },
          () => true,
          () => true,
          SCOPE_DATA_MODEL,
        ),
      ),
    ).resolves.toEqual([{ id: "u" }]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Organization", "findMany", {}],
    ["User", "update", { where: { id: "u" }, data: { name: "n" } }],
  ])(
    "poza zakresem %s.%s z modelem danych przechodzi jak przed zmianą",
    async (model, operation, args) => {
      const query = vi.fn(async () => "ok");

      await expect(
        guardTenantQuery(
          { model, operation, args, query },
          undefined,
          undefined,
          SCOPE_DATA_MODEL,
        ),
      ).resolves.toBe("ok");
      expect(query).toHaveBeenCalledTimes(1);
    },
  );
});

describe("guardRawQuery", () => {
  it.each(["$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe"])(
    "%s w zakresie rzuca TenantScopeError i nie wywołuje query",
    async (operation) => {
      const query = vi.fn(async () => [{ one: 1 }]);

      const result = runInOrganizationScope("org-a", () =>
        guardRawQuery(operation, ["SELECT 1"], query),
      );

      await expect(result).rejects.toBeInstanceOf(TenantScopeError);
      await expect(result).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "$raw",
        operation,
        message: `${operation} is not allowed in an organization job`,
      });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it.each(["$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe"])(
    "%s poza zakresem wywołuje query raz z tym samym obiektem args i zwraca wynik",
    async (operation) => {
      const args = ["SELECT 1"];
      const query = vi.fn<(args: unknown) => Promise<unknown>>(async () => 7);

      const result = await guardRawQuery(operation, args, query);

      expect(result).toBe(7);
      expect(query).toHaveBeenCalledTimes(1);
      expect(query.mock.calls[0]?.[0]).toBe(args);
    },
  );

  it("błąd zapytania raw poza zakresem jest propagowany bez zmiany", async () => {
    const failure = new Error("lock timeout");

    await expect(
      guardRawQuery("$executeRaw", ["SELECT 1"], async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });
});

const NESTED_WHERE_OPERATIONS = [
  "connect",
  "disconnect",
  "set",
  "delete",
  "deleteMany",
] as const;

const pinnedMember = fc.record({
  id: fc.string({ minLength: 1 }),
  organizationId: fc.constant("org-a"),
});
const unpinnedMember = fc.record({ id: fc.string({ minLength: 1 }) });

describe("isModelQueryWithinOrganization: operacje w jednym zapisie relacji", () => {
  it("connect przypięty obok deleteMany {} w tej samej relacji wychodzi poza org-a", () => {
    expect(
      within("Organization", "update", {
        where: { id: "org-a" },
        data: {
          members: {
            connect: { id: "m", organizationId: "org-a" },
            deleteMany: {},
          },
        },
      }),
    ).toBe(false);
  });

  it("connect do użytkownika obok update użytkownika wychodzi poza org-a", () => {
    expect(
      within("AuditLog", "update", {
        where: PINNED_AUDIT_LOG,
        data: { user: { connect: { id: "u" }, update: { name: "n" } } },
      }),
    ).toBe(false);
  });

  test.prop([
    fc.constantFrom(...NESTED_WHERE_OPERATIONS),
    fc.array(pinnedMember, { minLength: 1, maxLength: 5 }),
    unpinnedMember,
    fc.nat(),
  ])(
    "lista przypiętych wpisów z jednym nieprzypiętym w dowolnym miejscu wychodzi poza org-a",
    (operation, pinned, unpinned, position) => {
      const entries: Array<{ id: string; organizationId?: string }> = [
        ...pinned,
      ];
      entries.splice(position % (pinned.length + 1), 0, unpinned);

      expect(
        within("Organization", "update", {
          where: { id: "org-a" },
          data: { members: { [operation]: entries } },
        }),
      ).toBe(false);
    },
  );

  test.prop([
    fc.constantFrom(...NESTED_WHERE_OPERATIONS),
    fc.array(pinnedMember, { minLength: 1, maxLength: 5 }),
  ])(
    "lista samych przypiętych wpisów mieści się w org-a",
    (operation, pinned) => {
      expect(
        within("Organization", "update", {
          where: { id: "org-a" },
          data: { members: { [operation]: pinned } },
        }),
      ).toBe(true);
    },
  );

  test.prop([
    fc
      .uniqueArray(fc.constantFrom(...NESTED_WHERE_OPERATIONS), {
        minLength: 2,
        maxLength: 2,
      })
      .map(([pinnedOperation, unpinnedOperation]) => ({
        pinnedOperation,
        unpinnedOperation,
      })),
    pinnedMember,
    unpinnedMember,
  ])(
    "dwie operacje w jednej relacji, z których jedna nie jest przypięta, wychodzą poza org-a",
    ({ pinnedOperation, unpinnedOperation }, pinned, unpinned) => {
      expect(
        within("Organization", "update", {
          where: { id: "org-a" },
          data: {
            members: {
              [pinnedOperation]: [pinned],
              [unpinnedOperation]: [unpinned],
            },
          },
        }),
      ).toBe(false);
    },
  );
});

describe("isModelQueryWithinOrganization: relacje do Organization i modele spoza modelu danych", () => {
  it("Organization osiągnięta z modelu bez organizationId przez include wychodzi poza org-a", () => {
    const dataModel = {
      Organization: SCOPE_DATA_MODEL.Organization,
      Catalog: {
        fields: [
          { name: "id", kind: "scalar", type: "String" },
          { name: "organizations", kind: "object", type: "Organization" },
        ],
      },
    };

    expect(
      isModelQueryWithinOrganization(
        dataModel,
        "Catalog",
        "findMany",
        { include: { organizations: true } },
        "org-a",
      ),
    ).toBe(false);
  });

  it("update organizacji przez relację z przypiętym where wychodzi poza org-a", () => {
    expect(
      within("AuditLog", "update", {
        where: PINNED_AUDIT_LOG,
        data: {
          organization: {
            update: { where: { id: "org-a" }, data: { name: "n" } },
          },
        },
      }),
    ).toBe(false);
  });

  it("zapis relacji jako tablica zamiast obiektu operacji wychodzi poza org-a", () => {
    expect(
      within("Organization", "update", {
        where: { id: "org-a" },
        data: { members: [] },
      }),
    ).toBe(false);
  });

  const ghostDataModel = {
    Note: {
      fields: [
        { name: "id", kind: "scalar", type: "String" },
        { name: "organizationId", kind: "scalar", type: "String" },
        { name: "ghost", kind: "object", type: "Ghost" },
      ],
    },
    Catalog: {
      fields: [
        { name: "id", kind: "scalar", type: "String" },
        { name: "ghost", kind: "object", type: "Ghost" },
      ],
    },
  };

  it.each([
    [
      "Note",
      "update",
      {
        where: { organizationId: "org-a", id: "n" },
        data: { ghost: { deleteMany: {} } },
      },
    ],
    ["Catalog", "findMany", { include: { ghost: true } }],
  ])(
    "%s.%s z %j do relacji spoza modelu danych wychodzi poza org-a",
    (model, operation, args) => {
      expect(
        isModelQueryWithinOrganization(
          ghostDataModel,
          model,
          operation,
          args,
          "org-a",
        ),
      ).toBe(false);
    },
  );

  it("_count.select z relacją tożsamości mieści się w org-a", () => {
    expect(
      within("User", "findUnique", {
        where: { id: "u" },
        select: { _count: { select: { sessions: true } } },
      }),
    ).toBe(true);
  });
});

describe("isModelQueryWithinOrganization: nazwy operacji", () => {
  it.each([
    ["Verification", "delete", { where: { id: "v" } }],
    ["Verification", "create", { data: { identifier: "i", value: "v" } }],
  ])(
    "%s.%s z %j nie jest modelem tożsamości i mieści się w org-a",
    (model, operation, args) => {
      expect(within(model, operation, args)).toBe(true);
    },
  );

  it.each([
    ["findFirstOrThrow", { where: { organizationId: "org-a" } }],
    ["aggregate", { where: { organizationId: "org-a" }, _count: true }],
    ["groupBy", { by: ["action"], where: { organizationId: "org-a" } }],
    [
      "updateMany",
      { where: { organizationId: "org-a" }, data: { action: "b" } },
    ],
    [
      "updateManyAndReturn",
      { where: { organizationId: "org-a" }, data: { action: "b" } },
    ],
    ["delete", { where: PINNED_AUDIT_LOG }],
    ["deleteMany", { where: { organizationId: "org-a" } }],
    [
      "createManyAndReturn",
      { data: [{ organizationId: "org-a", action: "a", entityType: "e" }] },
    ],
  ])("auditLog.%s z %j mieści się w org-a", (operation, args) => {
    expect(within("AuditLog", operation, args)).toBe(true);
  });

  it("nieznana operacja najwyższego poziomu wychodzi poza org-a", () => {
    expect(
      within("AuditLog", "frobnicate", {
        where: PINNED_AUDIT_LOG,
        create: { organizationId: "org-a", action: "a", entityType: "e" },
        update: {},
      }),
    ).toBe(false);
  });
});

describe("readScopeDataModel", () => {
  it("klient bez _runtimeDataModel rzuca błąd z nazwą brakującego modelu danych", () => {
    expect(() => readScopeDataModel({})).toThrow(
      "tenant-scope needs the Prisma runtime data model",
    );
  });

  it("zwraca models z _runtimeDataModel klienta", () => {
    const models = { Organization: { fields: [] } };

    expect(readScopeDataModel({ _runtimeDataModel: { models } })).toBe(models);
  });

  it.each([
    ["{}", {}],
    ["null", null],
    ["undefined", undefined],
    ["{ _runtimeDataModel: {} }", { _runtimeDataModel: {} }],
  ])("klient %s bez modelu danych rzuca Error", (_label, client) => {
    expect(readScopeDataModel).toBeTypeOf("function");
    expect(() => readScopeDataModel(client)).toThrow(Error);
  });
});
