import { inspect } from "node:util";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { assertPerfDatabase, databaseLabel } from "../perf/database-name";
import { seedCommand } from "../perf/seed";

function withCredentials(address: string): string {
  const url = new URL(address);
  url.username = "ada";
  url.password = "hunter2";
  return url.href;
}

function errorFrom(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("Expected an error");
}

const databaseNamePart = fc.stringMatching(/^[a-z0-9]{1,12}$/);

describe("assertPerfDatabase", () => {
  it("accepts a database whose name ends with _perf", () => {
    expect(() =>
      assertPerfDatabase("postgresql://localhost:5432/gato_perf"),
    ).not.toThrow();
  });

  it("accepts the short postgres scheme", () => {
    expect(() =>
      assertPerfDatabase("postgres://localhost:5432/gato_perf"),
    ).not.toThrow();
  });

  it("accepts a _perf database with connection parameters", () => {
    expect(() =>
      assertPerfDatabase("postgresql://localhost:5432/gato_perf?schema=public"),
    ).not.toThrow();
  });

  it.each([
    ["postgresql://localhost:5432/gato", 'Database "gato" must end with _perf'],
    [
      "postgresql://localhost:5432/gato_perf_copy",
      'Database "gato_perf_copy" must end with _perf',
    ],
    [
      "postgresql://localhost:5432/gatoperf",
      'Database "gatoperf" must end with _perf',
    ],
    [
      "postgresql://localhost:5432/gato?application_name=x_perf",
      'Database "gato" must end with _perf',
    ],
    ["postgresql://db_perf:5432/gato", 'Database "gato" must end with _perf'],
    ["postgresql://localhost:5432", 'Database "" must end with _perf'],
  ])("refuses %s", (databaseUrl, message) => {
    expect(errorFrom(() => assertPerfDatabase(databaseUrl))).toMatchObject({
      message,
    });
  });

  test.prop([databaseNamePart, databaseNamePart])(
    "refuses any name that goes on after _perf",
    (before, after) => {
      expect(() =>
        assertPerfDatabase(
          `postgresql://localhost:5432/${before}_perf${after}`,
        ),
      ).toThrow("must end with _perf");
    },
  );

  it("keeps the credentials out of the refusal", () => {
    const error = errorFrom(() =>
      assertPerfDatabase(withCredentials("postgresql://localhost:5432/gato")),
    );

    expect(error).toMatchObject({
      message: 'Database "gato" must end with _perf',
    });
    expect(inspect(error)).not.toContain("hunter2");
  });

  it.each([
    ["a missing scheme", "ada:hunter2@localhost:5432/gato_perf"],
    ["a wrong port", "postgresql://hunter2:port/gato_perf"],
  ])("keeps an address with %s out of the error", (_case, databaseUrl) => {
    const error = errorFrom(() => assertPerfDatabase(databaseUrl));

    expect(error).toMatchObject({ message: "The database URL is not valid" });
    expect(inspect(error)).not.toContain("hunter2");
  });
});

describe("databaseLabel", () => {
  it("names the database and its server without the credentials", () => {
    expect(
      databaseLabel(
        withCredentials("postgresql://localhost:5432/gato_perf?schema=public"),
      ),
    ).toBe("gato_perf on localhost:5432");
  });
});

describe("seedCommand", () => {
  it("refuses a database that is not for measurements before it connects", async () => {
    await expect(
      seedCommand({
        databaseUrl: "postgresql://127.0.0.1:1/gato",
        adminPassword: "measure-me-1234",
      }),
    ).rejects.toThrow('Database "gato" must end with _perf');
  });
});
