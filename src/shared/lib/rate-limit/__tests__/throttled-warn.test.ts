import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/lib/logger";
import { createThrottledWarn } from "../throttled-warn";

vi.mock("@/shared/lib/logger", () => ({ logger: { warn: vi.fn() } }));

const MESSAGE = "[RATE LIMIT] Redis failed, counting in this process";

describe("createThrottledWarn", () => {
  beforeEach(() => {
    vi.mocked(logger.warn).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("logs the first error with the message and the error text", () => {
    const warn = createThrottledWarn(MESSAGE, () => 1_000_000);

    warn(new Error("ECONNREFUSED"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(MESSAGE, {
      error: "ECONNREFUSED",
    });
  });

  it("logs the message it was created with", () => {
    createThrottledWarn("another text", () => 0)(new Error("x"));

    expect(logger.warn).toHaveBeenCalledWith("another text", { error: "x" });
  });

  it("logs a plain string error as that string", () => {
    const warn = createThrottledWarn(MESSAGE, () => 1_000_000);

    warn("boom");

    expect(logger.warn).toHaveBeenCalledWith(MESSAGE, { error: "boom" });
  });

  it("stays silent for a second error within 60 000 ms", () => {
    let now = 5_000;
    const warn = createThrottledWarn(MESSAGE, () => now);
    warn(new Error("first"));

    now += 59_999;
    warn(new Error("second"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("logs again at exactly 60 000 ms", () => {
    let now = 5_000;
    const warn = createThrottledWarn(MESSAGE, () => now);
    warn(new Error("first"));

    now += 60_000;
    warn(new Error("second"));

    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenLastCalledWith(MESSAGE, { error: "second" });
  });

  it("measures the interval from the last logged warning, not the last call", () => {
    let now = 0;
    const warn = createThrottledWarn(MESSAGE, () => now);
    warn(new Error("a"));
    now = 30_000;
    warn(new Error("b"));
    now = 60_000;
    warn(new Error("c"));

    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it("logs the very first error even when the clock reads 0", () => {
    const warn = createThrottledWarn(MESSAGE, () => 0);

    warn(new Error("first"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("uses the system clock when none is given", () => {
    vi.useFakeTimers({ now: 5_000 });
    const warn = createThrottledWarn(MESSAGE);

    warn(new Error("first"));
    vi.setSystemTime(64_999);
    warn(new Error("second"));
    expect(logger.warn).toHaveBeenCalledTimes(1);
    vi.setSystemTime(65_000);
    warn(new Error("third"));

    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});
