// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loggerError = vi.hoisted(() => vi.fn());

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  listenForOutbox,
  OUTBOX_POLL_INTERVAL_MS,
  type ListenClient,
} from "../listen";

class FakeListenClient implements ListenClient {
  readonly calls: string[] = [];
  private notificationListeners: Array<(message: { channel: string }) => void> =
    [];
  private errorListeners: Array<(error: Error) => void> = [];

  async connect(): Promise<void> {
    this.calls.push("connect");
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

describe("listenForOutbox", () => {
  it("connects and then listens on gato_job_outbox before it resolves", async () => {
    const client = new FakeListenClient();

    await listenForOutbox({ client, onWake: vi.fn(), pollIntervalMs: 5000 });

    expect(client.calls).toEqual(["connect", "query:LISTEN gato_job_outbox"]);
  });

  it("wakes once for a notification on gato_job_outbox", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 5000 });

    client.notify("gato_job_outbox");

    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("does not wake for a notification on another channel", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 5000 });

    client.notify("other_channel");
    client.notify("gato_job_outbox_x");

    expect(onWake).not.toHaveBeenCalled();
  });

  it("wakes on every poll interval", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 5000 });

    await vi.advanceTimersByTimeAsync(4999);
    expect(onWake).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(onWake).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it("polls every 5000 ms when no interval is given", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake });

    await vi.advanceTimersByTimeAsync(4999);
    expect(onWake).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("counts notifications and polls together", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 1000 });

    client.notify("gato_job_outbox");
    client.notify("gato_job_outbox");
    await vi.advanceTimersByTimeAsync(1000);

    expect(onWake).toHaveBeenCalledTimes(3);
  });

  it("logs a client error instead of throwing it", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 5000 });

    expect(() => client.fail(new Error("connection terminated"))).not.toThrow();
    expect(loggerError).toHaveBeenCalledTimes(1);
  });

  it("keeps polling after a client error", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    await listenForOutbox({ client, onWake, pollIntervalMs: 5000 });

    client.fail(new Error("connection terminated"));
    await vi.advanceTimersByTimeAsync(5000);

    expect(onWake).toHaveBeenCalledTimes(1);
  });

  it("close() ends the client and stops the poll", async () => {
    const client = new FakeListenClient();
    const onWake = vi.fn();
    const listener = await listenForOutbox({
      client,
      onWake,
      pollIntervalMs: 5000,
    });

    await vi.advanceTimersByTimeAsync(5000);
    await listener.close();
    await vi.advanceTimersByTimeAsync(20000);

    expect(client.calls).toContain("end");
    expect(onWake).toHaveBeenCalledTimes(1);
  });
});
