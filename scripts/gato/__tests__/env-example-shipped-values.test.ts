// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(file: string): string {
  return readFileSync(path.join(repoRoot, file), "utf8");
}

function corePart(file: string): string {
  return read(file).split("# gato:modules:start")[0];
}

describe("the values GatoJS ships in .env.example", () => {
  const core = corePart(".env.example");
  const declared = dotenv.parse(core);

  it("keep public sign-up and admin impersonation off", () => {
    expect(declared).toMatchObject({
      AUTH_PUBLIC_SIGNUP: "false",
      ADMIN_IMPERSONATION: "false",
    });
    expect(parseEnv(dotenv.parse(read(".env.example")), [])).toMatchObject({
      AUTH_PUBLIC_SIGNUP: false,
      ADMIN_IMPERSONATION: false,
    });
  });

  it("start with one organization", () => {
    expect(declared.MULTI_ORG).toBe("false");
  });

  it("send no impersonation notice", () => {
    expect(declared.IMPERSONATION_NOTIFY).toBe("false");
  });

  it("send mail to the local mailpit and leave the other mail variables blank", () => {
    expect({
      SMTP_URL: declared.SMTP_URL,
      MAIL_PROVIDER: declared.MAIL_PROVIDER,
      SMTP_HOST: declared.SMTP_HOST,
      SMTP_PORT: declared.SMTP_PORT,
      SMTP_USER: declared.SMTP_USER,
      SMTP_PASS: declared.SMTP_PASS,
      SMTP_SECURE: declared.SMTP_SECURE,
    }).toStrictEqual({
      SMTP_URL: "smtp://localhost:1025",
      MAIL_PROVIDER: "",
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_USER: "",
      SMTP_PASS: "",
      SMTP_SECURE: "",
    });
  });

  it("leave GATO_DEVTOOLS blank and hide SQL parameters, after TARGET_ENV", () => {
    expect(declared.GATO_DEVTOOLS).toBe("");
    expect(declared.GATO_DEVTOOLS_SQL_PARAMS).toBe("false");
    expect(
      Object.keys(declared).filter((name) =>
        ["TARGET_ENV", "GATO_DEVTOOLS", "GATO_DEVTOOLS_SQL_PARAMS"].includes(
          name,
        ),
      ),
    ).toEqual(["TARGET_ENV", "GATO_DEVTOOLS", "GATO_DEVTOOLS_SQL_PARAMS"]);
  });

  it("mention PORT=3000 in a comment under APP_URL without setting it", () => {
    const lines = core.split("\n");
    const appUrl = lines.indexOf("APP_URL=http://localhost:3000");
    expect(appUrl).toBeGreaterThan(-1);
    expect(lines.slice(appUrl + 1, appUrl + 3)).toContain("# PORT=3000");
    expect(Object.keys(declared)).not.toContain("PORT");
  });
});

describe("the values GatoJS ships in .env.selfhost.example", () => {
  it("ask for SMTP by its host, without SMTP_URL", () => {
    const declared = dotenv.parse(corePart(".env.selfhost.example"));
    expect(declared.MAIL_PROVIDER).toBe("smtp");
    expect(Object.keys(declared)).not.toContain("SMTP_URL");
  });
});

describe("the values GatoJS ships for the jobs module", () => {
  it.each([".env.example", ".env.selfhost.example"])(
    "set JOBS_DB_POOL_MAX=20 once in %s",
    (file) => {
      expect(
        read(file)
          .split("\n")
          .filter((line) => line.startsWith("JOBS_DB_POOL_MAX=")),
      ).toEqual(["JOBS_DB_POOL_MAX=20"]);
    },
  );
});
