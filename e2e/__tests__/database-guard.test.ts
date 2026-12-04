import { describe, expect, it } from "vitest";
import { assertE2eDatabase, databaseName } from "../database-guard";

describe("databaseName", () => {
  it("czyta nazwę bazy z URL", () => {
    expect(
      databaseName(
        "postgresql://u:p@localhost:5439/gato_project_e2e?schema=public",
      ),
    ).toBe("gato_project_e2e");
  });
});

describe("assertE2eDatabase", () => {
  it("przepuszcza bazę kończącą się na _e2e", () => {
    expect(() =>
      assertE2eDatabase(
        "postgresql://u:p@localhost:5432/gato_project_e2e",
        "e2e",
      ),
    ).not.toThrow();
  });

  it.each([
    "postgresql://u:p@localhost:5432/gato_project",
    "postgresql://u:p@localhost:5432/gato_project_e2e_backup",
    "postgresql://u:p@localhost:5432/",
    "nie-url",
  ])("odrzuca %s", (url) => {
    expect(() => assertE2eDatabase(url, "e2e")).toThrow(/_e2e/);
  });

  it("keeps the database name message when TARGET_ENV is e2e", () => {
    expect(() =>
      assertE2eDatabase("postgresql://u:p@localhost:5432/gato_project", "e2e"),
    ).toThrow(
      new Error(
        'E2E resets the database, so its name must end with _e2e (got: "gato_project")',
      ),
    );
  });

  it("refuses app_e2e when TARGET_ENV is local", () => {
    expect(() =>
      assertE2eDatabase("postgresql://u:p@localhost:5432/app_e2e", "local"),
    ).toThrow(
      new Error(
        'E2E resets the database, so TARGET_ENV must be e2e (got: "local")',
      ),
    );
  });

  it.each(["test", "ci", "staging", "production"] as const)(
    "refuses app_e2e when TARGET_ENV is %s",
    (targetEnv) => {
      expect(() =>
        assertE2eDatabase("postgresql://u:p@localhost:5432/app_e2e", targetEnv),
      ).toThrow(
        new Error(
          `E2E resets the database, so TARGET_ENV must be e2e (got: "${targetEnv}")`,
        ),
      );
    },
  );

  it("lets app_e2e through when TARGET_ENV is e2e", () => {
    expect(
      assertE2eDatabase("postgresql://u:p@localhost:5432/app_e2e", "e2e"),
    ).toBeUndefined();
  });
});
