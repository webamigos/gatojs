import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("indexes of the sessions table", () => {
  it.each(["(user_id)", "(impersonated_by)"])(
    "has one on %s",
    async (columns) => {
      const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'sessions'`;

      expect(
        indexes.filter(({ indexdef }) => indexdef.endsWith(` ${columns}`)),
      ).toHaveLength(1);
    },
  );
});
