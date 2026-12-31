import { describe, expect, it } from "vitest";
import { listedE2eTests } from "./listed-e2e-tests";

const OVERLAY = {
  E2E_SERVER_ENTRY: ".e2e-build/.next/standalone/.e2e-build/server.js",
};

async function listedProjectFiles(
  files: string[],
  env?: Record<string, string>,
): Promise<string[]> {
  const listed = await listedE2eTests(files, env);
  return listed.filter((line) => line.includes(": project/"));
}

describe("the browser tests of GatoJS", () => {
  it("run on the same servers as before when the project has no files", async () => {
    expect(await listedE2eTests([])).toEqual([
      "core-auth: core-auth.spec.ts",
      "core-auth: csp.spec.ts",
      "core-auth: impersonation.spec.ts",
      "core-auth: jobs-admin.spec.ts",
      "core-auth: production-bypass.spec.ts",
      "core-auth: user-lists.spec.ts",
      "core-auth: user-suspension.spec.ts",
      "multi-org: csp.spec.ts",
      "multi-org: impersonation.spec.ts",
      "multi-org: multi-org.spec.ts",
      "multi-org: user-lists.spec.ts",
      "multi-org: user-suspension.spec.ts",
    ]);
  });

  it("run on the same servers as before on the fixture build", async () => {
    expect(await listedE2eTests([], OVERLAY)).toEqual([
      "core-auth: core-auth.spec.ts",
      "core-auth: csp.spec.ts",
      "core-auth: gato/magic-link.spec.ts",
      "core-auth: gato/requests.spec.ts",
      "core-auth: gato/social-sign-in.spec.ts",
      "core-auth: gato/two-factor.spec.ts",
      "core-auth: impersonation.spec.ts",
      "core-auth: jobs-admin.spec.ts",
      "core-auth: production-bypass.spec.ts",
      "core-auth: user-lists.spec.ts",
      "core-auth: user-suspension.spec.ts",
      "multi-org: csp.spec.ts",
      "multi-org: gato/mcp-consent.spec.ts",
      "multi-org: gato/sidebar-groups.spec.ts",
      "multi-org: gato/signup-fields.spec.ts",
      "multi-org: gato/social-sign-in.spec.ts",
      "multi-org: gato/tenant-guard.spec.ts",
      "multi-org: impersonation.spec.ts",
      "multi-org: multi-org.spec.ts",
      "multi-org: user-lists.spec.ts",
      "multi-org: user-suspension.spec.ts",
    ]);
  });
});

describe("the browser tests of a project", () => {
  it("run at any depth, only on the server their directory names", async () => {
    expect(
      await listedProjectFiles([
        "project/core-auth/orders.spec.ts",
        "project/core-auth/a/b/deep.spec.ts",
        "project/multi-org/orders.spec.ts",
        "project/multi-org/a/b/deep.spec.ts",
      ]),
    ).toEqual([
      "core-auth: project/core-auth/a/b/deep.spec.ts",
      "core-auth: project/core-auth/orders.spec.ts",
      "multi-org: project/multi-org/a/b/deep.spec.ts",
      "multi-org: project/multi-org/orders.spec.ts",
    ]);
  });

  it("run once, on their own server, when named like a GatoJS file", async () => {
    expect(
      await listedProjectFiles([
        "project/core-auth/csp.spec.ts",
        "project/core-auth/impersonation.spec.ts",
        "project/core-auth/multi-org.spec.ts",
        "project/core-auth/user-lists.spec.ts",
        "project/core-auth/user-suspension.spec.ts",
        "project/multi-org/core-auth.spec.ts",
        "project/multi-org/csp.spec.ts",
        "project/multi-org/impersonation.spec.ts",
        "project/multi-org/jobs-admin.spec.ts",
        "project/multi-org/production-bypass.spec.ts",
        "project/multi-org/user-lists.spec.ts",
        "project/multi-org/user-suspension.spec.ts",
      ]),
    ).toEqual([
      "core-auth: project/core-auth/csp.spec.ts",
      "core-auth: project/core-auth/impersonation.spec.ts",
      "core-auth: project/core-auth/multi-org.spec.ts",
      "core-auth: project/core-auth/user-lists.spec.ts",
      "core-auth: project/core-auth/user-suspension.spec.ts",
      "multi-org: project/multi-org/core-auth.spec.ts",
      "multi-org: project/multi-org/csp.spec.ts",
      "multi-org: project/multi-org/impersonation.spec.ts",
      "multi-org: project/multi-org/jobs-admin.spec.ts",
      "multi-org: project/multi-org/production-bypass.spec.ts",
      "multi-org: project/multi-org/user-lists.spec.ts",
      "multi-org: project/multi-org/user-suspension.spec.ts",
    ]);
  });

  it("do not run outside the directory of a server", async () => {
    expect(
      await listedProjectFiles([
        "project/orders.spec.ts",
        "project/csp.spec.ts",
      ]),
    ).toEqual([]);
  });

  it("are only the files that end with .spec.ts", async () => {
    expect(
      await listedProjectFiles([
        "project/core-auth/helper.ts",
        "project/core-auth/orders.spec.ts",
        "project/core-auth/orders.test.ts",
      ]),
    ).toEqual(["core-auth: project/core-auth/orders.spec.ts"]);
  });

  it.each([
    [{ E2E_DEV_CONSOLE: "1" }, ["dev-console: dev-console.spec.ts"]],
    [
      { E2E_DEV_CONSOLE: "1", E2E_DEV_CONSOLE_SWITCH: "false" },
      ["dev-console: dev-console-hostile.spec.ts"],
    ],
  ])("do not run with the dev console, %j", async (env, expected) => {
    expect(
      await listedE2eTests(
        [
          "project/core-auth/orders.spec.ts",
          "project/core-auth/dev-console.spec.ts",
          "project/multi-org/dev-console-hostile.spec.ts",
        ],
        env,
      ),
    ).toEqual(expected);
  });
});
