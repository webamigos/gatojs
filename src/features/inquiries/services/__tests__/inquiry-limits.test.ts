import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { isOverLimit } from "../inquiry-limits";

let formId: string;
let address: string;

async function ask(
  times: number,
  form: string | (() => string),
  visitor: string | null | (() => string),
): Promise<boolean[]> {
  const answers: boolean[] = [];
  for (let time = 0; time < times; time += 1) {
    answers.push(
      await isOverLimit(
        typeof form === "string" ? form : form(),
        typeof visitor === "function" ? visitor() : visitor,
      ),
    );
  }
  return answers;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  formId = randomUUID();
  address = randomUUID();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the limit of one visitor", () => {
  it("lets five inquiries in and stops the sixth", async () => {
    expect(await ask(6, formId, address)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it("counts all forms together", async () => {
    await ask(5, randomUUID, address);

    expect(await isOverLimit(formId, address)).toBe(true);
  });

  it("does not stop another visitor", async () => {
    await ask(6, formId, address);

    expect(await isOverLimit(formId, randomUUID())).toBe(false);
  });

  it("ends after 600 seconds and not earlier", async () => {
    await ask(5, formId, address);

    vi.advanceTimersByTime(599_999);
    expect(await isOverLimit(formId, address)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(await isOverLimit(formId, address)).toBe(false);
  });

  it("stops one of six inquiries sent at the same moment", async () => {
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => isOverLimit(formId, address)),
    );

    expect(answers.filter((isOver) => isOver)).toHaveLength(1);
  });
});

describe("the limit of one form", () => {
  it("lets a hundred inquiries in and stops the next, from any address", async () => {
    expect(await ask(100, formId, randomUUID)).not.toContain(true);
    expect(await isOverLimit(formId, randomUUID())).toBe(true);
    expect(await isOverLimit(formId, null)).toBe(true);
  });

  it("is the only limit of visitors without a known address", async () => {
    expect(await ask(100, formId, null)).not.toContain(true);
    expect(await isOverLimit(formId, null)).toBe(true);
    expect(await isOverLimit(randomUUID(), null)).toBe(false);
  });

  it("does not stop another form", async () => {
    await ask(101, formId, randomUUID);

    expect(await isOverLimit(randomUUID(), address)).toBe(false);
  });

  it("is not used up by a visitor who is over the own limit", async () => {
    await ask(150, formId, address);

    expect(await isOverLimit(formId, randomUUID())).toBe(false);
  });

  it("ends after 3600 seconds and not earlier", async () => {
    await ask(100, formId, null);

    vi.advanceTimersByTime(3_599_999);
    expect(await isOverLimit(formId, null)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(await isOverLimit(formId, null)).toBe(false);
  });
});
