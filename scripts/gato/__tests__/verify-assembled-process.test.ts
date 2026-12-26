// @vitest-environment node
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const tsx = pathToFileURL(
  path.join(repoRoot, "node_modules/tsx/dist/loader.mjs"),
).href;

const FAILING_CREATE = "process.exit(3);";

const SLEEPING_CREATE = `
import fs from "node:fs";
fs.writeFileSync(process.env.CREATE_PID_FILE, String(process.pid));
setInterval(() => {}, 1000);
`;

const PASSING_CREATE = `
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const project = process.argv[3];
const bin = path.join(project, "node_modules/.bin");
fs.mkdirSync(bin, { recursive: true });
fs.writeFileSync(path.join(bin, "prisma"), "#!/bin/sh\\nexit 0\\n", { mode: 0o755 });
fs.writeFileSync(
  path.join(project, "package.json"),
  JSON.stringify({
    name: "matrix-app",
    scripts: { gato: "node --version", lint: "node --version", verify: "npm run lint" },
  }),
);
execFileSync("git", ["init", "--quiet"], { cwd: project });
`;

describe("verify-assembled.ts with a replaced gato create", () => {
  let sandbox: string;
  let temporary: string;
  let pidFile: string;

  const start = (createSource: string) => {
    fs.writeFileSync(path.join(sandbox, ".gato/bin/gato.mjs"), createSource);
    const child = spawn(
      process.execPath,
      [
        "--import",
        tsx,
        path.join(sandbox, "scripts/gato/verify-assembled.ts"),
        "core",
      ],
      {
        cwd: sandbox,
        env: { ...process.env, TMPDIR: temporary, CREATE_PID_FILE: pidFile },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const chunks: string[] = [];
    child.stdout.on("data", (chunk) => chunks.push(String(chunk)));
    child.stderr.on("data", (chunk) => chunks.push(String(chunk)));
    return {
      child,
      closed: once(child, "close"),
      output: () => chunks.join(""),
    };
  };

  const projectDirectories = () =>
    fs
      .readdirSync(temporary)
      .filter((entry) => entry.startsWith("gato-assembled-"));

  beforeEach(() => {
    sandbox = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "assembled-script-")),
    );
    temporary = path.join(sandbox, "tmp");
    pidFile = path.join(sandbox, "create.pid");
    fs.mkdirSync(temporary);
    fs.mkdirSync(path.join(sandbox, ".gato/bin"), { recursive: true });
    fs.mkdirSync(path.join(sandbox, "scripts/gato"), { recursive: true });
    fs.cpSync(
      path.join(repoRoot, "scripts/gato/lib"),
      path.join(sandbox, "scripts/gato/lib"),
      { recursive: true },
    );
    fs.copyFileSync(
      path.join(repoRoot, "scripts/gato/verify-assembled.ts"),
      path.join(sandbox, "scripts/gato/verify-assembled.ts"),
    );
  });

  afterEach(() => {
    const pid = fs.existsSync(pidFile)
      ? Number(fs.readFileSync(pidFile, "utf8"))
      : 0;
    if (pid > 0) {
      try {
        process.kill(pid, "SIGKILL");
      } catch (error) {
        expect(error).toMatchObject({ code: "ESRCH" });
      }
    }
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it("removes the project directories when every step passes", async () => {
    const { closed, output } = start(PASSING_CREATE);
    const [code] = await closed;
    expect(output()).not.toContain("FAILED");
    expect(code).toBe(0);
    expect(projectDirectories()).toEqual([]);
  }, 60_000);

  it("keeps the project directory and prints its path after a failure", async () => {
    const { closed, output } = start(FAILING_CREATE);
    const [code] = await closed;
    expect(code).toBe(1);
    expect(projectDirectories()).toHaveLength(1);
    expect(output()).toContain(
      path.join(temporary, projectDirectories()[0] ?? "missing"),
    );
  }, 60_000);

  it("stops the running step and does not report success on SIGTERM", async () => {
    const { child, closed } = start(SLEEPING_CREATE);
    const createPid = await vi.waitFor(
      () => {
        const pid = Number(fs.readFileSync(pidFile, "utf8"));
        expect(pid).toBeGreaterThan(0);
        return pid;
      },
      { timeout: 20_000, interval: 50 },
    );
    child.kill("SIGTERM");
    const [code] = await closed;
    expect(code).not.toBe(0);
    await vi.waitFor(
      () => expect(() => process.kill(createPid, 0)).toThrow("ESRCH"),
      { timeout: 5_000, interval: 50 },
    );
  }, 60_000);
});
