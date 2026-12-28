// @vitest-environment node
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const TIMEOUT = 60_000;

const HINT =
  "There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.";

const NOT_CONTACTED = "DATABASE_URL is not set, so no database was contacted.";

// WHY: without DATABASE_URL the PostgreSQL client falls back to PGHOST and PGPORT, and then to a server
// on localhost:5432. Nothing listens on port 1, so these scripts never reach a database of this machine.
const CLOSED_DATABASE = { PGHOST: "127.0.0.1", PGPORT: "1" };
const CLOSED_DATABASE_URL = "postgresql://127.0.0.1:1/x";

const ADMIN_CREATE: [string, string[]] = [
  "admin-create.ts",
  ["--email", "a@example.com", "--password", "long-enough-password"],
];
const SCRIPTS_WITH_PRISMA_ONLY: [string, string[]][] = [
  ["admin-remove.ts", ["--email", "a@example.com", "--yes"]],
  ["admin-reset-two-factor.ts", ["--email", "a@example.com", "--yes"]],
  ["setup-organizations.ts", []],
];
const ADMIN_IMPORT_USERS: [string, string[]] = [
  "admin-import-users.ts",
  [
    "--file",
    "people.json",
    "--organization",
    "acme",
    "--actor",
    "a@example.com",
  ],
];
const SCRIPTS = [ADMIN_CREATE, ADMIN_IMPORT_USERS, ...SCRIPTS_WITH_PRISMA_ONLY];

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "without-env-file-"));
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

async function run(
  script: string,
  args: string[],
  env: Record<string, string> = {},
) {
  const child = spawn(
    path.join(repoRoot, "node_modules/.bin/tsx"),
    [
      "--tsconfig",
      path.join(repoRoot, "tsconfig.json"),
      path.join(repoRoot, "scripts", script),
      ...args,
    ],
    {
      cwd: folder,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NO_COLOR: "1",
        ...CLOSED_DATABASE,
        ...env,
      } as unknown as NodeJS.ProcessEnv,
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    stdout += text;
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    stderr += text;
  });
  const [status] = (await once(child, "close")) as [number | null];
  return {
    status,
    stdout,
    stderr,
    errorLines: stderr.split("\n").filter((line) => line.trim() !== ""),
  };
}

async function withListener<T>(action: (port: number) => Promise<T>) {
  let connections = 0;
  const server = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const result = await action((server.address() as AddressInfo).port);
  server.close();
  await once(server, "close");
  return { connections, result };
}

describe("a script on the database", { timeout: TIMEOUT }, () => {
  it("admin-create.ts names the invalid variables and then prints the hint in a folder without .env", async () => {
    const { status, errorLines } = await run(...ADMIN_CREATE);

    expect(errorLines.at(-2)).toMatch(
      /^Invalid environment variables: DATABASE_URL: /,
    );
    expect(errorLines.at(-1)).toBe(HINT);
    expect(errorLines.filter((line) => line === HINT)).toHaveLength(1);
    expect(status).toBe(1);
  });

  it.each(SCRIPTS_WITH_PRISMA_ONLY)(
    "%s says that it contacted no database and prints the hint in a folder without .env",
    async (script, args) => {
      const { status, stderr } = await run(script, args);

      expect(stderr).toBe(`${NOT_CONTACTED}\n${HINT}\n`);
      expect(status).toBe(1);
    },
  );

  it("setup-organizations.ts takes an empty DATABASE_URL of the shell for an unset one", async () => {
    const { status, stderr } = await run("setup-organizations.ts", [], {
      DATABASE_URL: "",
    });

    expect(stderr).toBe(`${NOT_CONTACTED}\n${HINT}\n`);
    expect(status).toBe(1);
  });

  describe.each([
    ["has no DATABASE_URL", "APP_URL=http://localhost:3000\n"],
    ["has an empty DATABASE_URL", "DATABASE_URL=\n"],
    ["has a DATABASE_URL of spaces", 'DATABASE_URL="  "\n'],
  ])("when .env %s", (_name, content) => {
    it.each(SCRIPTS_WITH_PRISMA_ONLY)(
      "%s says only that it contacted no database",
      async (script, args) => {
        fs.writeFileSync(path.join(folder, ".env"), content);

        const { status, stderr } = await run(script, args);

        expect(stderr).toBe(`${NOT_CONTACTED}\n`);
        expect(status).toBe(1);
      },
    );
  });

  describe.each<[string, string | null]>([
    ["without .env", null],
    ["with an empty DATABASE_URL in .env", "DATABASE_URL=\n"],
  ])("%s", (_name, content) => {
    it.each(SCRIPTS)(
      "%s does not connect to the default server of the PostgreSQL client",
      async (script, args) => {
        if (content !== null) {
          fs.writeFileSync(path.join(folder, ".env"), content);
        }
        const { connections, result } = await withListener((port) =>
          run(script, args, { PGPORT: String(port) }),
        );

        expect(connections).toBe(0);
        expect(result.status).toBe(1);
      },
    );
  });

  describe.each(["the shell", ".env"])("with DATABASE_URL in %s", (place) => {
    it.each(SCRIPTS_WITH_PRISMA_ONLY)(
      "%s goes on and connects to that database",
      async (script, args) => {
        const { connections, result } = await withListener((port) => {
          const url = `postgresql://127.0.0.1:${port}/x`;
          if (place === "the shell") {
            return run(script, args, { DATABASE_URL: url });
          }
          fs.writeFileSync(path.join(folder, ".env"), `DATABASE_URL=${url}\n`);
          return run(script, args);
        });

        expect(connections).toBeGreaterThan(0);
        expect(result.stderr).not.toContain("DATABASE_URL is not set");
        expect(result.status).toBe(1);
      },
    );
  });

  it("admin-import-users.ts gives its flags to the command and ends with the exit code of the command", async () => {
    const env = {
      DATABASE_URL: CLOSED_DATABASE_URL,
      REDIS_URL: "redis://127.0.0.1:1",
      APP_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "script-secret-".padEnd(48, "x"),
      EMAIL_FROM: "Gato Test <noreply@example.com>",
      API_KEY_PEPPER: "script-pepper-".padEnd(48, "x"),
      ENCRYPTION_MASTER_KEY: "1f".repeat(32),
      STORAGE_PROVIDER: "local",
    };

    const { status, stderr } = await run(
      "admin-import-users.ts",
      [...ADMIN_IMPORT_USERS[1], "--target", "127.0.0.1:1/other"],
      env,
    );

    expect(stderr).toContain(
      "--target is 127.0.0.1:1/other, but DATABASE_URL is 127.0.0.1:1/x",
    );
    expect(status).toBe(1);
  });

  it.each(SCRIPTS)(
    "%s fails without the hint when .env has a wrong APP_URL",
    async (script, args) => {
      fs.writeFileSync(
        path.join(folder, ".env"),
        `DATABASE_URL=${CLOSED_DATABASE_URL}\nAPP_URL=not-a-url\n`,
      );

      const { status, stderr } = await run(script, args);

      expect(stderr).not.toBe("");
      expect(stderr).not.toContain("DATABASE_URL is not set");
      expect(stderr).not.toContain("There is no .env file");
      expect(status).toBe(1);
    },
  );

  it.each(SCRIPTS)(
    "%s fails without the hint when the shell sets DATABASE_URL",
    async (script, args) => {
      const { status, stderr } = await run(script, args, {
        DATABASE_URL: CLOSED_DATABASE_URL,
      });

      expect(stderr).not.toBe("");
      expect(stderr).not.toContain("DATABASE_URL is not set");
      expect(stderr).not.toContain("There is no .env file");
      expect(status).toBe(1);
    },
  );
});

describe("the check before npm run dev", { timeout: TIMEOUT }, () => {
  it("prints the hint on stderr and lets dev start in a folder without .env", async () => {
    const { status, stdout, stderr } = await run("dev-database-hint.ts", []);

    expect(stderr).toBe(`${HINT}\n`);
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  it("keeps the database text when .env names a database that does not answer", async () => {
    fs.writeFileSync(
      path.join(folder, ".env"),
      `DATABASE_URL=${CLOSED_DATABASE_URL}\n`,
    );

    const { status, stderr } = await run("dev-database-hint.ts", []);

    expect(stderr).toBe(
      "No database at 127.0.0.1:1 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local\n",
    );
    expect(status).toBe(0);
  });
});
