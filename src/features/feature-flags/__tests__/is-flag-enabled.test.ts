import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { database, registry, logger, selected } = vi.hoisted(() => ({
  database: {
    app: [] as { key: string; state: string }[],
    organizations: [] as {
      organizationId: string;
      key: string;
      enabled: boolean;
    }[],
    appFailure: undefined as unknown,
    organizationFailure: undefined as unknown,
    appReads: 0,
    organizationReads: [] as (string | undefined)[],
  },
  registry: { loads: 0 },
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  selected(row: Record<string, unknown>, select?: Record<string, boolean>) {
    if (select === undefined) {
      return { ...row };
    }
    const columns = Object.keys(select).filter((column) => select[column]);
    if (columns.length === 0) {
      throw new Error("The select statement must not be empty");
    }
    return Object.fromEntries(columns.map((column) => [column, row[column]]));
  },
}));

type Select = Record<string, boolean>;

vi.mock("@/shared/lib/logger", () => ({ logger }));

vi.mock("@/server-registry.generated", () => {
  registry.loads += 1;
  return { gatoConfig: {}, moduleFlags: [] };
});

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    featureFlagValue: {
      findMany: async (args?: { select?: Select }) => {
        database.appReads += 1;
        if (database.appFailure !== undefined) {
          throw database.appFailure;
        }
        return database.app.map((row) => selected(row, args?.select));
      },
    },
    featureFlagOrganizationValue: {
      findMany: async (args?: {
        where?: { organizationId?: string };
        select?: Select;
      }) => {
        const organizationId = args?.where?.organizationId;
        database.organizationReads.push(organizationId);
        if (database.organizationFailure !== undefined) {
          throw database.organizationFailure;
        }
        return database.organizations
          .filter(
            (row) =>
              organizationId === undefined ||
              row.organizationId === organizationId,
          )
          .map((row) => selected(row, args?.select));
      },
    },
  },
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { registerRequestMemo } from "@/shared/lib/request-memo";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { isFlagEnabled } from "../api";
import { savedFlagValues } from "../services/saved-flag-values";
import { aiSummary, pdfExport } from "./flags-fixture";

const loadsAfterImport = registry.loads;

const VALUES_OF_THE_PROCESS = Symbol.for("gatojs.feature-flags.values");
const REQUEST_MEMO_READER = Symbol.for("gatojs.request-memo.reader");

const SECRET_MESSAGE = [
  "Can't reach database server at postgresql://gato",
  "s3cret@db.internal:5432/app",
].join(":");

class PrismaClientInitializationError extends Error {
  name = "PrismaClientInitializationError";
}

const page: { memo: Map<string, unknown> | undefined } = { memo: undefined };

beforeAll(() => {
  vi.useFakeTimers({
    toFake: ["Date", "performance"],
    now: new Date("2027-01-01T00:00:00.000Z"),
  });
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  Reflect.deleteProperty(globalThis, VALUES_OF_THE_PROCESS);
  registerRequestMemo(() => page.memo ?? new Map());
  database.app = [];
  database.organizations = [];
  database.appFailure = undefined;
  database.organizationFailure = undefined;
  database.appReads = 0;
  database.organizationReads = [];
  page.memo = undefined;
});

function later(milliseconds: number): void {
  vi.advanceTimersByTime(milliseconds);
}

function saveForApp(state: string, key = "projects.ai-summary"): void {
  database.app = [{ key, state }];
}

function saveForOrganization(
  organizationId: string,
  enabled: boolean,
  key = "projects.ai-summary",
): void {
  database.organizations = [
    ...database.organizations.filter(
      (row) => row.organizationId !== organizationId || row.key !== key,
    ),
    { organizationId, key, enabled },
  ];
}

function breakDatabase(
  failure: unknown = new PrismaClientInitializationError(SECRET_MESSAGE),
): void {
  database.appFailure = failure;
  database.organizationFailure = failure;
}

const TENANT_SCOPE_ERROR = { name: "TenantScopeError" };

describe("a question about a flag", () => {
  it("does not need the server registry, which imports the flags of features", () => {
    expect(loadsAfterImport).toBe(0);
  });

  it("gets the default without a saved value", async () => {
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
    expect(await isFlagEnabled(pdfExport, null)).toBe(true);
  });

  it("works when nobody registered a request memo, as in the worker", async () => {
    Reflect.deleteProperty(globalThis, REQUEST_MEMO_READER);
    saveForOrganization("org-a", true);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(false);
  });

  it("reads the database again at 10 s and not at 9.999 s", async () => {
    saveForApp("on");
    saveForOrganization("org-a", false);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    saveForOrganization("org-a", true);

    later(9_999);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(database.appReads).toBe(1);
    expect(database.organizationReads).toEqual(["org-a"]);

    later(1);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(database.appReads).toBe(2);
    expect(database.organizationReads).toEqual(["org-a", "org-a"]);
  });

  it("is one read for ten questions at once", async () => {
    saveForOrganization("org-a", true);
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => isFlagEnabled(aiSummary, "org-a")),
    );

    expect(answers).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(database.appReads).toBe(1);
    expect(database.organizationReads).toEqual(["org-a"]);
  });

  it("does not read the values of organizations without an organization", async () => {
    saveForApp("on");
    saveForOrganization("org-a", false);

    expect(await isFlagEnabled(aiSummary, null)).toBe(true);
    expect(database.organizationReads).toEqual([]);
  });

  it("gives an organization only its own value", async () => {
    saveForOrganization("org-a", true);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(false);
    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
    expect(database.organizationReads).toEqual(["org-a", "org-b"]);
  });

  it("gives a flag only its own value", async () => {
    saveForApp("off-for-everybody", "projects.pdf-export");
    saveForOrganization("org-a", true);

    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(false);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
  });

  it("is false for an organization that has it on when it is off for everybody", async () => {
    saveForApp("off-for-everybody");
    saveForOrganization("org-a", true);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });

  it("treats a state that the code does not know as no value", async () => {
    saveForOrganization("org-a", true);
    saveForApp("maybe");

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(false);

    savedFlagValues().forget();
    saveForApp("maybe", "projects.pdf-export");
    expect(await isFlagEnabled(pdfExport, null)).toBe(true);
  });
});

describe.each([
  [
    "a job",
    runInOrganizationScope,
    "featureFlagOrganizationValue.findMany outside job organization",
  ],
  [
    "a request",
    <T>(organizationId: string, fn: () => Promise<T>) =>
      runInRequestOrganization({ organizationId }, fn),
    "featureFlagOrganizationValue.findMany is outside the organization of this request",
  ],
] as const)("in %s of organization A", (_name, runInScope, refusal) => {
  it("a question about A gets its value", async () => {
    saveForOrganization("org-a", true);

    expect(
      await runInScope("org-a", () => isFlagEnabled(aiSummary, "org-a")),
    ).toBe(true);
  });

  it("a question without an organization gets the value of the app", async () => {
    saveForApp("on");

    expect(
      await runInScope("org-a", () => isFlagEnabled(aiSummary, null)),
    ).toBe(true);
  });

  it("a question about B is refused before any read", async () => {
    await expect(
      runInScope("org-a", () => isFlagEnabled(aiSummary, "org-b")),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: expect.stringContaining(refusal),
    });
    expect(database.organizationReads).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("a question about B is refused when the memory has the answer", async () => {
    saveForOrganization("org-b", true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(true);

    await expect(
      runInScope("org-a", () => isFlagEnabled(aiSummary, "org-b")),
    ).rejects.toMatchObject(TENANT_SCOPE_ERROR);
  });

  it("a question about B is refused when the page remembers the answer", async () => {
    page.memo = new Map();
    saveForOrganization("org-b", true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(true);

    await expect(
      runInScope("org-a", () => isFlagEnabled(aiSummary, "org-b")),
    ).rejects.toMatchObject(TENANT_SCOPE_ERROR);
  });

  it("a question about B is refused while the database is down", async () => {
    breakDatabase();

    await expect(
      runInScope("org-a", () => isFlagEnabled(aiSummary, "org-b")),
    ).rejects.toMatchObject(TENANT_SCOPE_ERROR);
  });
});

describe("a deliberate exit from the scope of a request", () => {
  it("lets a question about another organization through", async () => {
    saveForOrganization("org-b", true);

    expect(
      await runInRequestOrganization({ organizationId: "org-a" }, () =>
        withoutTenantScope("flags of another organization", () =>
          isFlagEnabled(aiSummary, "org-b"),
        ),
      ),
    ).toBe(true);
  });
});

describe("while a page renders", () => {
  it("keeps the first answer when the value changes", async () => {
    page.memo = new Map();
    saveForOrganization("org-a", true);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    saveForOrganization("org-a", false);
    later(10_000);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);

    page.memo = new Map();
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });

  it("keeps the first answer when it was false", async () => {
    page.memo = new Map();
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    saveForOrganization("org-a", true);
    later(10_000);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });

  it("keeps answers of flags and organizations apart", async () => {
    page.memo = new Map();
    saveForOrganization("org-a", true);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, "org-b")).toBe(false);
    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
    expect(await isFlagEnabled(pdfExport, "org-b")).toBe(true);
  });

  it("does not remember an answer outside a page", async () => {
    saveForOrganization("org-a", true);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    saveForOrganization("org-a", false);
    later(10_000);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });
});

describe("when the database fails", () => {
  it.each([
    [299_999, true],
    [300_000, false],
  ])(
    "a flag that was on is, %i ms after the last good read, %s",
    async (age, expected) => {
      saveForApp("on");
      saveForOrganization("org-a", true);
      expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
      breakDatabase();
      later(age);

      expect(await isFlagEnabled(aiSummary, "org-a")).toBe(expected);
    },
  );

  it.each([
    [10_000, false],
    [299_999, false],
    [300_000, true],
  ])(
    "a flag that is on by default and off for everybody is, %i ms after the last good read, %s",
    async (age, expected) => {
      saveForApp("off-for-everybody", "projects.pdf-export");
      saveForOrganization("org-a", true, "projects.pdf-export");
      expect(await isFlagEnabled(pdfExport, "org-a")).toBe(false);
      breakDatabase();
      later(age);

      expect(await isFlagEnabled(pdfExport, "org-a")).toBe(expected);
    },
  );

  it("off for everybody does not end earlier than the value of an organization", async () => {
    saveForApp("off-for-everybody");
    saveForOrganization("org-a", true);
    await isFlagEnabled(aiSummary, null);
    later(9_000);
    await isFlagEnabled(aiSummary, "org-a");
    expect(database.appReads).toBe(1);
    breakDatabase();
    later(291_000);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });

  it("a value of an organization does not count while the values of the app are not known", async () => {
    saveForApp("off-for-everybody");
    saveForOrganization("org-a", true);
    database.appFailure = new PrismaClientInitializationError(SECRET_MESSAGE);

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });

  it("on for the app does not count while the values of the organization are not known", async () => {
    saveForApp("on");
    database.organizationFailure = new PrismaClientInitializationError(
      SECRET_MESSAGE,
    );

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(await isFlagEnabled(aiSummary, null)).toBe(true);
  });

  it("off for everybody counts while the values of the organization are not known", async () => {
    saveForApp("off-for-everybody", "projects.pdf-export");
    database.organizationFailure = new PrismaClientInitializationError(
      SECRET_MESSAGE,
    );

    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(false);
  });

  it("the first question gets the default and the next one waits 10 s for the database", async () => {
    saveForApp("on");
    breakDatabase();
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(true);
    database.appFailure = undefined;
    database.organizationFailure = undefined;

    later(9_999);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(database.appReads).toBe(1);

    later(1);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(database.appReads).toBe(2);
  });
});

describe("the log of a failed read", () => {
  it("has 3 entries for 3 minutes with a question each second", async () => {
    breakDatabase();
    for (let second = 0; second < 180; second += 1) {
      await isFlagEnabled(aiSummary, "org-a");
      later(1_000);
    }

    expect(logger.error).toHaveBeenCalledTimes(3);
  });

  it.each([
    [59_999, 1],
    [60_000, 2],
  ])(
    "with a second failure after %i ms has %i entries",
    async (pause, entries) => {
      breakDatabase();
      await isFlagEnabled(aiSummary, "org-a");
      later(pause);
      await isFlagEnabled(aiSummary, "org-a");

      expect(logger.error).toHaveBeenCalledTimes(entries);
    },
  );

  it("says that it is about feature flags", async () => {
    breakDatabase();
    await isFlagEnabled(aiSummary, "org-a");

    expect(inspect(logger.error.mock.calls, { depth: null })).toContain(
      "Feature flags",
    );
  });

  it("has the name of the error and nothing from its message", async () => {
    breakDatabase();
    await isFlagEnabled(aiSummary, "org-a");
    const entry = inspect(logger.error.mock.calls, {
      depth: null,
      showHidden: true,
    });

    expect(entry).toContain("PrismaClientInitializationError");
    expect(entry).not.toContain("postgresql:");
    expect(entry).not.toContain("s3cret");
    expect(entry).not.toContain("db.internal");
    expect(entry).not.toContain("Can't reach");
  });

  it("has nothing from a failure that is not an error", async () => {
    breakDatabase(SECRET_MESSAGE);
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    const entry = inspect(logger.error.mock.calls, { depth: null });

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(entry).not.toContain("s3cret");
    expect(entry).not.toContain("db.internal");
  });

  it("is empty when the database works", async () => {
    saveForApp("maybe");
    await isFlagEnabled(aiSummary, "org-a");

    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe("the memory of the process", () => {
  it("is one for every copy of the code", async () => {
    saveForApp("on");
    await isFlagEnabled(aiSummary, null);
    vi.resetModules();
    const copy = await import("../api");
    const { savedFlagValues: valuesOfCopy } =
      await import("../services/saved-flag-values");

    expect(copy.isFlagEnabled).not.toBe(isFlagEnabled);
    expect(await copy.isFlagEnabled(aiSummary, null)).toBe(true);
    expect(database.appReads).toBe(1);

    saveForApp("off-for-everybody");
    valuesOfCopy().forget();
    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
  });
});

describe("the questions in the dev console", () => {
  let recorded: { kind: string; data: unknown }[];

  beforeEach(() => {
    recorded = [];
    installDevtoolsSink(
      { record: (kind, data) => recorded.push({ kind, data }) },
      () => undefined,
    );
  });

  afterEach(removeDevtoolsSink);

  it.each([
    ["while a page renders", () => new Map<string, unknown>()],
    ["outside a page", () => undefined],
  ])(
    "are two with the same answer when a flag is asked about twice %s",
    async (_name, memo) => {
      page.memo = memo();
      saveForOrganization("org-a", true);

      await isFlagEnabled(aiSummary, "org-a");
      await isFlagEnabled(aiSummary, "org-a");

      expect(recorded).toStrictEqual([
        {
          kind: "feature-flags.question",
          data: {
            key: "projects.ai-summary",
            organizationId: "org-a",
            isOn: true,
            source: "organization",
          },
        },
        {
          kind: "feature-flags.question",
          data: {
            key: "projects.ai-summary",
            organizationId: "org-a",
            isOn: true,
            source: "organization",
          },
        },
      ]);
    },
  );

  it("have null as the organization when none was given", async () => {
    saveForApp("on");

    await isFlagEnabled(aiSummary, null);

    expect(recorded.map(({ data }) => data)).toStrictEqual([
      {
        key: "projects.ai-summary",
        organizationId: null,
        isOn: true,
        source: "app",
      },
    ]);
  });

  it("have the default and not-read while the database is down", async () => {
    breakDatabase();

    await isFlagEnabled(pdfExport, "org-a");

    expect(recorded.map(({ data }) => data)).toStrictEqual([
      {
        key: "projects.pdf-export",
        organizationId: "org-a",
        isOn: true,
        source: "not-read",
      },
    ]);
  });

  it("say not-read when only the values of the organization are not known", async () => {
    saveForApp("on");
    database.organizationFailure = new PrismaClientInitializationError(
      SECRET_MESSAGE,
    );

    await isFlagEnabled(aiSummary, "org-a");

    expect(recorded).toMatchObject([
      { data: { isOn: false, source: "not-read" } },
    ]);
  });

  it("say off for everybody also when the values of the organization are not known", async () => {
    saveForApp("off-for-everybody", "projects.pdf-export");
    database.organizationFailure = new PrismaClientInitializationError(
      SECRET_MESSAGE,
    );

    await isFlagEnabled(pdfExport, "org-a");

    expect(recorded).toMatchObject([
      { data: { isOn: false, source: "off-for-everybody" } },
    ]);
  });
});
