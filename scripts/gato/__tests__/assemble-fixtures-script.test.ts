// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const RECORDER = `#!/usr/bin/env bash
echo "$(basename "$0") $*" >> "$CALLS_FILE"
case "$*" in
  *"doctor --files"*) echo "$DOCTOR_SAYS" ;;
esac
`;

let directory: string;
let project: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "assemble-fixtures-"));
  project = path.join(directory, "project");
  mkdirSync(path.join(project, ".gato"), { recursive: true });
  mkdirSync(path.join(directory, "bin"));
  writeFileSync(path.join(project, ".gato/state.json"), "{}\n");
  for (const command of ["npm", "npx", "git"]) {
    writeFileSync(path.join(directory, "bin", command), RECORDER, {
      mode: 0o755,
    });
  }
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function assemble(
  fixtures: string,
  doctorSays = "GatoJS files: no changes",
): { status: number | null; stderr: string; calls: string[] } {
  const callsFile = path.join(directory, "calls");
  writeFileSync(callsFile, "");
  const { status, stderr } = spawnSync(
    "bash",
    [path.join(repoRoot, "scripts/gato/ci/assemble-fixtures.sh"), fixtures],
    {
      cwd: project,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${path.join(directory, "bin")}${path.delimiter}${process.env.PATH}`,
        GITHUB_WORKSPACE: repoRoot,
        CALLS_FILE: callsFile,
        DOCTOR_SAYS: doctorSays,
      },
    },
  );
  return {
    status,
    stderr,
    calls: readFileSync(callsFile, "utf8").split("\n").filter(Boolean),
  };
}

function projectModules(): Record<string, unknown> {
  const state = JSON.parse(
    readFileSync(path.join(project, ".gato/state.json"), "utf8"),
  ) as { projectModules: Record<string, unknown> };
  return state.projectModules;
}

describe("assemble-fixtures.sh requests", () => {
  it("copies the schema and the feature and registers the module", () => {
    expect(assemble("requests")).toMatchObject({ status: 0, stderr: "" });
    expect(
      existsSync(path.join(project, "prisma/schema/requests.prisma")),
    ).toBe(true);
    expect(
      existsSync(path.join(project, "src/features/requests/module.ts")),
    ).toBe(true);
    expect(projectModules()).toMatchObject({
      requests: {
        manifest: { name: "requests", requires: ["workflows", "numbering"] },
      },
    });
  });

  it("copies the workflow, the job and the page of one request", () => {
    expect(assemble("requests").status).toBe(0);
    for (const file of [
      "src/features/requests/request-workflow.ts",
      "src/features/requests/jobs.ts",
      "src/features/requests/services/commands/transition-request-command.ts",
      "src/features/requests/services/commands/delete-request-command.ts",
      "src/app/[locale]/(app)/requests/[id]/page.tsx",
    ]) {
      expect({
        file,
        copied: existsSync(path.join(project, file)),
      }).toEqual({ file, copied: true });
    }
  });

  it("records the payload of the webhook event, without a reason", () => {
    expect(assemble("requests").status).toBe(0);
    expect(
      JSON.parse(
        readFileSync(
          path.join(project, "webhook-schemas.project.json"),
          "utf8",
        ),
      ),
    ).toEqual({
      "requests.request-transitioned": {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          workflow: { type: "string" },
          recordId: { type: "string" },
          statusChangeId: { type: "string" },
          transition: { type: "string" },
          from: { type: "string" },
          to: { type: "string" },
        },
        required: [
          "workflow",
          "recordId",
          "statusChangeId",
          "transition",
          "from",
          "to",
        ],
        additionalProperties: false,
      },
    });
  });

  it("migrates, checks the Gato files, tests, builds and generates again without a diff", () => {
    expect(assemble("requests").calls).toEqual([
      "npm run gato -- generate",
      expect.stringMatching(/^npx prisma migrate dev --name \S+$/),
      "npx prisma generate",
      "git add -A",
      "npm run --silent gato -- doctor --files",
      "npm run typecheck",
      "npm test",
      "npm run test:integration",
      "npm run build",
      "npm run gato -- generate",
      "git diff --exit-code",
    ]);
  });

  it("fails when the fixture changed a Gato file", () => {
    const { status, stderr } = assemble("requests", "changed: src/env.ts");

    expect(status).toBe(1);
    expect(stderr).toContain("A fixture changed a Gato file");
  });

  it("runs next to the invoices fixture with one integration run and one build", () => {
    const { status, calls } = assemble("invoices,requests");

    expect(status).toBe(0);
    expect(Object.keys(projectModules()).sort()).toEqual([
      "invoices",
      "requests",
    ]);
    expect(
      calls.filter((call) => call === "npm run test:integration"),
    ).toHaveLength(1);
    expect(calls.filter((call) => call === "npm run build")).toHaveLength(1);
  });

  it("still refuses a fixture it does not know", () => {
    const { status, stderr, calls } = assemble("requests,orders");

    expect(status).toBe(1);
    expect(stderr).toContain("unknown fixture: orders");
    expect(calls).toEqual([]);
  });
});

describe("assemble-fixtures.sh customized", () => {
  it("copies the settings and the module of the project and registers it", () => {
    expect(assemble("customized")).toMatchObject({ status: 0, stderr: "" });
    for (const file of [
      "src/gato.config.ts",
      "src/gato.fonts.ts",
      "src/gato.messages.ts",
      "src/gato.next.ts",
      "src/gato.proxy.ts",
      "src/features/legal/legal.config.ts",
      "src/features/partners/signup.ts",
      "src/app/[locale]/(app)/partners/page.tsx",
    ]) {
      expect({
        file,
        copied: existsSync(path.join(project, file)),
      }).toEqual({ file, copied: true });
    }
    expect(projectModules()).toMatchObject({
      partners: { manifest: { name: "partners" } },
    });
  });

  it("turns many organizations on in both env files and keeps the other variables", () => {
    for (const file of [".env.example", ".env"]) {
      writeFileSync(
        path.join(project, file),
        "AUTH_PUBLIC_SIGNUP=false\nMULTI_ORG=false\nSMTP_HOST=\n",
      );
    }

    expect(assemble("customized").status).toBe(0);

    for (const file of [".env.example", ".env"]) {
      expect(readFileSync(path.join(project, file), "utf8")).toBe(
        "AUTH_PUBLIC_SIGNUP=false\nMULTI_ORG=true\nSMTP_HOST=\n",
      );
    }
  });

  it("checks the Gato files and runs the types and the tests, without a database or a build", () => {
    expect(assemble("customized").calls).toEqual([
      "npm run gato -- generate",
      "git add -A",
      "npm run --silent gato -- doctor --files",
      "npm run typecheck",
      "npm test",
    ]);
  });

  it("refuses to run next to another fixture", () => {
    const { status, stderr, calls } = assemble("notes,customized");

    expect(status).toBe(1);
    expect(stderr).toContain("customized runs alone");
    expect(calls).toEqual([]);
  });
});
