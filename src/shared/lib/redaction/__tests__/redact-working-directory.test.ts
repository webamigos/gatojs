// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { redact, secretValuesFromEnv } from "../redact";
import { isRedactedKey } from "../sensitive-keys";

function textWith(
  env: Record<string, string | undefined>,
  text: string,
): unknown {
  return redact(text, { secretValues: secretValuesFromEnv(env) });
}

describe("the working directory of the shell", () => {
  it.each(["PWD", "OLDPWD"])("is not a secret under the name %s", (name) => {
    expect(secretValuesFromEnv({ [name]: "/srv/billing-app" })).toEqual(
      new Map(),
    );
  });

  it("stays readable in a stack", () => {
    expect(
      textWith(
        { PWD: "/srv/billing-app", OLDPWD: "/home/ada/projects" },
        "TypeError: x\n    at sync (file:///srv/billing-app/.worker/worker.mjs:12:3)\n    at run (/home/ada/projects/tool.mjs:4:1)",
      ),
    ).toBe(
      "TypeError: x\n    at sync (file:///srv/billing-app/.worker/worker.mjs:12:3)\n    at run (/home/ada/projects/tool.mjs:4:1)",
    );
  });

  it.each([
    "DB_PWD",
    "PWD_DB",
    "DBPWD",
    "PWD2",
    "MY_OLDPWD",
    "OLDPWD_DB",
    "pwd",
    "oldpwd",
    "SMTP_PASSWORD",
    "SMTP_PASS",
    "BETTER_AUTH_SECRET",
    "DATABASE_URL",
  ])("does not make %s readable", (name) => {
    expect(
      textWith(
        { PWD: "/srv/billing-app", [name]: "correct-horse-battery" },
        "refused: correct-horse-battery",
      ),
    ).toBe(`refused: [REDACTED:${name}]`);
  });

  it("does not make the value of a pwd field readable", () => {
    expect(
      redact({ pwd: "hunter2", PWD: "hunter2", oldPwd: "hunter2" }),
    ).toEqual({ pwd: "[REDACTED]", PWD: "[REDACTED]", oldPwd: "[REDACTED]" });
    expect(isRedactedKey("pwd")).toBe(true);
  });
});

describe("a secret that meets the working directory", () => {
  it.each([
    ["before", { DB_PWD: "/srv/billing-app", PWD: "/srv/billing-app" }],
    ["after", { PWD: "/srv/billing-app", DB_PWD: "/srv/billing-app" }],
  ])(
    "wins when both have one value and the secret is set %s it",
    (_order, env) => {
      expect(textWith(env, "at /srv/billing-app/worker.mjs:1:1")).toBe(
        "at [REDACTED:DB_PWD]/worker.mjs:1:1",
      );
    },
  );

  it("is hidden inside the path, and the rest of the path stays", () => {
    expect(
      textWith(
        {
          PWD: "/srv/tenant-4f9a77c1/app",
          OLDPWD: "/srv/tenant-4f9a77c1",
          TENANT_SECRET: "tenant-4f9a77c1",
        },
        "at /srv/tenant-4f9a77c1/app/worker.mjs:1:1",
      ),
    ).toBe("at /srv/[REDACTED:TENANT_SECRET]/app/worker.mjs:1:1");
  });

  it("is hidden whole when it holds the path", () => {
    expect(
      textWith(
        { PWD: "/srv/billing-app", SIGNING_SECRET: "/srv/billing-app/9c1e" },
        "key /srv/billing-app/9c1e in /srv/billing-app",
      ),
    ).toBe("key [REDACTED:SIGNING_SECRET] in /srv/billing-app");
  });

  const hex = fc.stringMatching(/^[0-9a-f]{8,24}$/);

  test.prop([hex, fc.stringMatching(/^[a-z]{0,8}$/)])(
    "never shows through the path",
    (secret, folder) => {
      const directory = `/srv/${folder}${secret}/app`;

      expect(
        textWith(
          { PWD: directory, OLDPWD: directory, DB_PWD: secret },
          `at ${directory}/worker.mjs:1:1`,
        ),
      ).not.toContain(secret);
    },
  );
});
