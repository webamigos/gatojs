import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("indexes of the audit log table", () => {
  it("has one that starts with the user, for the deletion of a user", async () => {
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'audit_logs'`;

    expect(
      indexes.filter(({ indexdef }) => /\(user_id[,)]/.test(indexdef)),
    ).toHaveLength(1);
  });
});
