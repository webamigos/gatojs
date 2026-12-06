// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushSchema, type SchemaPushRunner } from "../push-schema";

const TEST_DATABASE_URL =
  "postgresql://postgres:postgres@localhost:5432/billing_test";

function succeedingRunner() {
  return vi.fn<SchemaPushRunner>(() => ({
    status: 0,
    stdout: "Your database is now in sync with your Prisma schema.",
    stderr: "The database is already in sync",
  }));
}

let stdoutWrite: ReturnType<typeof vi.spyOn>;
let stderrWrite: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  stdoutWrite = vi
    .spyOn(process.stdout, "write")
    .mockImplementation(() => true);
  stderrWrite = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("pushSchema", () => {
  it("runs npx prisma db push once against the test database", () => {
    const runner = succeedingRunner();

    pushSchema(TEST_DATABASE_URL, runner);

    expect(runner).toHaveBeenCalledTimes(1);
    const [file, args, options] = runner.mock.calls[0];
    expect(file).toBe("npx");
    expect(args).toEqual(["prisma", "db", "push"]);
    expect(options.env?.DATABASE_URL).toBe(TEST_DATABASE_URL);
  });

  it("captures the child output as utf8 text through pipes", () => {
    const runner = succeedingRunner();

    pushSchema(TEST_DATABASE_URL, runner);

    expect(runner.mock.calls[0][2].stdio).toBe("pipe");
    expect(runner.mock.calls[0][2].encoding).toBe("utf8");
  });

  it("keeps the rest of the process environment for the child", () => {
    vi.stubEnv("PUSH_SCHEMA_PROBE", "kept");
    const runner = succeedingRunner();

    pushSchema(TEST_DATABASE_URL, runner);

    expect(runner.mock.calls[0][2].env?.PUSH_SCHEMA_PROBE).toBe("kept");
    vi.unstubAllEnvs();
  });

  it("writes nothing to stdout or stderr when the push succeeds", () => {
    pushSchema(TEST_DATABASE_URL, succeedingRunner());

    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });

  it("throws an error carrying the captured stderr and the database name when the push fails", () => {
    const runner = vi.fn<SchemaPushRunner>(() => ({
      status: 1,
      stdout: "",
      stderr: "schema error",
    }));

    expect(() => pushSchema(TEST_DATABASE_URL, runner)).toThrow(/schema error/);
    expect(() => pushSchema(TEST_DATABASE_URL, runner)).toThrow(/billing_test/);
  });

  it("throws an error carrying the captured stdout when the push fails", () => {
    const runner = vi.fn<SchemaPushRunner>(() => ({
      status: 1,
      stdout: "datasource unreachable",
      stderr: "",
    }));

    expect(() => pushSchema(TEST_DATABASE_URL, runner)).toThrow(
      /datasource unreachable/,
    );
  });

  it("does not print the failure output, it only throws it", () => {
    const runner = vi.fn<SchemaPushRunner>(() => ({
      status: 1,
      stdout: "",
      stderr: "schema error",
    }));

    expect(() => pushSchema(TEST_DATABASE_URL, runner)).toThrow();
    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });

  it("throws with the spawn error message when the process failed to start", () => {
    const runner = vi.fn<SchemaPushRunner>(() => ({
      status: null,
      stdout: "",
      stderr: "",
      error: new Error("spawn npx ENOENT"),
    }));

    expect(() => pushSchema(TEST_DATABASE_URL, runner)).toThrow(
      /spawn npx ENOENT/,
    );
  });

  it("throws before running anything when the database name does not end in _test", () => {
    const runner = succeedingRunner();

    expect(() =>
      pushSchema(
        "postgresql://postgres:postgres@localhost:5432/billing",
        runner,
      ),
    ).toThrow(/must end with _test/);
    expect(runner).not.toHaveBeenCalled();
  });

  it("rejects a database whose name only contains test", () => {
    const runner = succeedingRunner();

    expect(() =>
      pushSchema(
        "postgresql://postgres:postgres@localhost:5432/test_billing",
        runner,
      ),
    ).toThrow(/test_billing/);
    expect(runner).not.toHaveBeenCalled();
  });
});
