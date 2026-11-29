// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loggerError = vi.hoisted(() => vi.fn());

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  coalesceWakes,
  listenForOutbox,
  OUTBOX_POLL_INTERVAL_MS,
  type ListenClient,
} from "../listen";

class FakeListenClient implements ListenClient {
  readonly calls: string[] = [];
  private notificationListeners: Array<(message: { channel: string }) => void> =
    [];
  private errorListeners: Array<(error: Error) => void> = [];

  constructor(private readonly connectError: Error | null = null) {}

  async connect(): Promise<void> {
    this.calls.push("connect");
    if (this.connectError !== null) {
      throw this.connectError;
    }
  }

  async query(sql: string): Promise<unknown> {
    this.calls.push(`query:${sql}`);
    return { rows: [] };
  }

  on(
    event: "notification",
    listener: (message: { channel: string }) => void,
  ): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(
    event: "notification" | "error",
    listener:
      ((message: { channel: string }) => void) | ((error: Error) => void),
  ): unknown {
    if (event === "notification") {
      this.notificationListeners.push(
        listener as (message: { channel: string }) => void,
      );
    } else {
      this.errorListeners.push(listener as (error: Error) => void);
    }
    return this;
  }

  async end(): Promise<void> {
    this.calls.push("end");
  }

  notify(channel: string): void {
    for (const listener of this.notificationListeners) {
      listener({ channel });
    }
  }

  fail(error: Error): void {
    for (const listener of this.errorListeners) {
      listener(error);
    }
  }
}

function clientFactory(failingConnects: readonly number[] = []) {
  const clients: FakeListenClient[] = [];
  return {
    clients,
    createClient(): FakeListenClient {
      const index = clients.length;
      const client = new FakeListenClient(
        failingConnects.includes(index) ? new Error("connect refused") : null,
      );
      clients.push(client);
      return client;
    },
  };
}

function client(
  factory: ReturnType<typeof clientFactory>,
  index: number,
): FakeListenClient {
  const found = factory.clients[index];
  if (found === undefined) {
    throw new Error(`no client ${index}`);
  }
  return found;
}

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
}

function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function controlledRun() {
  const pending: Deferred[] = [];
  let active = 0;
  let maxActive = 0;
  const run = vi.fn(async () => {
    const next = deferred();
    pending.push(next);
    active += 1;
    maxActive = Math.max(maxActive, active);
    try {
      await next.promise;
    } finally {
      active -= 1;
    }
  });
  return {
    run,
    pending,
    maxActive: () => maxActive,
    resolve(index: number) {
      pending[index]?.resolve();
    },
    reject(index: number, error: Error) {
      pending[index]?.reject(error);
    },
  };
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 20; tick += 1) {
    await Promise.resolve();
  }
}

const resolvedWake = () => vi.fn(async () => undefined);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("OUTBOX_POLL_INTERVAL_MS", () => {
  it("is 5000", () => {
    expect(OUTBOX_POLL_INTERVAL_MS).toBe(5000);
  });
});

describe("coalesceWakes", () => {
  it("runs once for a wake when idle", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();

    expect(control.run).toHaveBeenCalledTimes(1);
  });

  it("turns three wakes during a pending run into exactly one follow-up run", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();
    wake();
    wake();
    wake();
    await flush();

    expect(control.run).toHaveBeenCalledTimes(1);

    control.resolve(0);
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);

    control.resolve(1);
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);
    expect(control.maxActive()).toBe(1);
  });

  it("runs again for a wake after the follow-up has settled", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();
    wake();
    control.resolve(0);
    await flush();
    control.resolve(1);
    await flush();
    wake();
    await flush();

    expect(control.run).toHaveBeenCalledTimes(3);
    expect(control.maxActive()).toBe(1);
  });

  it("schedules another follow-up for a wake that arrives during the follow-up", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();
    wake();
    control.resolve(0);
    await flush();
    wake();
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);

    control.resolve(1);
    await flush();

    expect(control.run).toHaveBeenCalledTimes(3);
    expect(control.maxActive()).toBe(1);
  });

  it("does not run without a wake", async () => {
    const control = controlledRun();
    coalesceWakes(control.run);

    await flush();

    expect(control.run).not.toHaveBeenCalled();
  });

  it("logs a rejected run and runs again on the next wake", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();
    control.reject(0, new Error("database down"));
    await flush();

    expect(loggerError).toHaveBeenCalledTimes(1);
    expect(loggerError.mock.calls[0]?.[0]).toBe("outbox relay batch failed");

    wake();
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);
  });

  it("still runs the follow-up when the run before it rejected", async () => {
    const control = controlledRun();
    const wake = coalesceWakes(control.run);

    wake();
    await flush();
    wake();
    control.reject(0, new Error("database down"));
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);
  });

  it("logs a run that throws synchronously and keeps waking", async () => {
    let calls = 0;
    const wake = coalesceWakes(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error("sync failure");
      }
      return Promise.resolve();
    });

    wake();
    await flush();
    wake();
    await flush();

    expect(calls).toBe(2);
    expect(loggerError.mock.calls[0]?.[0]).toBe("outbox relay batch failed");
  });
});

describe("listenForOutbox", () => {
  it("connects and then listens on gato_job_outbox before it resolves", async () => {
    const factory = clientFactory();

    await listenForOutbox({
      createClient: factory.createClient,
      onWake: resolvedWake(),
      pollIntervalMs: 5000,
    });

    expect(factory.clients).toHaveLength(1);
    expect(client(factory, 0).calls).toEqual([
      "connect",
      "query:LISTEN gato_job_outbox",
    ]);
  });

  it("wakes once for a notification on gato_job_outbox", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    client(factory, 0).notify("gato_job_outbox");
    await flush();

    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("does not wake for a notification on another channel", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    client(factory, 0).notify("other_channel");
    client(factory, 0).notify("gato_job_outbox_x");
    await flush();

    expect(onWake).not.toHaveBeenCalled();
  });

  it("wakes on every poll interval", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    await vi.advanceTimersByTimeAsync(4999);
    expect(onWake).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(onWake).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it("polls every 5000 ms when no interval is given", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({ createClient: factory.createClient, onWake });

    await vi.advanceTimersByTimeAsync(4999);
    expect(onWake).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("counts settled notifications and polls together", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 1000,
    });

    client(factory, 0).notify("gato_job_outbox");
    await flush();
    client(factory, 0).notify("gato_job_outbox");
    await flush();
    await vi.advanceTimersByTimeAsync(1000);

    expect(onWake).toHaveBeenCalledTimes(3);
  });

  it("never runs two batches at once when notifications and polls arrive during a batch", async () => {
    const factory = clientFactory();
    const control = controlledRun();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake: control.run,
      pollIntervalMs: 1000,
    });

    client(factory, 0).notify("gato_job_outbox");
    await flush();
    client(factory, 0).notify("gato_job_outbox");
    client(factory, 0).notify("gato_job_outbox");
    await vi.advanceTimersByTimeAsync(3000);

    expect(control.run).toHaveBeenCalledTimes(1);

    control.resolve(0);
    await flush();

    expect(control.run).toHaveBeenCalledTimes(2);
    expect(control.maxActive()).toBe(1);
  });

  it("logs a rejected batch and wakes again on the next notification", async () => {
    const factory = clientFactory();
    let calls = 0;
    const onWake = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("database down");
      }
    });
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 60000,
    });

    client(factory, 0).notify("gato_job_outbox");
    await flush();
    client(factory, 0).notify("gato_job_outbox");
    await flush();

    expect(onWake).toHaveBeenCalledTimes(2);
    expect(loggerError.mock.calls.map(([message]) => message)).toContain(
      "outbox relay batch failed",
    );
  });

  it("logs a client error instead of throwing it", async () => {
    const factory = clientFactory();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake: resolvedWake(),
      pollIntervalMs: 5000,
    });

    expect(() =>
      client(factory, 0).fail(new Error("connection terminated")),
    ).not.toThrow();
    expect(loggerError).toHaveBeenCalledTimes(1);
  });

  it("ends the broken client and reconnects after 1000 ms, listening and waking once", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 600000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await flush();

    expect(client(factory, 0).calls).toContain("end");

    await vi.advanceTimersByTimeAsync(999);

    expect(factory.clients).toHaveLength(1);
    expect(onWake).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(factory.clients).toHaveLength(2);
    expect(client(factory, 1).calls).toEqual([
      "connect",
      "query:LISTEN gato_job_outbox",
    ]);
    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("wakes on notifications from the reconnected client", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 600000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(1000);
    client(factory, 1).notify("gato_job_outbox");
    await flush();

    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it("doubles the reconnect delay after each failed connect, capped at maxMs", async () => {
    const factory = clientFactory([1, 2, 3, 4]);
    await listenForOutbox({
      createClient: factory.createClient,
      onWake: resolvedWake(),
      pollIntervalMs: 600000,
      reconnect: { initialMs: 1000, maxMs: 3000 },
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(999);
    expect(factory.clients).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1999);
    expect(factory.clients).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(2999);
    expect(factory.clients).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(4);

    await vi.advanceTimersByTimeAsync(2999);
    expect(factory.clients).toHaveLength(4);

    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(5);
  });

  it("backs off 1000, 2000, 4000 ms up to 30000 ms by default", async () => {
    const factory = clientFactory([1, 2, 3, 4, 5, 6, 7, 8]);
    await listenForOutbox({
      createClient: factory.createClient,
      onWake: resolvedWake(),
      pollIntervalMs: 6000000,
    });

    client(factory, 0).fail(new Error("connection terminated"));

    await vi.advanceTimersByTimeAsync(1000);
    expect(factory.clients).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1999);
    expect(factory.clients).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(3999);
    expect(factory.clients).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(4);

    await vi.advanceTimersByTimeAsync(8000 + 16000);
    expect(factory.clients).toHaveLength(6);

    await vi.advanceTimersByTimeAsync(29999);
    expect(factory.clients).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(7);

    await vi.advanceTimersByTimeAsync(29999);
    expect(factory.clients).toHaveLength(7);
    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(8);
  });

  it("resets the delay to 1000 ms after a successful reconnect", async () => {
    const factory = clientFactory([1]);
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 600000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(factory.clients).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(2000);
    expect(factory.clients).toHaveLength(3);
    expect(client(factory, 2).calls).toEqual([
      "connect",
      "query:LISTEN gato_job_outbox",
    ]);
    expect(onWake).toHaveBeenCalledTimes(1);

    client(factory, 2).fail(new Error("connection terminated again"));
    await flush();

    expect(client(factory, 2).calls).toContain("end");

    await vi.advanceTimersByTimeAsync(999);
    expect(factory.clients).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(1);
    expect(factory.clients).toHaveLength(4);
    expect(client(factory, 3).calls).toEqual([
      "connect",
      "query:LISTEN gato_job_outbox",
    ]);
    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it("keeps polling while disconnected", async () => {
    const factory = clientFactory([1, 2, 3, 4, 5, 6]);
    const onWake = resolvedWake();
    await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(5000);

    expect(onWake).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);

    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it("close() ends the client and stops the poll", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    const listener = await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    await vi.advanceTimersByTimeAsync(5000);
    await listener.close();
    await vi.advanceTimersByTimeAsync(20000);

    expect(client(factory, 0).calls).toContain("end");
    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("close() during a pending reconnect creates no new client and stops the poll", async () => {
    const factory = clientFactory();
    const onWake = resolvedWake();
    const listener = await listenForOutbox({
      createClient: factory.createClient,
      onWake,
      pollIntervalMs: 5000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(500);
    await listener.close();
    await vi.advanceTimersByTimeAsync(60000);

    expect(factory.clients).toHaveLength(1);
    expect(onWake).not.toHaveBeenCalled();
  });

  it("close() after a reconnect ends the reconnected client", async () => {
    const factory = clientFactory();
    const listener = await listenForOutbox({
      createClient: factory.createClient,
      onWake: resolvedWake(),
      pollIntervalMs: 600000,
    });

    client(factory, 0).fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(1000);
    await listener.close();

    expect(client(factory, 1).calls).toContain("end");
  });
});
