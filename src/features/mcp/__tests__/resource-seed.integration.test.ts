import { connect, createServer, type Server, type Socket } from "node:net";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

type Auth = Awaited<typeof import("@/shared/lib/auth")>["auth"];
type Row = Record<string, unknown>;

const RESOURCE = "http://localhost:3000/api/mcp";
const PRISMA_GLOBALS = globalThis as { prisma?: unknown; authPrisma?: unknown };

function load() {
  vi.resetModules();
  return import("@/shared/lib/auth");
}

async function start(): Promise<Auth> {
  const { auth } = await load();
  await auth.$context;
  return auth;
}

async function resources(auth: Auth): Promise<Row[]> {
  const { adapter } = await auth.$context;
  return adapter.findMany<Row>({ model: "oauthResource" });
}

async function emptyResources(): Promise<void> {
  const { adapter } = await (await start()).$context;
  await adapter.deleteMany({ model: "oauthResource", where: [] });
}

async function changeResource(auth: Auth, update: Row): Promise<void> {
  const { adapter } = await auth.$context;
  await adapter.update({
    model: "oauthResource",
    where: [{ field: "identifier", value: RESOURCE }],
    update,
  });
}

function post(auth: Auth, path: string, body: Row): Promise<Response> {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify(body),
    }),
  );
}

function registerClient(auth: Auth): Promise<Response> {
  return post(auth, "/oauth2/register", {
    client_name: "Claude",
    redirect_uris: ["https://client.example/cb"],
    token_endpoint_auth_method: "none",
  });
}

const SEEDED = {
  identifier: "http://localhost:3000/api/mcp",
  allowedScopes: ["mcp:read", "offline_access"],
  accessTokenTtl: 900,
  disabled: false,
};

beforeEach(async () => {
  await resetDatabase();
  await emptyResources();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the resource stored at the start", () => {
  it("is created in an empty database with its scopes and lifetime", async () => {
    const auth = await start();

    expect(await resources(auth)).toEqual([expect.objectContaining(SEEDED)]);
  });

  it("stays one row after a second start", async () => {
    const [first] = await resources(await start());

    const after = await resources(await start());

    expect(after).toEqual([expect.objectContaining(SEEDED)]);
    expect(first?.id).toEqual(expect.any(String));
    expect(after[0]?.id).toBe(first?.id);
  });

  it("is one row when two processes start at once", async () => {
    const [table] = await prisma.$queryRaw<{ name: string }[]>`
      select tablename as name from pg_tables
      where schemaname = 'public'
        and replace(lower(tablename), '_', '') like 'oauthresource%'
    `;
    expect(table?.name).toEqual(expect.any(String));
    const { first, second } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `lock table "${table?.name}" in access exclusive mode`,
        );
        const first = await load();
        const second = await load();
        await vi.waitFor(
          async () => {
            const [waiting] = await tx.$queryRaw<{ count: number }[]>`
              select count(*)::int as count from pg_locks
              where not granted
                and database = (
                  select oid from pg_database
                  where datname = current_database()
                )
            `;
            expect(waiting?.count).toBeGreaterThanOrEqual(2);
          },
          { timeout: 8000, interval: 50 },
        );
        return { first, second };
      },
      { timeout: 15_000 },
    );
    await Promise.all([first.auth.$context, second.auth.$context]);

    expect(first.auth).not.toBe(second.auth);
    expect(await resources(second.auth)).toEqual([
      expect.objectContaining(SEEDED),
    ]);
    expect((await registerClient(first.auth)).status).toBe(201);
    expect((await registerClient(second.auth)).status).toBe(201);
  }, 20_000);

  it.each([
    ["the lifetime 60", { accessTokenTtl: 60 }],
    ["the lifetime of a day", { accessTokenTtl: 86_400 }],
    ["no lifetime", { accessTokenTtl: null }],
    ["no scopes", { allowedScopes: [] }],
    ["more scopes", { allowedScopes: ["mcp:read", "mcp:write"] }],
  ])("is repaired by the next start when it has %s", async (_label, change) => {
    await changeResource(await start(), change);

    expect(await resources(await start())).toEqual([
      expect.objectContaining(SEEDED),
    ]);
  });

  it("stays disabled when an operator disabled it", async () => {
    await changeResource(await start(), { disabled: true });

    expect(await resources(await start())).toEqual([
      expect.objectContaining({ ...SEEDED, disabled: true }),
    ]);
  });
});

describe("a start while the database is away", () => {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  const sockets = new Set<Socket>();
  let gate: Server | undefined;
  let logs: LogCapture | undefined;
  let printed: string[];
  let clients: { prisma?: unknown; authPrisma?: unknown };

  function reservePort(): Promise<number> {
    return new Promise((resolve) => {
      const probe = createServer();
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address();
        const port = typeof address === "object" && address ? address.port : 0;
        probe.close(() => resolve(port));
      });
    });
  }

  function openDatabaseAt(port: number): Promise<void> {
    const { hostname, port: databasePort } = new URL(databaseUrl);
    gate = createServer((incoming) => {
      const outgoing = connect(Number(databasePort || 5432), hostname);
      for (const socket of [incoming, outgoing]) {
        sockets.add(socket);
        socket.on("error", () => socket.destroy());
      }
      incoming.pipe(outgoing).pipe(incoming);
    });
    return new Promise((resolve) => {
      gate?.listen(port, "127.0.0.1", () => resolve());
    });
  }

  beforeEach(() => {
    clients = {
      prisma: PRISMA_GLOBALS.prisma,
      authPrisma: PRISMA_GLOBALS.authPrisma,
    };
    delete PRISMA_GLOBALS.prisma;
    delete PRISMA_GLOBALS.authPrisma;
    logs = captureLogs();
    printed = [];
    for (const method of ["error", "warn", "log", "info"] as const) {
      vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
        printed.push(
          parts
            .map((part) =>
              part instanceof Error
                ? `${part.message} ${part.stack}`
                : String(part),
            )
            .join(" "),
        );
      });
    }
  });

  afterEach(async () => {
    const opened = PRISMA_GLOBALS.prisma as typeof prisma | undefined;
    await opened?.$disconnect();
    Object.assign(PRISMA_GLOBALS, clients);
    sockets.forEach((socket) => socket.destroy());
    sockets.clear();
    gate?.close();
    gate = undefined;
    logs?.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("finishes, logs the failed seed, and stores the resource on its next use", async () => {
    const port = await reservePort();
    const away = new URL(databaseUrl);
    away.hostname = "127.0.0.1";
    away.port = String(port);
    vi.stubEnv("DATABASE_URL", away.toString());

    const auth = await start();

    const output = `${printed.join("\n")}\n${JSON.stringify(logs?.records)}`;
    expect(output).toMatch(/could not seed/i);
    expect(output).not.toContain(away.toString());
    expect(output).not.toContain(process.env.BETTER_AUTH_SECRET ?? "secret");

    await openDatabaseAt(port);
    const signIn = await post(auth, "/sign-in/email", {
      email: "nobody@example.com",
      password: "Password-123",
    });
    expect(signIn.status).toBe(401);
    expect(await resources(auth)).toEqual([]);

    expect((await registerClient(auth)).status).toBe(201);
    expect(await resources(auth)).toEqual([expect.objectContaining(SEEDED)]);
  });
});
