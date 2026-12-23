import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createMany, deleteMany } = vi.hoisted(() => ({
  createMany: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { verification: { createMany, deleteMany } },
}));

import { logger } from "@/shared/lib/logger";
import { runAsOnlyAttempt } from "../two-factor-attempt";

const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const RELEASE_ERROR = new Error("connection lost");

function takenToken(): string {
  const [{ data }] = createMany.mock.calls[0] as [
    { data: [{ value: string }] },
  ];
  return data[0].value;
}

beforeEach(() => {
  vi.restoreAllMocks();
  createMany.mockReset().mockResolvedValue({ count: 1 });
  deleteMany
    .mockReset()
    .mockResolvedValueOnce({ count: 0 })
    .mockRejectedValueOnce(RELEASE_ERROR);
});

describe("an attempt that cannot be released", () => {
  function silencedErrors() {
    return vi.spyOn(logger, "error").mockImplementation(() => undefined);
  }

  it("still answers its result, and the failure is logged with the user and without the attempt's token", async () => {
    const logged = silencedErrors();

    expect(await runAsOnlyAttempt(USER_ID, async () => "signed in")).toBe(
      "signed in",
    );

    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { userId: USER_ID, error: RELEASE_ERROR },
      ],
    ]);
    expect(takenToken()).toMatch(/^[0-9a-f-]{36}$/);
    expect(inspect(logged.mock.calls, { depth: null })).not.toContain(
      takenToken(),
    );
  });

  it("still passes on the error of the attempt itself", async () => {
    silencedErrors();
    const wrongCode = new Error("wrong code");

    await expect(
      runAsOnlyAttempt(USER_ID, async () => {
        throw wrongCode;
      }),
    ).rejects.toBe(wrongCode);
  });
});
