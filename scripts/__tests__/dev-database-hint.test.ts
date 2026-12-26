// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  databaseTarget,
  devDatabaseHint,
  main,
  probePort,
} from "../dev-database-hint";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

async function listenOnFreePort(): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("no port");
  }
  return address.port;
}

async function closedPort(): Promise<number> {
  const port = await listenOnFreePort();
  await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
  return port;
}

describe("databaseTarget", () => {
  it("reads host and port from the url", () => {
    expect(databaseTarget("postgresql://localhost:5470/db")).toEqual({
      host: "localhost",
      port: 5470,
    });
  });

  it("defaults to port 5432 when the url has none", () => {
    expect(databaseTarget("postgresql://db.example.com/app")).toEqual({
      host: "db.example.com",
      port: 5432,
    });
  });

  it("ignores the user and query string", () => {
    expect(
      databaseTarget("postgresql://app@db.internal:6543/app?schema=x"),
    ).toEqual({ host: "db.internal", port: 6543 });
  });

  it("returns null for an undefined url", () => {
    expect(databaseTarget(undefined)).toBeNull();
  });

  it("returns null for an empty url", () => {
    expect(databaseTarget("")).toBeNull();
  });

  it("returns null for an unparsable url", () => {
    expect(databaseTarget("not a url")).toBeNull();
  });

  it("returns null when the url has no host", () => {
    expect(databaseTarget("postgresql:///app")).toBeNull();
  });

  test.prop([
    fc.domain(),
    fc.integer({ min: 1, max: 65535 }).filter((port) => port !== 5432),
  ])("round-trips any valid host and explicit port", (host, port) => {
    expect(databaseTarget(`postgresql://${host}:${port}/app`)).toEqual({
      host,
      port,
    });
  });

  test.prop([fc.domain()])(
    "uses 5432 for any valid host without port",
    (host) => {
      expect(databaseTarget(`postgresql://${host}/app`)).toEqual({
        host,
        port: 5432,
      });
    },
  );
});

describe("devDatabaseHint", () => {
  it("tells to start PostgreSQL or the Docker stack when localhost:5432 is unreachable", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5432 }, false, undefined),
    ).toBe(
      "No database at localhost:5432 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local",
    );
  });

  it("says nothing when localhost:5432 is reachable", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5432 }, true, undefined),
    ).toBeNull();
  });

  it("tells how to start the stack when the database is unreachable", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5470 }, false, undefined),
    ).toBe(
      "No database at localhost:5470 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local",
    );
  });

  it("names the configured host and port", () => {
    expect(
      devDatabaseHint({ host: "db.example.com", port: 5432 }, false, undefined),
    ).toBe(
      "No database at db.example.com:5432 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local",
    );
  });

  it("says nothing when the database is reachable", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5470 }, true, undefined),
    ).toBeNull();
  });

  it("tells to start this project's database with docker compose when a Compose project is set", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5432 }, false, "acme-x1y2z3"),
    ).toBe(
      "No database at localhost:5432 (DATABASE_URL in .env). Start it with: docker compose up -d db",
    );
  });

  it("names the configured port in the docker compose hint", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5433 }, false, "acme-x1y2z3"),
    ).toBe(
      "No database at localhost:5433 (DATABASE_URL in .env). Start it with: docker compose up -d db",
    );
  });

  it("says nothing when the database is reachable and a Compose project is set", () => {
    expect(
      devDatabaseHint({ host: "localhost", port: 5432 }, true, "acme-x1y2z3"),
    ).toBeNull();
  });

  it("points to dev:local for an empty Compose project", () => {
    expect(devDatabaseHint({ host: "localhost", port: 5432 }, false, "")).toBe(
      "No database at localhost:5432 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local",
    );
  });

  it("says nothing without a target", () => {
    expect(devDatabaseHint(null, false, undefined)).toBeNull();
  });
});

describe("probePort", () => {
  it("is true for a listening port", async () => {
    const port = await listenOnFreePort();
    expect(await probePort({ host: "127.0.0.1", port }, 300)).toBe(true);
  });

  it("is false for a closed port", async () => {
    const port = await closedPort();
    expect(await probePort({ host: "127.0.0.1", port }, 300)).toBe(false);
  });
});

describe("main", () => {
  const NO_ENV_FILE =
    "There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.";

  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dev-database-hint-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function collect() {
    const lines: string[] = [];
    return { lines, error: (message: string) => lines.push(message) };
  }

  it("prints the hint and exits 0 when the database is closed", async () => {
    const port = await closedPort();
    const { lines, error } = collect();
    const code = await main({
      root,
      env: { DATABASE_URL: `postgresql://127.0.0.1:${port}/db` },
      probe: (target) => probePort(target, 300),
      error,
    });
    expect(code).toBe(0);
    expect(lines).toEqual([
      `No database at 127.0.0.1:${port} (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local`,
    ]);
  });

  it("prints nothing when the database is reachable", async () => {
    const port = await listenOnFreePort();
    const { lines, error } = collect();
    const code = await main({
      root,
      env: { DATABASE_URL: `postgresql://127.0.0.1:${port}/db` },
      probe: (target) => probePort(target, 300),
      error,
    });
    expect(code).toBe(0);
    expect(lines).toEqual([]);
  });

  it("prints the docker compose hint when the env names a Compose project", async () => {
    const { lines, error } = collect();
    const code = await main({
      root,
      env: {
        DATABASE_URL: "postgresql://localhost:5432/db",
        COMPOSE_PROJECT_NAME: "acme-x1y2z3",
      },
      probe: async () => false,
      error,
    });
    expect(code).toBe(0);
    expect(lines).toEqual([
      "No database at localhost:5432 (DATABASE_URL in .env). Start it with: docker compose up -d db",
    ]);
  });

  it("prints the dev:local hint when the env has no Compose project", async () => {
    const { lines, error } = collect();
    await main({
      root,
      env: { DATABASE_URL: "postgresql://localhost:5432/db" },
      probe: async () => false,
      error,
    });
    expect(lines).toEqual([
      "No database at localhost:5432 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local",
    ]);
  });

  it("exits 0 without printing when the probe throws", async () => {
    const { lines, error } = collect();
    const code = await main({
      root,
      env: { DATABASE_URL: "postgresql://localhost:5470/db" },
      probe: async () => {
        throw new Error("boom");
      },
      error,
    });
    expect(code).toBe(0);
    expect(lines).toEqual([]);
  });

  it("exits 0 without probing for a malformed url", async () => {
    const { lines, error } = collect();
    let probed = false;
    const code = await main({
      root,
      env: { DATABASE_URL: "not a url" },
      probe: async () => {
        probed = true;
        return false;
      },
      error,
    });
    expect(code).toBe(0);
    expect(probed).toBe(false);
    expect(lines).toEqual([]);
  });

  it.each([
    ["missing", {}],
    ["empty", { DATABASE_URL: "" }],
  ])(
    "tells how to get a .env without probing when DATABASE_URL is %s and there is no file",
    async (_name, env) => {
      const { lines, error } = collect();
      let probed = false;
      const code = await main({
        root,
        env,
        probe: async () => {
          probed = true;
          return false;
        },
        error,
      });
      expect(code).toBe(0);
      expect(probed).toBe(false);
      expect(lines).toEqual([NO_ENV_FILE]);
    },
  );

  it.each([".env", ".env.local"])(
    "exits 0 without printing or probing when %s has no DATABASE_URL",
    async (file) => {
      writeFileSync(join(root, file), "APP_URL=http://localhost:3000\n");
      const { lines, error } = collect();
      let probed = false;
      const code = await main({
        root,
        env: {},
        probe: async () => {
          probed = true;
          return false;
        },
        error,
      });
      expect(code).toBe(0);
      expect(probed).toBe(false);
      expect(lines).toEqual([]);
    },
  );
});
