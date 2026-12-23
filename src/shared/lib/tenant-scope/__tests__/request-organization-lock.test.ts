// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { lockForOrganization } from "../organization-lock";
import { runInRequestOrganization } from "../request-organization";
import { guardRawQuery, withoutTenantScope } from "../tenant-scope-extension";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

const ORG_A = { organizationId: "org-a" };
const LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))";
const RAW_REFUSED =
  "$executeRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.";

function fakeTransaction() {
  const statements: Prisma.Sql[] = [];
  const tx = {
    $executeRaw: (statement: Prisma.Sql) =>
      guardRawQuery("$executeRaw", statement, async (args) => {
        statements.push(args as Prisma.Sql);
        return 1;
      }),
  };
  return { tx, statements };
}

function lockOf(name: string, organizationId: string): Prisma.Sql {
  return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${name}), hashtext(${organizationId}))`;
}

describe("lockForOrganization in a request scope", () => {
  it("takes the lock of the scope's organization", async () => {
    const { tx, statements } = fakeTransaction();

    await runInRequestOrganization(ORG_A, () =>
      lockForOrganization(tx, "org-a", "webhooks.endpoints"),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toBe(LOCK_SQL);
    expect(statements[0]?.values).toEqual(["webhooks.endpoints", "org-a"]);
  });

  it("refuses the lock of another organization and runs no SQL", async () => {
    const { tx, statements } = fakeTransaction();

    const failure = await runInRequestOrganization(ORG_A, () =>
      lockForOrganization(tx, "org-b", "webhooks.endpoints"),
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      name: "TenantScopeError",
      message: RAW_REFUSED,
    });
    expect(statements).toEqual([]);
  });

  it("takes the lock of another organization inside an exit", async () => {
    const { tx, statements } = fakeTransaction();

    await runInRequestOrganization(ORG_A, () =>
      withoutTenantScope("lock of another organization", () =>
        lockForOrganization(tx, "org-b", "webhooks.endpoints"),
      ),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.values).toEqual(["webhooks.endpoints", "org-b"]);
  });

  it("leaves other raw SQL refused after the lock", async () => {
    const { tx, statements } = fakeTransaction();

    await runInRequestOrganization(ORG_A, async () => {
      await lockForOrganization(tx, "org-a", "webhooks.endpoints");
      await expect(tx.$executeRaw(Prisma.sql`SELECT 1`)).rejects.toMatchObject({
        name: "TenantScopeError",
        message: RAW_REFUSED,
      });
    });

    expect(statements).toHaveLength(1);
  });

  it.each([
    ["another organization", lockOf("webhooks.endpoints", "org-b")],
    [
      "a second statement",
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${"webhooks.endpoints"}), hashtext(${"org-a"})); SELECT 1`,
    ],
  ])("refuses a hand-written lock with %s", async (_label, statement) => {
    const { tx, statements } = fakeTransaction();

    await expect(
      runInRequestOrganization(ORG_A, () => tx.$executeRaw(statement)),
    ).rejects.toMatchObject({ name: "TenantScopeError", message: RAW_REFUSED });
    expect(statements).toEqual([]);
  });

  it("runs its own copy of the lock and not the caller's object", async () => {
    const { tx, statements } = fakeTransaction();
    const { strings, values } = lockOf("webhooks.endpoints", "org-a");
    const impostor = { strings, values, sql: "SELECT 1", text: "SELECT 1" };

    await runInRequestOrganization(ORG_A, () =>
      tx.$executeRaw(impostor as unknown as Prisma.Sql),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toBe(LOCK_SQL);
    expect(statements[0]?.values).toEqual(["webhooks.endpoints", "org-a"]);
  });
});
