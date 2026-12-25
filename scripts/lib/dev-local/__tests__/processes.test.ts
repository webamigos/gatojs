import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GatoDevProcess } from "@/shared/lib/modules/gato-config-dev";
import { devProcessProblems } from "../processes";

const reports: GatoDevProcess = {
  name: "reports",
  command: "uv",
  args: ["run", "uvicorn", "app:app"],
  cwd: "services/reports",
  portEnv: "PORT",
  urlEnv: "REPORTS_SERVICE_URL",
};

const drawings: GatoDevProcess = {
  name: "drawings",
  command: "go",
  args: ["run", "."],
  cwd: "services/drawings",
  portEnv: "PORT",
  urlEnv: "DRAWINGS_SERVICE_URL",
};

describe("devProcessProblems", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dev-processes-"));
    mkdirSync(join(root, "services/reports"), { recursive: true });
    mkdirSync(join(root, "services/drawings"), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const problemsOf = (processes: GatoDevProcess[]) =>
    devProcessProblems(root, { dev: { processes } });

  it("accepts a config without dev, with an empty dev and with an empty list", () => {
    expect(devProcessProblems(root, {})).toEqual([]);
    expect(devProcessProblems(root, { dev: {} })).toEqual([]);
    expect(devProcessProblems(root, { dev: { processes: [] } })).toEqual([]);
  });

  it("accepts two processes that both take their port from PORT", () => {
    expect(problemsOf([reports, drawings])).toEqual([]);
  });

  it("accepts a process without args and cwd", () => {
    expect(
      problemsOf([
        {
          name: "reports",
          command: "uv",
          portEnv: "REPORTS_PORT",
          urlEnv: "REPORTS_SERVICE_URL",
        },
      ]),
    ).toEqual([]);
  });

  it.each([
    ["app", 'dev.processes[0].name: "app" is taken by dev:local'],
    ["worker", 'dev.processes[0].name: "worker" is taken by dev:local'],
  ])("refuses the name %s, which dev:local uses itself", (name, problem) => {
    expect(problemsOf([{ ...reports, name }])).toEqual([problem]);
  });

  it.each(["reports", "reports-2", "r", "app-2"])(
    "accepts the name %s",
    (name) => {
      expect(problemsOf([{ ...reports, name }])).toEqual([]);
    },
  );

  it.each([
    [
      "",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: ",
    ],
    [
      "App",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: App",
    ],
    [
      "my reports",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: my reports",
    ],
    [
      "2reports",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: 2reports",
    ],
    [
      "reports]",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: reports]",
    ],
    [
      "reports\n",
      "dev.processes[0].name: must be lowercase letters, digits and hyphens, starting with a letter: reports\n",
    ],
  ])("refuses the malformed name %j", (name, problem) => {
    expect(problemsOf([{ ...reports, name }])).toEqual([problem]);
  });

  it("refuses the second process with the same name", () => {
    expect(problemsOf([reports, { ...drawings, name: "reports" }])).toEqual([
      "dev.processes[1].name: duplicates reports",
    ]);
  });

  it.each(["", "  "])("refuses the blank command %j", (command) => {
    expect(problemsOf([{ ...reports, command }])).toEqual([
      "dev.processes.reports.command: must not be blank",
    ]);
  });

  it.each([
    [
      "",
      "dev.processes.reports.portEnv: must be an environment variable name such as PORT: ",
    ],
    [
      "REPORTS-PORT",
      "dev.processes.reports.portEnv: must be an environment variable name such as PORT: REPORTS-PORT",
    ],
    [
      "1PORT",
      "dev.processes.reports.portEnv: must be an environment variable name such as PORT: 1PORT",
    ],
    [
      "port",
      "dev.processes.reports.portEnv: must be an environment variable name such as PORT: port",
    ],
    [
      "PORT=1",
      "dev.processes.reports.portEnv: must be an environment variable name such as PORT: PORT=1",
    ],
  ])("refuses the portEnv %j", (portEnv, problem) => {
    expect(problemsOf([{ ...reports, portEnv }])).toEqual([problem]);
  });

  it.each([
    [
      "",
      "dev.processes.reports.urlEnv: must be an environment variable name such as REPORTS_SERVICE_URL: ",
    ],
    [
      "REPORTS SERVICE_URL",
      "dev.processes.reports.urlEnv: must be an environment variable name such as REPORTS_SERVICE_URL: REPORTS SERVICE_URL",
    ],
    [
      "reports_url",
      "dev.processes.reports.urlEnv: must be an environment variable name such as REPORTS_SERVICE_URL: reports_url",
    ],
  ])("refuses the urlEnv %j", (urlEnv, problem) => {
    expect(problemsOf([{ ...reports, urlEnv }])).toEqual([problem]);
  });

  it.each([
    ["PORT", "dev.processes.reports.urlEnv: PORT is set by dev:local"],
    ["APP_URL", "dev.processes.reports.urlEnv: APP_URL is set by dev:local"],
    [
      "DATABASE_URL",
      "dev.processes.reports.urlEnv: DATABASE_URL is set by dev:local",
    ],
    ["SMTP_URL", "dev.processes.reports.urlEnv: SMTP_URL is set by dev:local"],
    [
      "REDIS_URL",
      "dev.processes.reports.urlEnv: REDIS_URL is set by dev:local",
    ],
    [
      "S3_ENDPOINT",
      "dev.processes.reports.urlEnv: S3_ENDPOINT is set by dev:local",
    ],
    [
      "COMPOSE_PROJECT_NAME",
      "dev.processes.reports.urlEnv: COMPOSE_PROJECT_NAME is set by dev:local",
    ],
  ])("refuses the urlEnv %s", (urlEnv, problem) => {
    expect(problemsOf([{ ...reports, urlEnv }])).toEqual([problem]);
  });

  it.each([
    [
      "DATABASE_URL",
      "dev.processes.reports.portEnv: DATABASE_URL is set by dev:local",
    ],
    ["APP_URL", "dev.processes.reports.portEnv: APP_URL is set by dev:local"],
    ["DB_PORT", "dev.processes.reports.portEnv: DB_PORT is set by dev:local"],
    [
      "MAILPIT_UI_PORT",
      "dev.processes.reports.portEnv: MAILPIT_UI_PORT is set by dev:local",
    ],
    [
      "MAILPIT_SMTP_PORT",
      "dev.processes.reports.portEnv: MAILPIT_SMTP_PORT is set by dev:local",
    ],
    [
      "REDIS_PORT",
      "dev.processes.reports.portEnv: REDIS_PORT is set by dev:local",
    ],
    [
      "MINIO_PORT",
      "dev.processes.reports.portEnv: MINIO_PORT is set by dev:local",
    ],
    [
      "MINIO_CONSOLE_PORT",
      "dev.processes.reports.portEnv: MINIO_CONSOLE_PORT is set by dev:local",
    ],
  ])("refuses the portEnv %s", (portEnv, problem) => {
    expect(problemsOf([{ ...reports, portEnv }])).toEqual([problem]);
  });

  it("refuses two processes that write their URL to the same variable", () => {
    expect(
      problemsOf([reports, { ...drawings, urlEnv: "REPORTS_SERVICE_URL" }]),
    ).toEqual([
      "dev.processes.drawings.urlEnv: REPORTS_SERVICE_URL is already used by reports",
    ]);
  });

  it.each([
    [
      "..",
      "dev.processes.reports.cwd: must be a folder inside the project, relative to its root: ..",
    ],
    [
      "../reports",
      "dev.processes.reports.cwd: must be a folder inside the project, relative to its root: ../reports",
    ],
    [
      "services/../../reports",
      "dev.processes.reports.cwd: must be a folder inside the project, relative to its root: services/../../reports",
    ],
    [
      "/",
      "dev.processes.reports.cwd: must be a folder inside the project, relative to its root: /",
    ],
    [
      "/services/reports",
      "dev.processes.reports.cwd: must be a folder inside the project, relative to its root: /services/reports",
    ],
  ])("refuses the cwd %s, which leaves the project", (cwd, problem) => {
    expect(problemsOf([{ ...reports, cwd }])).toEqual([problem]);
  });

  it("refuses an existing folder next to the project that starts with the project's name", () => {
    const neighbour = `${root}-reports`;
    mkdirSync(neighbour);
    try {
      expect(
        problemsOf([{ ...reports, cwd: `../${basename(neighbour)}` }]),
      ).toEqual([
        `dev.processes.reports.cwd: must be a folder inside the project, relative to its root: ../${basename(neighbour)}`,
      ]);
    } finally {
      rmSync(neighbour, { recursive: true, force: true });
    }
  });

  it("accepts the root, a path that comes back into the project and a folder whose name starts with two dots", () => {
    mkdirSync(join(root, "..reports"));
    expect(
      problemsOf([
        { ...reports, cwd: "." },
        { ...drawings, cwd: "services/../services/drawings" },
        {
          name: "third",
          command: "go",
          cwd: "..reports",
          portEnv: "PORT",
          urlEnv: "THIRD_URL",
        },
      ]),
    ).toEqual([]);
  });

  it("refuses a cwd that does not exist", () => {
    expect(problemsOf([{ ...reports, cwd: "services/missing" }])).toEqual([
      "dev.processes.reports.cwd: folder not found: services/missing",
    ]);
  });

  it("refuses a cwd that is a file", () => {
    writeFileSync(join(root, "services/main.py"), "");
    expect(problemsOf([{ ...reports, cwd: "services/main.py" }])).toEqual([
      "dev.processes.reports.cwd: folder not found: services/main.py",
    ]);
  });

  it("reports every problem of every process", () => {
    const problems = problemsOf([
      { ...reports, command: "", portEnv: "a b" },
      { ...drawings, urlEnv: "DATABASE_URL", cwd: "nope" },
    ]);
    expect(problems).toHaveLength(4);
    expect(problems).toEqual(
      expect.arrayContaining([
        "dev.processes.reports.command: must not be blank",
        "dev.processes.reports.portEnv: must be an environment variable name such as PORT: a b",
        "dev.processes.drawings.urlEnv: DATABASE_URL is set by dev:local",
        "dev.processes.drawings.cwd: folder not found: nope",
      ]),
    );
  });
});
