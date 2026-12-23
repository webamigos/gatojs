import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSharedLimiter } from "../shared-limiter";

const PREFIX = "gato:rate-limit:acme:";
const RULE = { windowSeconds: 60, max: 3 };
const realSetImmediate = globalThis.setImmediate;

const evalMock = vi.fn();
const onError = vi.fn();
const unhandledRejections: unknown[] = [];

function recordUnhandled(reason: unknown) {
  unhandledRejections.push(reason);
}

function realEventLoopTurn() {
  return new Promise<void>((resolve) => {
    realSetImmediate(() => resolve());
  });
}

function never() {
  return new Promise<never>(() => undefined);
}

function answerAfter(ms: number, reply: unknown) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(reply), ms);
  });
}

function clientAfter(ms: number) {
  return new Promise<{ eval: typeof evalMock }>((resolve) => {
    setTimeout(() => resolve({ eval: evalMock }), ms);
  });
}

function rejectAfter(ms: number, message: string) {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(message)), ms);
  });
}

function limiterWith(
  options: Partial<Parameters<typeof createSharedLimiter>[0]> = {},
) {
  return createSharedLimiter({
    getClient: async () => ({ eval: evalMock }),
    prefix: PREFIX,
    onError,
    ...options,
  });
}

beforeEach(() => {
  evalMock.mockReset();
  onError.mockReset();
  unhandledRejections.length = 0;
  process.on("unhandledRejection", recordUnhandled);
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  vi.useRealTimers();
});

describe("createSharedLimiter with a working Redis", () => {
  it("answers from Redis under the given prefix", async () => {
    evalMock.mockResolvedValue([4, 26_500]);

    const result = await limiterWith().consume("a", RULE);

    expect(result).toEqual({ allowed: false, remaining: 0, resetSeconds: 27 });
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "gato:rate-limit:acme:a",
      "60000",
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("uses an answer that comes 1 ms before the wait ends, and reports nothing later", async () => {
    evalMock.mockReturnValue(answerAfter(99, [2, 60_000]));
    const settled = vi.fn();

    void limiterWith({ waitMs: 100 }).consume("a", RULE).then(settled);
    await vi.advanceTimersByTimeAsync(99);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await realEventLoopTurn();
    expect(onError).not.toHaveBeenCalled();
    expect(unhandledRejections).toEqual([]);
  });

  it("waits for a slow answer when waitMs is missing", async () => {
    evalMock.mockReturnValue(answerAfter(30_000, [2, 30_000]));
    const settled = vi.fn();

    void limiterWith().consume("a", RULE).then(settled);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 1,
      resetSeconds: 30,
    });
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("createSharedLimiter without Redis", () => {
  it("counts in memory and reports no error when there is no client", async () => {
    const limiter = limiterWith({
      getClient: async () => null,
      waitMs: 100,
      pauseMs: 5_000,
    });

    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: false,
      remaining: 0,
      resetSeconds: 60,
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it("gives the memory the clock it was given", async () => {
    let now = 0;
    const limiter = limiterWith({
      getClient: async () => null,
      now: () => now,
    });
    await limiter.consume("a", RULE);

    now = 33_000;

    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 27,
    });
  });

  it("does not pause after a missing client", async () => {
    const getClient = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ eval: evalMock });
    evalMock.mockResolvedValue([1, 60_000]);
    const limiter = limiterWith({ getClient, pauseMs: 5_000 });

    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);

    expect(evalMock).toHaveBeenCalledTimes(1);
  });
});

describe("createSharedLimiter when Redis fails", () => {
  it("keeps limiting in memory over repeated failures and reports each one", async () => {
    const error = new Error("ECONNREFUSED");
    evalMock.mockRejectedValue(error);
    const limiter = limiterWith();

    const results = [
      await limiter.consume("a", RULE),
      await limiter.consume("a", RULE),
      await limiter.consume("a", RULE),
      await limiter.consume("a", RULE),
    ];

    expect(results).toEqual([
      { allowed: true, remaining: 2, resetSeconds: 60 },
      { allowed: true, remaining: 1, resetSeconds: 60 },
      { allowed: true, remaining: 0, resetSeconds: 60 },
      { allowed: false, remaining: 0, resetSeconds: 60 },
    ]);
    expect(evalMock).toHaveBeenCalledTimes(4);
    expect(onError).toHaveBeenCalledTimes(4);
    expect(onError).toHaveBeenLastCalledWith(error);
  });

  it("keeps keys apart in memory", async () => {
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const limiter = limiterWith();
    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);

    expect(await limiter.consume("b", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
  });

  it("peeks in memory without counting", async () => {
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const limiter = limiterWith();
    await limiter.consume("a", RULE);

    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(await limiter.peek("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError).toHaveBeenCalledTimes(3);
  });

  it("falls back and reports the error when the client cannot be created", async () => {
    const error = new Error("boom");
    const limiter = limiterWith({
      getClient: () => Promise.reject(error),
    });

    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("keeps one memory when the client goes from failing to missing", async () => {
    const getClient = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(null);
    const limiter = limiterWith({ getClient });
    await limiter.consume("a", RULE);

    expect(await limiter.consume("a", RULE)).toMatchObject({ remaining: 1 });
  });

  it.each([
    ["consume", "OK"],
    ["consume", [1]],
    ["peek", "OK"],
    ["peek", [1]],
  ] as const)(
    "%s treats the reply %j as one failure and answers from memory",
    async (method, reply) => {
      evalMock.mockResolvedValue(reply);
      const limiter = limiterWith({ waitMs: 100, pauseMs: 5_000 });

      const result = await limiter[method]("a", RULE);

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(method === "consume" ? 2 : 3);
      expect(result.resetSeconds).toBe(60);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    },
  );
});

describe("createSharedLimiter waitMs", () => {
  it("answers from memory after 100 ms, not earlier, when the client never answers", async () => {
    evalMock.mockReturnValue(never());
    const settled = vi.fn();

    void limiterWith({ waitMs: 100 }).consume("a", RULE).then(settled);
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      new Error("Redis did not answer in 100 ms"),
    );
  });

  it("limits a peek the same way and names its own wait", async () => {
    evalMock.mockReturnValue(never());
    const settled = vi.fn();

    void limiterWith({ waitMs: 40 }).peek("a", RULE).then(settled);
    await vi.advanceTimersByTimeAsync(40);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 3,
      resetSeconds: 60,
    });
    expect(onError).toHaveBeenCalledWith(
      new Error("Redis did not answer in 40 ms"),
    );
  });

  it("gives a client that is never ready 2,000 ms, then answers from memory", async () => {
    const settled = vi.fn();

    void limiterWith({ getClient: never, waitMs: 100 })
      .consume("a", RULE)
      .then(settled);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError.mock.calls).toEqual([
      [new Error("The Redis client was not ready in 2000 ms")],
    ]);
  });

  it("leaves no timer when Redis answers in time", async () => {
    evalMock.mockResolvedValue([2, 60_000]);

    await limiterWith({ waitMs: 100 }).consume("a", RULE);

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([300, 1_999])(
    "does not count the %i ms that the client needs to get ready",
    async (readyAfterMs) => {
      evalMock.mockResolvedValue([2, 60_000]);
      const settled = vi.fn();

      void limiterWith({
        getClient: () => clientAfter(readyAfterMs),
        waitMs: 100,
      })
        .consume("a", RULE)
        .then(settled);
      await vi.advanceTimersByTimeAsync(readyAfterMs);

      expect(settled).toHaveBeenCalledWith({
        allowed: true,
        remaining: 1,
        resetSeconds: 60,
      });
      await vi.advanceTimersByTimeAsync(5_000);
      await realEventLoopTurn();
      expect(onError).not.toHaveBeenCalled();
      expect(unhandledRejections).toEqual([]);
    },
  );

  it("gives the answer its own 100 ms after a client that was ready at 300 ms", async () => {
    evalMock.mockReturnValue(never());
    const settled = vi.fn();

    void limiterWith({ getClient: () => clientAfter(300), waitMs: 100 })
      .consume("a", RULE)
      .then(settled);
    await vi.advanceTimersByTimeAsync(399);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError.mock.calls).toEqual([
      [new Error("Redis did not answer in 100 ms")],
    ]);
  });

  it("counts in memory without an error when it learns after 300 ms that there is no Redis", async () => {
    const settled = vi.fn();

    void limiterWith({
      getClient: () =>
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), 300);
        }),
      waitMs: 100,
    })
      .consume("a", RULE)
      .then(settled);
    await vi.advanceTimersByTimeAsync(300);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it("catches a client that fails after the 2,000 ms and reports nothing more", async () => {
    void limiterWith({
      getClient: () =>
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error("late")), 3_000);
        }),
      waitMs: 100,
    }).consume("a", RULE);
    await vi.advanceTimersByTimeAsync(3_000);
    await realEventLoopTurn();

    expect(unhandledRejections).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("waits 10 seconds for a client when waitMs is missing", async () => {
    evalMock.mockResolvedValue([2, 60_000]);
    const settled = vi.fn();

    void limiterWith({ getClient: () => clientAfter(10_000) })
      .consume("a", RULE)
      .then(settled);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it("catches a rejection that comes at 2,000 ms and reports nothing more", async () => {
    evalMock.mockReturnValue(rejectAfter(2_000, "Command timed out"));

    void limiterWith({ waitMs: 100 }).consume("a", RULE);
    await vi.advanceTimersByTimeAsync(2_000);
    await realEventLoopTurn();

    expect(unhandledRejections).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      new Error("Redis did not answer in 100 ms"),
    );
  });

  it("ignores an answer that comes after the wait", async () => {
    evalMock.mockReturnValue(answerAfter(101, [4, 60_000]));
    const settled = vi.fn();

    void limiterWith({ waitMs: 100 }).consume("a", RULE).then(settled);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
  });

  it("waits for the client with a timer that does not keep the process alive", async () => {
    vi.useRealTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    void limiterWith({ getClient: never, waitMs: 100 }).consume("a", RULE);
    await realEventLoopTurn();
    const timers = setTimeoutSpy.mock.calls.flatMap(([, delay], index) =>
      delay === 2_000
        ? [setTimeoutSpy.mock.results[index]?.value as NodeJS.Timeout]
        : [],
    );
    setTimeoutSpy.mockRestore();

    expect(timers.map((timer) => timer.hasRef())).toEqual([false]);
    timers.forEach((timer) => clearTimeout(timer));
  });

  it("waits with a timer that does not keep the process alive", async () => {
    vi.useRealTimers();
    evalMock.mockReturnValue(never());
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

    try {
      const pending = limiterWith({ waitMs: 100 }).consume("a", RULE);
      await vi.waitFor(() =>
        expect(
          setTimeoutSpy.mock.calls.filter(([, delay]) => delay === 100),
        ).toHaveLength(1),
      );
      const index = setTimeoutSpy.mock.calls.findIndex(
        ([, delay]) => delay === 100,
      );
      const timer = setTimeoutSpy.mock.results[index]?.value as NodeJS.Timeout;

      expect(timer.hasRef()).toBe(false);
      await pending;
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });
});

describe("createSharedLimiter pauseMs", () => {
  it("leaves the client alone for 4,999 ms after a timeout and asks it again at 5,000 ms", async () => {
    evalMock.mockReturnValueOnce(never()).mockResolvedValue([1, 60_000]);
    const limiter = limiterWith({ waitMs: 100, pauseMs: 5_000 });
    void limiter.consume("a", RULE);
    await vi.advanceTimersByTimeAsync(100);
    expect(evalMock).toHaveBeenCalledTimes(1);

    expect(await limiter.consume("a", RULE)).toMatchObject({ remaining: 1 });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(await limiter.consume("a", RULE)).toMatchObject({ remaining: 0 });
    expect(await limiter.peek("a", RULE)).toMatchObject({ allowed: false });
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await limiter.consume("a", RULE)).toEqual({
      allowed: true,
      remaining: 2,
      resetSeconds: 60,
    });
    expect(evalMock).toHaveBeenCalledTimes(2);
  });

  it("measures the pause with the given clock", async () => {
    let now = 0;
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const limiter = limiterWith({ pauseMs: 5_000, now: () => now });

    await limiter.consume("a", RULE);
    now = 4_999;
    await limiter.consume("a", RULE);
    expect(evalMock).toHaveBeenCalledTimes(1);
    now = 5_000;
    await limiter.consume("a", RULE);

    expect(evalMock).toHaveBeenCalledTimes(2);
  });

  it("pauses again after the next failure", async () => {
    let now = 0;
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const limiter = limiterWith({ pauseMs: 5_000, now: () => now });

    await limiter.consume("a", RULE);
    now = 5_000;
    await limiter.consume("a", RULE);
    now = 9_999;
    await limiter.consume("a", RULE);

    expect(evalMock).toHaveBeenCalledTimes(2);
  });

  it("is not made longer by a late rejection", async () => {
    evalMock
      .mockReturnValueOnce(rejectAfter(2_000, "Command timed out"))
      .mockResolvedValue([1, 60_000]);
    const limiter = limiterWith({ waitMs: 100, pauseMs: 5_000 });

    void limiter.consume("a", RULE);
    await vi.advanceTimersByTimeAsync(5_100);
    await limiter.consume("a", RULE);

    expect(evalMock).toHaveBeenCalledTimes(2);
  });

  it("does not exist when pauseMs is missing", async () => {
    evalMock
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValue([1, 60_000]);
    const limiter = limiterWith({ waitMs: 100 });

    await limiter.consume("a", RULE);
    await limiter.consume("a", RULE);

    expect(evalMock).toHaveBeenCalledTimes(2);
  });
});
