import { describe, expect, it, vi } from "vitest";

const { touchedModels } = vi.hoisted(() => ({
  touchedModels: [] as string[],
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, model) => {
        touchedModels.push(String(model));
        throw new Error("The database was asked");
      },
    },
  ),
}));

import { hasJoinedByInvitation } from "../get-joined-invitation-query";

const ID = "11111111-1111-4111-8111-111111111111";

describe("hasJoinedByInvitation with a malformed link value", () => {
  it.each([
    "",
    "inv-1",
    "../x",
    "%",
    `${ID}_`,
    `${ID}_short`,
    `${ID}x`,
    ` ${ID}`,
    "11111111-1111-4111-8111-11111111111",
  ])("answers false for %j without a query", async (linkValue) => {
    touchedModels.length = 0;

    await expect(
      hasJoinedByInvitation({
        linkValue,
        userId: "22222222-2222-4222-8222-222222222222",
        email: "invitee@example.com",
      }),
    ).resolves.toBe(false);
    expect(touchedModels).toEqual([]);
  });
});
