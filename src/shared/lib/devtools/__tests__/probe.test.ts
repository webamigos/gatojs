import { afterEach, describe, expect, it, vi } from "vitest";

const loadProbe = () => import("../probe");

afterEach(async () => {
  const { removeDevtoolsSink } = await loadProbe();
  removeDevtoolsSink();
  vi.resetModules();
});

describe("devtoolsProbe without a sink", () => {
  it("returns undefined and never calls the thunk", async () => {
    const { devtoolsProbe } = await loadProbe();
    const build = vi.fn(() => ({ a: 1 }));

    expect(devtoolsProbe.record("command", build)).toBeUndefined();
    expect(build).not.toHaveBeenCalled();
  });

  it("reports inactive", async () => {
    const { devtoolsProbe } = await loadProbe();

    expect(devtoolsProbe.isActive()).toBe(false);
  });
});

describe("devtoolsProbe with a sink", () => {
  it("builds once and hands the built value to the sink with its kind", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const record = vi.fn();
    const built = { key: "users.invite" };
    const build = vi.fn(() => built);
    installDevtoolsSink({ record }, vi.fn());

    devtoolsProbe.record("command", build);

    expect(build).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0][0]).toBe("command");
    expect(record.mock.calls[0][1]).toBe(built);
  });

  it("is active after install and inactive again after removal", async () => {
    const { devtoolsProbe, installDevtoolsSink, removeDevtoolsSink } =
      await loadProbe();
    installDevtoolsSink({ record: vi.fn() }, vi.fn());
    expect(devtoolsProbe.isActive()).toBe(true);

    removeDevtoolsSink();

    expect(devtoolsProbe.isActive()).toBe(false);
  });

  it("stops calling the thunk and the sink after removal", async () => {
    const { devtoolsProbe, installDevtoolsSink, removeDevtoolsSink } =
      await loadProbe();
    const record = vi.fn();
    const build = vi.fn(() => 1);
    installDevtoolsSink({ record }, vi.fn());
    devtoolsProbe.record("event", build);
    removeDevtoolsSink();

    devtoolsProbe.record("event", build);

    expect(build).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("replaces the previous sink when installed again", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const first = vi.fn();
    const second = vi.fn();
    installDevtoolsSink({ record: first }, vi.fn());
    installDevtoolsSink({ record: second }, vi.fn());

    devtoolsProbe.record("log", () => "x");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("devtoolsProbe failures never reach the caller", () => {
  it("swallows a sink error and reports the kind once however many times it throws", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const onError = vi.fn();
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink broke");
        },
      },
      onError,
    );

    expect(() => {
      devtoolsProbe.record("command", () => 1);
      devtoolsProbe.record("command", () => 2);
      devtoolsProbe.record("command", () => 3);
    }).not.toThrow();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("command");
  });

  it("reports each failing kind once", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const onError = vi.fn();
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink broke");
        },
      },
      onError,
    );

    devtoolsProbe.record("command", () => 1);
    devtoolsProbe.record("event", () => 1);
    devtoolsProbe.record("event", () => 1);
    devtoolsProbe.record("command", () => 1);

    expect(onError.mock.calls).toEqual([["command"], ["event"]]);
  });

  it("keeps calling the sink after it threw", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const record = vi.fn(() => {
      throw new Error("sink broke");
    });
    installDevtoolsSink({ record }, vi.fn());

    devtoolsProbe.record("command", () => 1);
    devtoolsProbe.record("command", () => 2);

    expect(record).toHaveBeenCalledTimes(2);
  });

  it("swallows a thunk error, reports the kind once and skips the sink", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const onError = vi.fn();
    const record = vi.fn();
    installDevtoolsSink({ record }, onError);
    const failing = () => {
      throw new Error("build broke");
    };

    expect(() => {
      devtoolsProbe.record("command", failing);
      devtoolsProbe.record("command", failing);
    }).not.toThrow();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("command");
    expect(record).not.toHaveBeenCalled();
  });

  it("never lets a throwing onError escape and keeps recording other kinds", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const received: string[] = [];
    installDevtoolsSink(
      {
        record: (kind) => {
          if (kind === "command") {
            throw new Error("sink broke");
          }
          received.push(kind);
        },
      },
      () => {
        throw new Error("onError broke");
      },
    );

    expect(() => {
      devtoolsProbe.record("command", () => 1);
      devtoolsProbe.record("command", () => 2);
    }).not.toThrow();
    devtoolsProbe.record("event", () => 3);

    expect(received).toEqual(["event"]);
  });

  it("reports a thunk error of another kind separately", async () => {
    const { devtoolsProbe, installDevtoolsSink } = await loadProbe();
    const onError = vi.fn();
    installDevtoolsSink({ record: vi.fn() }, onError);

    devtoolsProbe.record("event", () => {
      throw new Error("build broke");
    });

    expect(onError.mock.calls).toEqual([["event"]]);
  });
});

describe("devtoolsProbe across module copies", () => {
  it("exposes the sink key as Symbol.for gatojs.devtools.sink", async () => {
    const { DEVTOOLS_SINK_KEY } = await loadProbe();

    expect(DEVTOOLS_SINK_KEY).toBe(Symbol.for("gatojs.devtools.sink"));
  });

  it("stores sink and onError as one object on globalThis", async () => {
    const { installDevtoolsSink } = await loadProbe();
    const record = vi.fn();
    const onError = vi.fn();
    installDevtoolsSink({ record }, onError);

    const stored = (globalThis as Record<symbol, unknown>)[
      Symbol.for("gatojs.devtools.sink")
    ];

    expect(stored).toBeTypeOf("object");
    expect(stored).not.toBeNull();
  });

  it("clears the global slot on removal", async () => {
    const { installDevtoolsSink, removeDevtoolsSink } = await loadProbe();
    installDevtoolsSink({ record: vi.fn() }, vi.fn());

    removeDevtoolsSink();

    expect(
      (globalThis as Record<symbol, unknown>)[
        Symbol.for("gatojs.devtools.sink")
      ],
    ).toBeUndefined();
  });

  it("lets a second copy of the module record into the sink installed by the first", async () => {
    const first = await loadProbe();
    const record = vi.fn();
    first.installDevtoolsSink({ record }, vi.fn());

    vi.resetModules();
    const second = await loadProbe();
    expect(second).not.toBe(first);
    expect(second.devtoolsProbe.isActive()).toBe(true);
    second.devtoolsProbe.record("slot", () => ({ slot: "nav" }));

    expect(record).toHaveBeenCalledWith("slot", { slot: "nav" });
  });

  it("lets a second copy remove the sink installed by the first", async () => {
    const first = await loadProbe();
    first.installDevtoolsSink({ record: vi.fn() }, vi.fn());

    vi.resetModules();
    const second = await loadProbe();
    second.removeDevtoolsSink();

    expect(first.devtoolsProbe.isActive()).toBe(false);
  });
});
