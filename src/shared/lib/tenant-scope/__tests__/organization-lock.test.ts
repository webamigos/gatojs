import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import * as tenantScope from "@/shared/lib/tenant-scope";
import { lockForOrganization } from "../organization-lock";
import {
  currentOrganizationScope,
  runInOrganizationScope,
} from "../organization-scope";
import { guardRawQuery, withoutTenantScope } from "../tenant-scope-extension";

const REFUSED =
  "lockForOrganization cannot lock another organization inside an organization job";
const RAW_REFUSED = "$executeRaw is not allowed in an organization job";

type RunStatement = (statement: Prisma.Sql) => Promise<number>;

// WHY: a Prisma query runs only when it is awaited, so the fake does the same; a helper that
// returns the query without awaiting it inside its permission would pass with an eager fake.
function lazily(run: () => Promise<number>): Promise<number> {
  const thenable = {
    then: (
      onDone: (value: number) => unknown,
      onError: (error: unknown) => unknown,
    ) => run().then(onDone, onError),
  };
  return thenable as unknown as Promise<number>;
}

function fakeTransaction(respond: RunStatement = async () => 1) {
  const statements: Prisma.Sql[] = [];
  const tx = {
    $executeRaw: (
      query: TemplateStringsArray | Prisma.Sql,
      ...values: unknown[]
    ) => {
      const statement =
        query instanceof Prisma.Sql
          ? query
          : Prisma.sql(query, ...(values as string[]));
      return lazily(() =>
        guardRawQuery("$executeRaw", statement, async () => {
          statements.push(statement);
          return respond(statement);
        }),
      );
    },
  };
  return { tx, statements };
}

describe("lockForOrganization", () => {
  it("takes one advisory lock for the name and the organization inside its job", async () => {
    const { tx, statements } = fakeTransaction();

    await runInOrganizationScope("org-a", () =>
      lockForOrganization(tx, "org-a", "webhooks.send"),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toBe(
      "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))",
    );
    expect(statements[0]?.values).toEqual(["webhooks.send", "org-a"]);
  });

  it("takes the same lock outside a job", async () => {
    const { tx, statements } = fakeTransaction();

    await lockForOrganization(tx, "org-b", "exports.run");

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toBe(
      "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))",
    );
    expect(statements[0]?.values).toEqual(["exports.run", "org-b"]);
    expect(currentOrganizationScope()).toBeUndefined();
  });

  it("refuses another organization inside a job and runs no SQL", async () => {
    const { tx, statements } = fakeTransaction();

    await runInOrganizationScope("org-a", async () => {
      await expect(
        (async () => lockForOrganization(tx, "org-b", "webhooks.send"))(),
      ).rejects.toThrow(REFUSED);
    });

    expect(statements).toEqual([]);
  });

  it("leaves raw SQL refused in the job after the lock", async () => {
    const { tx, statements } = fakeTransaction();

    await runInOrganizationScope("org-a", async () => {
      await lockForOrganization(tx, "org-a", "webhooks.send");

      expect(currentOrganizationScope()).toBe("org-a");
      await expect(
        (async () => await tx.$executeRaw`SELECT 1`)(),
      ).rejects.toThrow(RAW_REFUSED);
      await expect(
        withoutTenantScope("test: leave the job", async () => 1),
      ).rejects.toThrow(
        "withoutTenantScope is not allowed in an organization job",
      );
    });

    expect(statements).toHaveLength(1);
  });

  it("leaves raw SQL refused in the job while the lock is awaited", async () => {
    let grant = (): void => undefined;
    const granted = new Promise<number>((resolve) => {
      grant = () => resolve(1);
    });
    const { tx, statements } = fakeTransaction(() => granted);

    await runInOrganizationScope("org-a", async () => {
      const locking = lockForOrganization(tx, "org-a", "webhooks.send");

      await expect(
        (async () => await tx.$executeRaw`SELECT 1`)(),
      ).rejects.toThrow(RAW_REFUSED);
      grant();
      await locking;
    });

    expect(statements).toHaveLength(1);
  });

  it("passes a database error on and leaves raw SQL refused", async () => {
    const { tx } = fakeTransaction(async () => {
      throw new Error("connection lost");
    });

    await runInOrganizationScope("org-a", async () => {
      await expect(
        lockForOrganization(tx, "org-a", "webhooks.send"),
      ).rejects.toThrow("connection lost");

      expect(currentOrganizationScope()).toBe("org-a");
      await expect(
        (async () => await tx.$executeRaw`SELECT 1`)(),
      ).rejects.toThrow(RAW_REFUSED);
    });
  });

  it("is the only new way through the guard that the index exports", () => {
    expect(Object.keys(tenantScope).sort()).toEqual([
      "TenantScopeError",
      "currentOrganizationScope",
      "isTenantScoped",
      "lockForOrganization",
      "runInOrganizationScope",
      "withoutTenantScope",
    ]);
  });
});
