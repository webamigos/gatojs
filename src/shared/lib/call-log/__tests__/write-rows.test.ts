import { beforeEach, describe, expect, it, vi } from "vitest";

const { createMany } = vi.hoisted(() => ({ createMany: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { createMany } },
}));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import type { CallRow } from "../call-record";
import { writeCallRows } from "../write-rows";
import { ORG_A, ORG_B, pendingWork, rowOf, rowsOf } from "./call-log.fixture";

interface Insert {
  data: CallRow[];
  skipDuplicates?: boolean;
}

function inserts(): Insert[] {
  return createMany.mock.calls.map(([args]) => args as Insert);
}

beforeEach(() => {
  createMany.mockReset().mockResolvedValue({ count: 0 });
});

describe("writeCallRows", () => {
  it("writes nothing for no rows", async () => {
    await expect(writeCallRows([])).resolves.toEqual([]);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("uses one insert for each organization, also with mixed rows", async () => {
    const rows = [
      rowOf(1),
      rowOf(2, { organizationId: ORG_B }),
      rowOf(3),
      rowOf(4, { organizationId: ORG_B }),
      rowOf(5),
    ];

    await expect(writeCallRows(rows)).resolves.toEqual([]);
    expect(inserts()).toEqual([
      { data: [rowOf(1), rowOf(3), rowOf(5)], skipDuplicates: true },
      {
        data: [
          rowOf(2, { organizationId: ORG_B }),
          rowOf(4, { organizationId: ORG_B }),
        ],
        skipDuplicates: true,
      },
    ]);
  });

  it("runs each insert in the scope of its own organization, also when it starts in another one", async () => {
    const scopes: unknown[] = [];
    createMany.mockImplementation(async ({ data }: Insert) => {
      scopes.push([data[0]?.organizationId, currentRequestOrganization()]);
      return { count: data.length };
    });

    await expect(
      runInRequestOrganization({ organizationId: ORG_A }, () =>
        writeCallRows([rowOf(1), rowOf(2, { organizationId: ORG_B })]),
      ),
    ).resolves.toEqual([]);
    expect(scopes).toEqual([
      [ORG_A, ORG_A],
      [ORG_B, ORG_B],
    ]);
  });

  it.each([
    [1000, [1000]],
    [1001, [1000, 1]],
    [2500, [1000, 1000, 500]],
  ])("splits %i rows of one organization into %j", async (count, sizes) => {
    await expect(writeCallRows(rowsOf(1, count))).resolves.toEqual([]);

    expect(inserts().map(({ data }) => data.length)).toEqual(sizes);
    expect(inserts().flatMap(({ data }) => data)).toEqual(rowsOf(1, count));
  });

  it("returns only the rows of the organization whose insert failed", async () => {
    createMany.mockImplementation(async ({ data }: Insert) => {
      if (data[0]?.organizationId === ORG_A) {
        throw new Error("foreign key");
      }
      return { count: data.length };
    });

    await expect(
      writeCallRows([rowOf(1), rowOf(2, { organizationId: ORG_B }), rowOf(3)]),
    ).resolves.toEqual([rowOf(1), rowOf(3)]);
    expect(inserts()).toHaveLength(2);
  });

  it("returns only the rows of the part that failed and still writes the next part", async () => {
    createMany.mockRejectedValueOnce(new Error("timeout"));

    await expect(writeCallRows(rowsOf(1, 1001))).resolves.toEqual(
      rowsOf(1, 1000),
    );
    expect(inserts()[1]?.data).toEqual([rowOf(1001)]);
  });

  it("returns the rows when the client throws instead of rejecting", async () => {
    createMany.mockImplementation(() => {
      throw new Error("no client");
    });

    await expect(writeCallRows([rowOf(1)])).resolves.toEqual([rowOf(1)]);
  });

  it.each([
    ["a timeout", new Error("timeout")],
    ["a lost connection", Object.assign(new Error("gone"), { code: "P1001" })],
  ])(
    "never writes or returns a row without its user after %s",
    async (_name, error) => {
      const userId = "0190a000-0000-4000-8000-0000000000d1";
      createMany.mockRejectedValue(error);

      await expect(writeCallRows([rowOf(1, { userId })])).resolves.toEqual([
        rowOf(1, { userId }),
      ]);
      expect(
        inserts().every(({ data }) =>
          data.every((row) => row.userId === userId),
        ),
      ).toBe(true);
    },
  );

  it("uses one connection at a time over organizations and parts", async () => {
    const waiting: (() => void)[] = [];
    let mostOpen = 0;
    createMany.mockImplementation(
      () =>
        new Promise((resolve) => {
          waiting.push(() => resolve({ count: 1 }));
          mostOpen = Math.max(mostOpen, waiting.length);
        }),
    );
    const written = writeCallRows([
      ...rowsOf(1, 1001),
      rowOf(1002, { organizationId: ORG_B }),
    ]);

    await pendingWork();
    waiting.shift()?.();
    await pendingWork();
    waiting.shift()?.();
    await pendingWork();
    waiting.shift()?.();

    await expect(written).resolves.toEqual([]);
    expect(mostOpen).toBe(1);
    expect(createMany).toHaveBeenCalledTimes(3);
  });
});
