import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import { planAppPorts } from "../app-ports";

type Env = Record<string, string | undefined>;

const plan = ({
  file = {},
  shell = {},
  hasWorker = false,
  usedPorts = [],
  busy = [],
}: {
  file?: Env;
  shell?: Env;
  hasWorker?: boolean;
  usedPorts?: number[];
  busy?: number[];
}) =>
  planAppPorts({
    env: { ...file, ...shell },
    shellEnv: shell,
    hasWorker,
    usedPorts,
    isFree: async (port) => !busy.includes(port),
  });

const LOCAL = { APP_URL: "http://localhost:3000" };

describe("planAppPorts for the app", () => {
  it("keeps a free port and changes nothing", async () => {
    expect(await plan({ file: LOCAL })).toMatchObject({
      appPort: 3000,
      workerPort: null,
      appUrl: "http://localhost:3000",
      appEnv: {},
      notes: [],
    });
  });

  it("moves to the next free port and tells the app its new address", async () => {
    expect(await plan({ file: LOCAL, busy: [3000, 3001] })).toMatchObject({
      appPort: 3002,
      appUrl: "http://localhost:3002",
      appEnv: { APP_URL: "http://localhost:3002" },
      notes: [
        "Port 3000 is busy: the app uses 3002 this time. APP_URL in .env is not changed.",
      ],
    });
  });

  it("moves a busy PORT of .env", async () => {
    expect(
      await plan({
        file: { PORT: "3005", APP_URL: "http://localhost:3005" },
        busy: [3005],
      }),
    ).toMatchObject({
      appPort: 3006,
      appEnv: { APP_URL: "http://localhost:3006" },
    });
  });

  it("does not take an empty PORT of the shell for a choice", async () => {
    expect(
      await plan({ file: LOCAL, shell: { PORT: "" }, busy: [3000] }),
    ).toMatchObject({ appPort: 3001, appUrl: "http://localhost:3001" });
  });

  it("gives the app the address of the PORT of the shell, without a note", async () => {
    expect(await plan({ file: LOCAL, shell: { PORT: "3970" } })).toMatchObject({
      appPort: 3970,
      appUrl: "http://localhost:3970",
      appEnv: { APP_URL: "http://localhost:3970" },
      notes: [],
    });
  });

  it("corrects APP_URL when .env names another port in PORT", async () => {
    expect(await plan({ file: { ...LOCAL, PORT: "3005" } })).toMatchObject({
      appPort: 3005,
      appUrl: "http://localhost:3005",
      appEnv: { APP_URL: "http://localhost:3005" },
      notes: [],
    });
  });

  it("adds the port to a local APP_URL without one", async () => {
    expect(await plan({ file: { APP_URL: "http://localhost" } })).toMatchObject(
      {
        appPort: 3000,
        appUrl: "http://localhost:3000",
        appEnv: { APP_URL: "http://localhost:3000" },
        notes: [],
      },
    );
  });

  it("keeps the host 127.0.0.1 after a move", async () => {
    expect(
      await plan({ file: { APP_URL: "http://127.0.0.1:3000" }, busy: [3000] }),
    ).toMatchObject({
      appPort: 3001,
      appUrl: "http://127.0.0.1:3001",
      appEnv: { APP_URL: "http://127.0.0.1:3001" },
    });
  });

  it("does not invent APP_URL when it is missing and the port is free", async () => {
    expect(await plan({})).toMatchObject({
      appPort: 3000,
      appUrl: "http://localhost:3000",
      appEnv: {},
      notes: [],
    });
  });

  it("prints the port of the shell when APP_URL is missing", async () => {
    expect(await plan({ shell: { PORT: "3970" } })).toMatchObject({
      appPort: 3970,
      appUrl: "http://localhost:3970",
    });
  });

  it("refuses a busy PORT of the shell, also when .env has the same one", async () => {
    await expect(
      plan({
        file: { ...LOCAL, PORT: "3970" },
        shell: { PORT: "3970" },
        busy: [3970],
      }),
    ).rejects.toThrow(
      /^Port 3970 is busy\. Stop the program that uses it, or set another PORT\.$/,
    );
  });

  it("refuses a PORT of the shell that a container of the project uses", async () => {
    await expect(
      plan({ file: LOCAL, shell: { PORT: "5432" }, usedPorts: [5432] }),
    ).rejects.toThrow(
      /^Port 5432 is busy\. Stop the program that uses it, or set another PORT\.$/,
    );
  });

  it.each([
    "https://demo.example.test",
    "http://demo.example.test:3000",
    "https://localhost:3000",
  ])("refuses to move away from the port behind %s", async (APP_URL) => {
    await expect(plan({ file: { APP_URL }, busy: [3000] })).rejects.toThrow(
      /^Port 3000 is busy\. Stop the program that uses it, or set another PORT\.$/,
    );
  });

  it.each(["https://demo.example.test", "https://localhost:3000"])(
    "never rewrites %s, also with a PORT of the shell",
    async (APP_URL) => {
      expect(
        await plan({ file: { APP_URL }, shell: { PORT: "3970" } }),
      ).toMatchObject({
        appPort: 3970,
        appUrl: APP_URL,
        appEnv: {},
        notes: [],
      });
    },
  );

  it("refuses to move when the shell replaces a local APP_URL with a tunnel", async () => {
    await expect(
      plan({
        file: LOCAL,
        shell: { APP_URL: "https://demo.example.test" },
        busy: [3000],
      }),
    ).rejects.toThrow("Port 3000 is busy.");
  });

  it("does not move to a port of a container, even when it still looks free", async () => {
    expect(
      await plan({ file: LOCAL, busy: [3000], usedPorts: [3001] }),
    ).toMatchObject({ appPort: 3002, appUrl: "http://localhost:3002" });
  });
});

describe("planAppPorts for the worker", () => {
  it("keeps a free port and changes nothing", async () => {
    expect(await plan({ file: LOCAL, hasWorker: true })).toEqual({
      appPort: 3000,
      workerPort: 3100,
      appUrl: "http://localhost:3000",
      appEnv: {},
      workerEnv: {},
      notes: [],
    });
  });

  it("moves to the next free port without touching the app", async () => {
    expect(await plan({ file: LOCAL, hasWorker: true, busy: [3100] })).toEqual({
      appPort: 3000,
      workerPort: 3101,
      appUrl: "http://localhost:3000",
      appEnv: {},
      workerEnv: { JOBS_WORKER_PORT: "3101" },
      notes: ["Port 3100 is busy: the worker uses 3101 this time."],
    });
  });

  it("gives the worker the new address of the app", async () => {
    expect(
      await plan({ file: LOCAL, hasWorker: true, busy: [3000] }),
    ).toMatchObject({
      appEnv: { APP_URL: "http://localhost:3001" },
      workerPort: 3100,
      workerEnv: { APP_URL: "http://localhost:3001" },
    });
  });

  it("does not take the port that the app has just taken", async () => {
    expect(
      await plan({
        file: { APP_URL: "http://localhost:3099" },
        hasWorker: true,
        busy: [3099],
      }),
    ).toMatchObject({
      appPort: 3100,
      workerPort: 3101,
      appEnv: { APP_URL: "http://localhost:3100" },
      workerEnv: {
        APP_URL: "http://localhost:3100",
        JOBS_WORKER_PORT: "3101",
      },
    });
  });

  it("does not take a port of a container", async () => {
    expect(
      await plan({ file: LOCAL, hasWorker: true, usedPorts: [3100, 3101] }),
    ).toMatchObject({
      workerPort: 3102,
      workerEnv: { JOBS_WORKER_PORT: "3102" },
    });
  });

  it("moves a busy JOBS_WORKER_PORT of .env", async () => {
    expect(
      await plan({
        file: { ...LOCAL, JOBS_WORKER_PORT: "3200" },
        hasWorker: true,
        busy: [3200],
      }),
    ).toMatchObject({
      workerPort: 3201,
      workerEnv: { JOBS_WORKER_PORT: "3201" },
      notes: ["Port 3200 is busy: the worker uses 3201 this time."],
    });
  });

  it("treats an empty JOBS_WORKER_PORT as the default 3100", async () => {
    expect(
      await plan({
        file: { ...LOCAL, JOBS_WORKER_PORT: "" },
        hasWorker: true,
        busy: [3100],
      }),
    ).toMatchObject({ workerEnv: { JOBS_WORKER_PORT: "3101" } });
  });

  it("does not take the port that the shell gives to the app", async () => {
    expect(
      await plan({ file: LOCAL, shell: { PORT: "3100" }, hasWorker: true }),
    ).toEqual({
      appPort: 3100,
      workerPort: 3101,
      appUrl: "http://localhost:3100",
      appEnv: { APP_URL: "http://localhost:3100" },
      workerEnv: {
        APP_URL: "http://localhost:3100",
        JOBS_WORKER_PORT: "3101",
      },
      notes: ["Port 3100 is busy: the worker uses 3101 this time."],
    });
  });

  it.each([
    { JOBS_WORKER_PORT: "1", workerPort: 1 },
    { JOBS_WORKER_PORT: "65535", workerPort: 65535 },
    { JOBS_WORKER_PORT: " 3200 ", workerPort: 3200 },
  ])(
    "accepts the worker port $JOBS_WORKER_PORT",
    async ({ JOBS_WORKER_PORT, workerPort }) => {
      expect(
        await plan({ file: { ...LOCAL, JOBS_WORKER_PORT }, hasWorker: true }),
      ).toMatchObject({ workerPort, workerEnv: {}, notes: [] });
    },
  );

  it("moves from a busy worker port written with spaces around it", async () => {
    expect(
      await plan({
        file: { ...LOCAL, JOBS_WORKER_PORT: " 3200 " },
        hasWorker: true,
        busy: [3200],
      }),
    ).toMatchObject({
      workerPort: 3201,
      workerEnv: { JOBS_WORKER_PORT: "3201" },
      notes: ["Port 3200 is busy: the worker uses 3201 this time."],
    });
  });

  it("treats a JOBS_WORKER_PORT of only spaces as the default 3100", async () => {
    expect(
      await plan({
        file: { ...LOCAL, JOBS_WORKER_PORT: "  " },
        hasWorker: true,
      }),
    ).toMatchObject({ workerPort: 3100, workerEnv: {} });
  });

  it.each(["abc", "70000", "3100x", "x3100", "0", "65536", "0x10"])(
    "leaves the wrong JOBS_WORKER_PORT %s to the worker",
    async (JOBS_WORKER_PORT) => {
      expect(
        await plan({
          file: { ...LOCAL, JOBS_WORKER_PORT },
          hasWorker: true,
          busy: [0, 16, 3100],
        }),
      ).toEqual({
        appPort: 3000,
        workerPort: null,
        appUrl: "http://localhost:3000",
        appEnv: {},
        workerEnv: {},
        notes: [],
      });
    },
  );

  it("does not look at the port of a worker that is not installed", async () => {
    const isFree = vi.fn(async (port: number) => port !== 3100);
    const { workerPort, notes } = await planAppPorts({
      env: LOCAL,
      shellEnv: {},
      hasWorker: false,
      usedPorts: [],
      isFree,
    });
    expect(workerPort).toBeNull();
    expect(notes).toEqual([]);
    expect(isFree).not.toHaveBeenCalledWith(3100);
  });
});

describe("planAppPorts with sign-in through an outside provider", () => {
  const APP_MOVED =
    "Port 3000 is busy: the app uses 3001 this time. APP_URL in .env is not changed.";
  const SIGN_IN_CAN_FAIL =
    "Sign-in through an outside provider (such as Google or GitHub) works only on the address registered there, so it can fail this time.";

  it.each([
    { from: ".env", file: { AUTH_GOOGLE_CLIENT_ID: "id-1" }, shell: {} },
    { from: "the shell", file: {}, shell: { AUTH_GITHUB_CLIENT_ID: "id-2" } },
    {
      from: "a provider of the project",
      file: { AUTH_ACME_ID2_CLIENT_ID: "id-3" },
      shell: {},
    },
  ])(
    "warns once, right after the note about the app, with a client ID from $from",
    async ({ file, shell }) => {
      const { notes } = await plan({
        file: { ...LOCAL, ...file },
        shell,
        hasWorker: true,
        busy: [3000, 3100],
      });
      expect(notes).toEqual([
        APP_MOVED,
        SIGN_IN_CAN_FAIL,
        "Port 3100 is busy: the worker uses 3101 this time.",
      ]);
    },
  );

  it("warns once for several providers", async () => {
    const { notes } = await plan({
      file: {
        ...LOCAL,
        AUTH_GOOGLE_CLIENT_ID: "id-1",
        AUTH_GITHUB_CLIENT_ID: "id-2",
      },
      busy: [3000],
    });
    expect(notes).toEqual([APP_MOVED, SIGN_IN_CAN_FAIL]);
  });

  it("says nothing when only the worker moved", async () => {
    const { notes } = await plan({
      file: { ...LOCAL, AUTH_GOOGLE_CLIENT_ID: "id-1" },
      hasWorker: true,
      busy: [3100],
    });
    expect(notes).toEqual([
      "Port 3100 is busy: the worker uses 3101 this time.",
    ]);
  });

  it.each([
    { reason: "no provider is set", env: {} },
    { reason: "the client ID is empty", env: { AUTH_GOOGLE_CLIENT_ID: "" } },
    {
      reason: "the client ID is only spaces",
      env: { AUTH_GOOGLE_CLIENT_ID: "  " },
    },
    {
      reason: "only a client secret is set",
      env: { AUTH_GOOGLE_CLIENT_SECRET: "secret" },
    },
    {
      reason: "the client ID belongs to something else",
      env: { STRIPE_CLIENT_ID: "id", OAUTH_GOOGLE_CLIENT_ID: "id" },
    },
    {
      reason: "the name only contains a client ID variable",
      env: { AUTH_GOOGLE_CLIENT_ID_OLD: "id", MY_AUTH_GOOGLE_CLIENT_ID: "id" },
    },
  ])("says only that the app moved when $reason", async ({ env }) => {
    const { notes } = await plan({ file: { ...LOCAL, ...env }, busy: [3000] });
    expect(notes).toEqual([APP_MOVED]);
  });

  it("follows the shell when it blanks the client ID of .env", async () => {
    const { notes } = await plan({
      file: { ...LOCAL, AUTH_GOOGLE_CLIENT_ID: "id-1" },
      shell: { AUTH_GOOGLE_CLIENT_ID: "" },
      busy: [3000],
    });
    expect(notes).toEqual([APP_MOVED]);
  });
});

describe("planAppPorts for any ports", () => {
  const nearPort = fc.integer({ min: 3090, max: 3112 });

  test.prop([
    nearPort,
    nearPort,
    fc.uniqueArray(nearPort),
    fc.uniqueArray(nearPort),
  ])(
    "gives the app and the worker two different ports that are free and unused",
    async (wanted, worker, busy, usedPorts) => {
      const result = await plan({
        file: {
          APP_URL: `http://localhost:${wanted}`,
          JOBS_WORKER_PORT: String(worker),
        },
        hasWorker: true,
        busy,
        usedPorts,
      });
      expect(result.appPort).not.toBe(result.workerPort);
      expect([...busy, ...usedPorts]).not.toContain(result.appPort);
      expect([...busy, ...usedPorts]).not.toContain(result.workerPort);
      expect(result.appUrl).toBe(`http://localhost:${result.appPort}`);
    },
  );
});
