// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";

interface Entry {
  stability: string;
  description: string;
}

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as { authPaths: Record<string, Entry>; emails: Record<string, Entry> };

const OPEN_PATHS = [
  "/two-factor/disable",
  "/two-factor/enable",
  "/two-factor/generate-backup-codes",
  "/two-factor/verify-backup-code",
  "/two-factor/verify-totp",
];

interface CatalogRow {
  key: string;
  module: string;
  stability: string;
}

function rowsOf(rows: readonly CatalogRow[], wanted: (key: string) => boolean) {
  return rows
    .filter(({ key }) => wanted(key))
    .map(({ key, module, stability }) => ({ key, module, stability }));
}

describe("two-factor extension points of auth", () => {
  it("lists exactly the five open paths, never a closed one", () => {
    expect(
      Object.keys(manifest.authPaths)
        .filter((path) => path.startsWith("/two-factor"))
        .sort(),
    ).toEqual(OPEN_PATHS);
  });

  it.each(OPEN_PATHS)("%s is experimental and described", (path) => {
    expect(manifest.authPaths[path]?.stability).toBe("experimental");
    expect(manifest.authPaths[path]?.description).not.toBe("");
  });

  it("lists the mail as experimental and described", () => {
    expect(manifest.emails["auth.two-factor-changed"]?.stability).toBe(
      "experimental",
    );
    expect(manifest.emails["auth.two-factor-changed"]?.description).not.toBe(
      "",
    );
  });
});

describe("two-factor rows of the generated catalog", () => {
  it("has the five open paths", () => {
    expect(
      rowsOf(extensionPoints.authPaths, (key) => key.startsWith("/two-factor")),
    ).toEqual([
      {
        key: "/two-factor/disable",
        module: "auth",
        stability: "experimental",
      },
      { key: "/two-factor/enable", module: "auth", stability: "experimental" },
      {
        key: "/two-factor/generate-backup-codes",
        module: "auth",
        stability: "experimental",
      },
      {
        key: "/two-factor/verify-backup-code",
        module: "auth",
        stability: "experimental",
      },
      {
        key: "/two-factor/verify-totp",
        module: "auth",
        stability: "experimental",
      },
    ]);
  });

  it("has the five events with their owners", () => {
    expect(
      rowsOf(
        extensionPoints.events,
        (key) => key.includes("two-factor") || key.includes("backup-code"),
      ),
    ).toEqual([
      {
        key: "account.backup-code-used",
        module: "account",
        stability: "experimental",
      },
      {
        key: "account.backup-codes-regenerated",
        module: "account",
        stability: "experimental",
      },
      {
        key: "account.two-factor-disabled",
        module: "account",
        stability: "experimental",
      },
      {
        key: "account.two-factor-enabled",
        module: "account",
        stability: "experimental",
      },
      {
        key: "users.two-factor-reset",
        module: "users",
        stability: "experimental",
      },
    ]);
  });

  it("has the mail", () => {
    expect(
      rowsOf(extensionPoints.emails, (key) => key.includes("two-factor")),
    ).toEqual([
      {
        key: "auth.two-factor-changed",
        module: "auth",
        stability: "experimental",
      },
    ]);
  });
});
