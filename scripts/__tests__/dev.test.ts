// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { createServer, type Server } from "node:net";
import { describe, expect, it } from "vitest";
import { appUrlMismatch, devPort, isPortBusy, main } from "../dev";

const MISMATCH_3000_3001 =
  "APP_URL is http://localhost:3000 but the dev server uses port 3001, so sign-in will fail. Set APP_URL=http://localhost:3001 in .env.";
const BUSY_3000 =
  "Port 3000 is busy. Stop the other server, or set PORT=<free port> and APP_URL=http://localhost:<free port> in .env.";

describe("devPort", () => {
  it("defaults to 3000 without args or env", () => {
    expect(devPort({ args: [], env: {} })).toBe(3000);
  });

  it("uses the port of a localhost APP_URL", () => {
    expect(
      devPort({ args: [], env: { APP_URL: "http://localhost:3005" } }),
    ).toBe(3005);
  });

  it("uses the port of a 127.0.0.1 APP_URL", () => {
    expect(
      devPort({ args: [], env: { APP_URL: "http://127.0.0.1:3006" } }),
    ).toBe(3006);
  });

  it("prefers PORT over the APP_URL port", () => {
    expect(
      devPort({
        args: [],
        env: { APP_URL: "http://localhost:3005", PORT: "3007" },
      }),
    ).toBe(3007);
  });

  it("lets an explicit --port <n> win over PORT", () => {
    expect(devPort({ args: ["--port", "4000"], env: { PORT: "3007" } })).toBe(
      4000,
    );
  });

  it("lets an explicit -p <n> win over PORT", () => {
    expect(devPort({ args: ["-p", "4001"], env: { PORT: "3007" } })).toBe(4001);
  });

  it("lets an explicit --port=<n> win over PORT", () => {
    expect(devPort({ args: ["--port=4002"], env: { PORT: "3007" } })).toBe(
      4002,
    );
  });

  it("lets an explicit flag win over the APP_URL port", () => {
    expect(
      devPort({
        args: ["--turbopack", "--port", "4000"],
        env: { APP_URL: "http://localhost:3005" },
      }),
    ).toBe(4000);
  });

  it("ignores forwarded args that are not a port flag", () => {
    expect(devPort({ args: ["--turbopack"], env: { PORT: "3007" } })).toBe(
      3007,
    );
  });

  it("falls back to 3000 for a non-localhost APP_URL without a port", () => {
    expect(
      devPort({ args: [], env: { APP_URL: "https://app.example.com" } }),
    ).toBe(3000);
  });

  it("ignores the port of a non-localhost APP_URL", () => {
    expect(
      devPort({ args: [], env: { APP_URL: "http://app.example.com:3005" } }),
    ).toBe(3000);
  });

  it("falls back to 3000 for a localhost APP_URL without a port", () => {
    expect(devPort({ args: [], env: { APP_URL: "http://localhost" } })).toBe(
      3000,
    );
  });

  it("falls back to 3000 for an unparsable APP_URL", () => {
    expect(devPort({ args: [], env: { APP_URL: "not a url" } })).toBe(3000);
  });

  it("ignores a PORT that is not digits", () => {
    expect(devPort({ args: [], env: { PORT: "abc" } })).toBe(3000);
  });

  it("ignores a PORT with trailing letters", () => {
    expect(devPort({ args: [], env: { PORT: "3007x" } })).toBe(3000);
  });

  it("ignores a PORT with leading letters", () => {
    expect(devPort({ args: [], env: { PORT: "x3007" } })).toBe(3000);
  });

  it("ignores an empty PORT", () => {
    expect(devPort({ args: [], env: { PORT: "" } })).toBe(3000);
  });

  it("falls through a non-digit PORT to the APP_URL port", () => {
    expect(
      devPort({
        args: [],
        env: { PORT: "abc", APP_URL: "http://localhost:3005" },
      }),
    ).toBe(3005);
  });

  test.prop([fc.integer({ min: 1, max: 65535 }).filter((port) => port !== 80)])(
    "returns the port of any http://localhost:<port> APP_URL",
    (port) => {
      expect(
        devPort({ args: [], env: { APP_URL: `http://localhost:${port}` } }),
      ).toBe(port);
    },
  );

  test.prop([fc.integer({ min: 1, max: 65535 })])(
    "returns any digit-only PORT",
    (port) => {
      expect(devPort({ args: [], env: { PORT: String(port) } })).toBe(port);
    },
  );

  test.prop([
    fc.integer({ min: 1, max: 65535 }),
    fc.integer({ min: 1, max: 65535 }),
  ])("an explicit --port=<n> wins over any PORT", (flag, port) => {
    expect(
      devPort({ args: [`--port=${flag}`], env: { PORT: String(port) } }),
    ).toBe(flag);
  });
});

describe("appUrlMismatch", () => {
  it("explains the mismatch when a localhost APP_URL names another port", () => {
    expect(
      appUrlMismatch({ port: 3001, appUrl: "http://localhost:3000" }),
    ).toBe(MISMATCH_3000_3001);
  });

  it("is null when the APP_URL port matches", () => {
    expect(
      appUrlMismatch({ port: 3000, appUrl: "http://localhost:3000" }),
    ).toBeNull();
  });

  it("is null for a non-localhost APP_URL", () => {
    expect(
      appUrlMismatch({ port: 3000, appUrl: "https://app.example.com" }),
    ).toBeNull();
  });

  it("is null for a non-localhost APP_URL with another port", () => {
    expect(
      appUrlMismatch({ port: 3000, appUrl: "http://app.example.com:3005" }),
    ).toBeNull();
  });

  it("is null without APP_URL", () => {
    expect(appUrlMismatch({ port: 3000, appUrl: undefined })).toBeNull();
  });

  it("names a 127.0.0.1 APP_URL as written", () => {
    expect(
      appUrlMismatch({ port: 3001, appUrl: "http://127.0.0.1:3000" }),
    ).toContain(
      "APP_URL is http://127.0.0.1:3000 but the dev server uses port 3001, so sign-in will fail.",
    );
  });

  test.prop([fc.integer({ min: 1, max: 65535 }).filter((port) => port !== 80)])(
    "is null for any localhost APP_URL on the same port",
    (port) => {
      expect(
        appUrlMismatch({ port, appUrl: `http://localhost:${port}` }),
      ).toBeNull();
    },
  );
});

type SpawnCall = { command: string; args: string[] };

function harness(
  options: {
    args?: string[];
    env?: Record<string, string | undefined>;
    dotenv?: Record<string, string>;
    busy?: number[];
    exitCode?: number;
  } = {},
) {
  const spawned: SpawnCall[] = [];
  const errors: string[] = [];
  const probed: number[] = [];
  const deps = {
    args: options.args ?? [],
    env: options.env ?? {},
    readDotenv: () => options.dotenv ?? {},
    isPortBusy: async (port: number) => {
      probed.push(port);
      return (options.busy ?? []).includes(port);
    },
    spawn: async (command: string, args: string[]) => {
      spawned.push({ command, args });
      return options.exitCode ?? 0;
    },
    error: (message: string) => {
      errors.push(message);
    },
  };
  return { deps, spawned, errors, probed };
}

describe("main", () => {
  it("exits 1 with the busy message and starts nothing when port 3000 is busy", async () => {
    const h = harness({ busy: [3000] });
    const code = await main(h.deps);
    expect(code).toBe(1);
    expect(h.errors).toEqual([BUSY_3000]);
    expect(h.spawned).toEqual([]);
  });

  it("probes the port it is about to use", async () => {
    const h = harness({ dotenv: { APP_URL: "http://localhost:3005" } });
    await main(h.deps);
    expect(h.probed).toEqual([3005]);
  });

  it("starts next dev on port 3000 when it is free", async () => {
    const h = harness();
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3000"] },
    ]);
    expect(h.errors).toEqual([]);
  });

  it("appends forwarded args after the port", async () => {
    const h = harness({ args: ["--turbopack"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3000", "--turbopack"] },
    ]);
  });

  it("does not duplicate a forwarded --port <n>", async () => {
    const h = harness({ args: ["--port", "4000"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "4000"] },
    ]);
  });

  it("does not duplicate a forwarded -p <n>", async () => {
    const h = harness({ args: ["-p", "4001"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "4001"] },
    ]);
  });

  it("does not duplicate a forwarded --port=<n>", async () => {
    const h = harness({ args: ["--port=4002"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "4002"] },
    ]);
  });

  it("passes a dangling --port through to next unchanged", async () => {
    const h = harness({ args: ["--port"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3000", "--port"] },
    ]);
  });

  it("keeps the other forwarded args around a removed port flag", async () => {
    const h = harness({ args: ["--turbopack", "--port", "4000"] });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "4000", "--turbopack"] },
    ]);
  });

  it("returns the exit code of next", async () => {
    const h = harness({ exitCode: 7 });
    expect(await main(h.deps)).toBe(7);
  });

  it("reads the port from the APP_URL in .env", async () => {
    const h = harness({ dotenv: { APP_URL: "http://localhost:3005" } });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3005"] },
    ]);
  });

  it("lets the shell PORT win over the .env PORT", async () => {
    const h = harness({ env: { PORT: "3007" }, dotenv: { PORT: "3008" } });
    await main(h.deps);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3007"] },
    ]);
  });

  it("warns about an APP_URL mismatch and still starts next", async () => {
    const h = harness({
      args: ["--port", "3001"],
      dotenv: { APP_URL: "http://localhost:3000" },
    });
    const code = await main(h.deps);
    expect(h.errors).toEqual([MISMATCH_3000_3001]);
    expect(h.spawned).toEqual([
      { command: "next", args: ["dev", "--port", "3001"] },
    ]);
    expect(code).toBe(0);
  });

  it("prints no warning when APP_URL matches the port", async () => {
    const h = harness({ dotenv: { APP_URL: "http://localhost:3000" } });
    await main(h.deps);
    expect(h.errors).toEqual([]);
  });

  it("reports the busy port named by an explicit flag", async () => {
    const h = harness({ args: ["--port", "4000"], busy: [4000] });
    const code = await main(h.deps);
    expect(code).toBe(1);
    expect(h.errors).toEqual([
      "Port 4000 is busy. Stop the other server, or set PORT=<free port> and APP_URL=http://localhost:<free port> in .env.",
    ]);
    expect(h.spawned).toEqual([]);
  });
});

describe("isPortBusy", () => {
  async function listen(): Promise<{ server: Server; port: number }> {
    const server = createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("no port");
    }
    return { server, port: address.port };
  }

  function close(server: Server): Promise<void> {
    return new Promise((resolve) => server.close(() => resolve()));
  }

  it("is true for a port with a listener on 127.0.0.1", async () => {
    const { server, port } = await listen();
    try {
      expect(await isPortBusy(port)).toBe(true);
    } finally {
      await close(server);
    }
  });

  it("is false for the same port after the listener closes", async () => {
    const { server, port } = await listen();
    await close(server);
    expect(await isPortBusy(port)).toBe(false);
  });
});
