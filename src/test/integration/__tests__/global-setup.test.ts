// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { clientCalls, spawnSyncMock } = vi.hoisted(() => ({
  clientCalls: { connect: 0, end: 0, queries: [] as string[] },
  spawnSyncMock: vi.fn(),
}));

vi.mock("pg", () => ({
  Client: class {
    async connect() {
      clientCalls.connect += 1;
    }
    async query(text: string) {
      clientCalls.queries.push(text);
      return { rowCount: 1 };
    }
    async end() {
      clientCalls.end += 1;
    }
  },
}));
vi.mock("node:child_process", () => ({ spawnSync: spawnSyncMock }));

import globalSetup from "../global-setup";

let stdoutWrite: ReturnType<typeof vi.spyOn>;
let stderrWrite: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  clientCalls.connect = 0;
  clientCalls.end = 0;
  clientCalls.queries.length = 0;
  spawnSyncMock.mockReset();
  stdoutWrite = vi
    .spyOn(process.stdout, "write")
    .mockImplementation(() => true);
  stderrWrite = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("integration globalSetup", () => {
  it("pushes the schema once with the test database url and writes nothing", async () => {
    vi.stubEnv(
      "INTEGRATION_DATABASE_URL",
      "postgresql://u:p@localhost:5432/shop_test",
    );
    spawnSyncMock.mockReturnValue({ status: 0, stdout: "in sync", stderr: "" });

    await globalSetup();

    expect(spawnSyncMock).toHaveBeenCalledTimes(1);
    const [file, args, options] = spawnSyncMock.mock.calls[0];
    expect(file).toBe("npx");
    expect(args).toEqual(["prisma", "db", "push"]);
    expect(options.env.DATABASE_URL).toBe(
      "postgresql://u:p@localhost:5432/shop_test",
    );
    expect(options.stdio).toBe("pipe");
    expect(options.encoding).toBe("utf8");
    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });

  it("rejects with the captured output and the database name when the push exits with 1", async () => {
    vi.stubEnv(
      "INTEGRATION_DATABASE_URL",
      "postgresql://u:p@localhost:5432/shop_test",
    );
    spawnSyncMock.mockReturnValue({
      status: 1,
      stdout: "",
      stderr: "schema error",
    });

    await expect(globalSetup()).rejects.toThrow(/schema error/);
    await expect(globalSetup()).rejects.toThrow(/shop_test/);
  });

  it("rejects before connecting or pushing when the database name does not end in _test", async () => {
    vi.stubEnv(
      "INTEGRATION_DATABASE_URL",
      "postgresql://u:p@localhost:5432/shop",
    );

    await expect(globalSetup()).rejects.toThrow(/must end with _test/);

    expect(clientCalls.connect).toBe(0);
    expect(spawnSyncMock).not.toHaveBeenCalled();
  });
});
