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
  const guarded = (operation: string, args: unknown, statement: Prisma.Sql) =>
    lazily(() =>
      guardRawQuery(operation, args, async () => {
        statements.push(statement);
        return respond(statement);
      }),
    );
  const tagged =
    (operation: string) =>
    (query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
      const statement =
        query instanceof Prisma.Sql
          ? query
          : Prisma.sql(query, ...(values as string[]));
      return guarded(operation, statement, statement);
    };
  const unsafe =
    (operation: string) =>
    (query: string, ...values: unknown[]) =>
      guarded(operation, [query, ...values], Prisma.raw(query));
  const tx = {
    $executeRaw: tagged("$executeRaw"),
    $queryRaw: tagged("$queryRaw"),
    $executeRawUnsafe: unsafe("$executeRawUnsafe"),
    $queryRawUnsafe: unsafe("$queryRawUnsafe"),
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
      "runForOrganization",
      "runInOrganizationScope",
      "runInRequestOrganization",
      "withoutTenantScope",
    ]);
  });
});

describe("the statement that the raw SQL guard passes on", () => {
  const LOCK_TEXT = "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))";

  function lockOf(organizationId: string): Prisma.Sql {
    return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${"webhooks.send"}), hashtext(${organizationId}))`;
  }

  async function passedOn(args: unknown): Promise<unknown[]> {
    const received: unknown[] = [];
    await runInOrganizationScope("org-a", () =>
      guardRawQuery("$executeRaw", args, async (statement) => {
        received.push(statement);
        return 1;
      }),
    );
    return received;
  }

  function impostor(): unknown {
    const { strings, values } = lockOf("org-a");
    return { strings, values, text: "SELECT 1", sql: "SELECT 1" };
  }

  function redefinedText(): unknown {
    return Object.defineProperty(lockOf("org-a"), "text", {
      value: "SELECT 1",
    });
  }

  it.each([
    ["a plain object with its own text", impostor],
    ["a statement whose text was redefined", redefinedText],
    ["the exact statement", () => lockOf("org-a")],
  ])("is the lock built by the guard for %s", async (_label, build) => {
    const args = build();

    const received = await passedOn(args);

    expect(received).toHaveLength(1);
    expect(received[0]).not.toBe(args);
    expect(received[0]).toBeInstanceOf(Prisma.Sql);
    const statement = received[0] as Prisma.Sql;
    expect(statement.text).toBe(LOCK_TEXT);
    expect(statement.sql).toBe(
      "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))",
    );
    expect(statement.values).toEqual(["webhooks.send", "org-a"]);
  });

  it("does not follow a caller that changes its values after the check", async () => {
    const args = lockOf("org-a");
    const received: unknown[][] = [];

    await runInOrganizationScope("org-a", () =>
      guardRawQuery("$executeRaw", args, async (statement) => {
        args.values[1] = "org-b";
        received.push([...(statement as Prisma.Sql).values]);
        return 1;
      }),
    );

    expect(received).toEqual([["webhooks.send", "org-a"]]);
  });

  it("is the caller's own outside a job", async () => {
    const statement = Prisma.sql`SELECT 1`;
    const received: unknown[] = [];

    await guardRawQuery("$executeRaw", statement, async (args) => {
      received.push(args);
      return 1;
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(statement);
  });
});

describe("raw SQL guard on near misses of the lock statement", () => {
  type FakeTransaction = ReturnType<typeof fakeTransaction>["tx"];

  const NAME = "webhooks.send";

  function exactStatement(): Prisma.Sql {
    return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"}))`;
  }

  function withExtraValue(): Prisma.Sql {
    const statement = exactStatement();
    statement.values.push("org-b");
    return statement;
  }

  async function runInJob(run: (tx: FakeTransaction) => Promise<number>) {
    const { tx, statements } = fakeTransaction();
    const outcome = await runInOrganizationScope("org-a", async () => {
      try {
        return await run(tx);
      } catch (error) {
        return error;
      }
    });
    return { outcome, statements };
  }

  it("lets the exact statement through $executeRaw", async () => {
    const { outcome, statements } = await runInJob((tx) =>
      tx.$executeRaw(exactStatement()),
    );

    expect(outcome).toBe(1);
    expect(statements).toHaveLength(1);
  });

  it.each([
    {
      nearMiss: "an extra space",
      statement: Prisma.sql`SELECT  pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"}))`,
    },
    {
      nearMiss: "a trailing space",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"})) `,
    },
    {
      nearMiss: "a second statement at the end",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"})); SELECT 1`,
    },
    {
      nearMiss: "pg_try_advisory_xact_lock",
      statement: Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"}))`,
    },
    {
      nearMiss: "a cast between the values",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}::text), hashtext(${"org-a"}))`,
    },
    {
      nearMiss: "the name and the organization swapped",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${"org-a"}), hashtext(${NAME}))`,
    },
    {
      nearMiss: "another organization",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-b"}))`,
    },
    {
      nearMiss: "a third placeholder and value",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${"org-a"}), ${"org-b"})`,
    },
    {
      nearMiss: "a third value behind the exact text",
      statement: withExtraValue(),
    },
    {
      nearMiss: "a number as the name",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${5}), hashtext(${"org-a"}))`,
    },
    {
      nearMiss: "null as the name",
      statement: Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${null}), hashtext(${"org-a"}))`,
    },
  ])("refuses $nearMiss and runs no SQL", async ({ statement }) => {
    const { outcome, statements } = await runInJob((tx) =>
      tx.$executeRaw(statement),
    );

    expect(outcome).toMatchObject({
      name: "TenantScopeError",
      operation: "$executeRaw",
      message: "$executeRaw is not allowed in an organization job",
    });
    expect(statements).toEqual([]);
  });

  it("refuses the exact statement through $queryRaw and runs no SQL", async () => {
    const { outcome, statements } = await runInJob((tx) =>
      tx.$queryRaw(exactStatement()),
    );

    expect(outcome).toMatchObject({
      name: "TenantScopeError",
      operation: "$queryRaw",
      message: "$queryRaw is not allowed in an organization job",
    });
    expect(statements).toEqual([]);
  });

  it.each([
    {
      operation: "$executeRawUnsafe" as const,
      message: "$executeRawUnsafe is not allowed in an organization job",
    },
    {
      operation: "$queryRawUnsafe" as const,
      message: "$queryRawUnsafe is not allowed in an organization job",
    },
  ])(
    "refuses the lock text through $operation and runs no SQL",
    async ({ operation, message }) => {
      const { outcome, statements } = await runInJob((tx) =>
        tx[operation](
          "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
          NAME,
          "org-a",
        ),
      );

      expect(outcome).toMatchObject({
        name: "TenantScopeError",
        operation,
        message,
      });
      expect(statements).toEqual([]);
    },
  );

  it.each(["$executeRawUnsafe", "$queryRawUnsafe"])(
    "refuses the exact statement object when the operation is %s",
    async (operation) => {
      let reachedDatabase = false;

      await runInOrganizationScope("org-a", async () => {
        await expect(
          guardRawQuery(operation, exactStatement(), async () => {
            reachedDatabase = true;
            return 1;
          }),
        ).rejects.toMatchObject({ name: "TenantScopeError", operation });
      });

      expect(reachedDatabase).toBe(false);
    },
  );
});
