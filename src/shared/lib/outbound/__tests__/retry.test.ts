import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  retryDelayMs,
  STANDARD_RETRY_SCHEDULE_MS,
} from "@/shared/lib/outbound/retry";

const middle = () => 0.5;

describe("STANDARD_RETRY_SCHEDULE_MS", () => {
  it("is the Standard Webhooks example schedule", () => {
    expect(STANDARD_RETRY_SCHEDULE_MS).toEqual([
      5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 50_400_000,
      72_000_000, 86_400_000,
    ]);
  });
});

describe("retryDelayMs", () => {
  it.each([
    [1, 5_000],
    [2, 300_000],
    [3, 1_800_000],
    [4, 7_200_000],
    [5, 18_000_000],
    [6, 36_000_000],
    [7, 50_400_000],
    [8, 72_000_000],
    [9, 86_400_000],
  ])("after failed attempt %i waits %i ms", (attempt, delay) => {
    expect(retryDelayMs({ attempt, random: middle })).toBe(delay);
  });

  it.each([10, 11])("gives up after failed attempt %i", (attempt) => {
    expect(retryDelayMs({ attempt })).toBeNull();
  });

  describe("jitter", () => {
    it.each([
      [1, 0, 4_500],
      [1, 1, 5_500],
      [2, 0, 270_000],
      [2, 1, 330_000],
      [9, 0, 77_760_000],
      [9, 1, 95_040_000],
    ])("attempt %i with random %i waits %i ms", (attempt, random, delay) => {
      expect(retryDelayMs({ attempt, random: () => random })).toBe(delay);
    });

    test.prop([fc.double({ min: 0, max: 1, noNaN: true })])(
      "stays within 10 % of the scheduled delay",
      (random) => {
        const delay = retryDelayMs({ attempt: 1, random: () => random });

        expect(delay).toBeGreaterThanOrEqual(4_500);
        expect(delay).toBeLessThanOrEqual(5_500);
      },
    );

    it("varies between calls within 10 % when random is not given", () => {
      const delays = Array.from({ length: 50 }, () =>
        retryDelayMs({ attempt: 9 }),
      );

      expect(new Set(delays).size).toBeGreaterThan(1);
      expect(Math.min(...delays.map(Number))).toBeGreaterThanOrEqual(
        77_760_000,
      );
      expect(Math.max(...delays.map(Number))).toBeLessThanOrEqual(95_040_000);
    });
  });

  describe("Retry-After", () => {
    it.each([
      ["replaces a shorter delay", 1, 120, 120_000],
      ["is ignored when shorter than the delay", 1, 2, 5_000],
      ["is ignored when zero", 1, 0, 5_000],
      ["is ignored one second below the delay", 2, 299, 300_000],
      ["replaces the delay one second above it", 2, 301, 301_000],
      ["is used in full one second below the cap", 1, 86_399, 86_399_000],
      ["is used in full at the cap", 1, 86_400, 86_400_000],
      ["is capped one second above the cap", 1, 86_401, 86_400_000],
      ["is capped at 24 hours", 1, 200_000, 86_400_000],
    ])("%s (attempt %i, %i s)", (_rule, attempt, retryAfterSeconds, delay) => {
      expect(retryDelayMs({ attempt, retryAfterSeconds, random: middle })).toBe(
        delay,
      );
    });

    it.each([
      ["is not shortened by jitter", 1, 120, 0, 120_000],
      ["is not extended by jitter", 1, 120, 1, 120_000],
      ["replaces a delay that jitter made shorter", 2, 290, 0, 290_000],
      ["is ignored when jitter made the delay longer", 2, 310, 1, 330_000],
    ])(
      "%s (attempt %i, %i s, random %i)",
      (_rule, attempt, retryAfterSeconds, random, delay) => {
        expect(
          retryDelayMs({ attempt, retryAfterSeconds, random: () => random }),
        ).toBe(delay);
      },
    );

    it("is ignored when it is not a number", () => {
      expect(
        retryDelayMs({
          attempt: 1,
          retryAfterSeconds: Number.NaN,
          random: middle,
        }),
      ).toBe(5_000);
    });

    it("does not extend an exhausted schedule", () => {
      expect(
        retryDelayMs({ attempt: 10, retryAfterSeconds: 120, random: middle }),
      ).toBeNull();
    });
  });

  describe("custom schedule", () => {
    it.each([
      [1, 1_000],
      [2, 20_000],
      [3, null],
    ])("after failed attempt %i returns %s", (attempt, delay) => {
      expect(
        retryDelayMs({ attempt, schedule: [1_000, 20_000], random: middle }),
      ).toBe(delay);
    });

    it("applies Retry-After to the custom delay", () => {
      expect(
        retryDelayMs({
          attempt: 1,
          schedule: [1_000],
          retryAfterSeconds: 2,
          random: middle,
        }),
      ).toBe(2_000);
    });

    it("gives up at once when the schedule is empty", () => {
      expect(
        retryDelayMs({ attempt: 1, schedule: [], random: middle }),
      ).toBeNull();
    });
  });
});
