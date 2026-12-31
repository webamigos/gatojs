import { inspect } from "node:util";
import { readXlsx } from "hucre";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleKey, PermissionKey } from "@/extension-points.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import type { PageWindow } from "@/shared/lib/list/load-page";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const io = vi.hoisted(() => ({
  modules: [] as ModuleDef[],
  exports: [] as unknown[],
  getSession: vi.fn(),
  findMember: vi.fn(),
  findOrganization: vi.fn(),
  writeAudit: vi.fn(),
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));

vi.mock("@/modules.data.generated", () => ({ modules: io.modules }));
vi.mock("@/modules.generated", () => ({ moduleListExports: io.exports }));
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: {},
  auditSinks: [io.writeAudit],
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/list-export/__tests__/export-intl-fixture"))
      .exportIntl,
);
vi.mock(
  "@/i18n/load-messages",
  async () =>
    (await import("@/features/list-export/__tests__/export-intl-fixture"))
      .exportMessages,
);
vi.mock("@/i18n/routing", () => ({ redirect: io.redirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: io.getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: io.findMember },
    organization: { findUnique: io.findOrganization },
  },
}));

import listExportModule from "@/features/list-export/module";
import {
  defineListExport,
  defineListSource,
  type ListExport,
} from "@/shared/lib/list/list-export";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { captureLogs, type LogCapture } from "@/test/logs";
import { GET } from "../route";

interface Customer {
  name: string;
  city: string | null;
}

interface AskedGroups {
  organizationId: string;
  userId: string;
  input: unknown;
}

const USER_ID = "01a27925-0900-7000-8000-000000000001";
const ADMIN_ID = "01a27925-0900-7000-8000-000000000002";
const ORG_A = "01a27925-0900-7000-8000-0000000000a1";
const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ANNA: Customer = { name: "Anna", city: "Łódź" };
const JAN: Customer = { name: "Jan; syn", city: null };

const customersModule: ModuleDef = {
  key: "customers",
  nav: [],
  routePrefixes: ["/customers"],
  permissions: {
    "customers.export": { defaultRoles: ["owner"], labelKey: "export" },
  },
};
const customersForOwners: ModuleDef = {
  ...customersModule,
  roles: ["owner"],
  permissions: {
    "customers.export": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "export",
    },
  },
};
const reportsModule: ModuleDef = {
  key: "reports",
  nav: [],
  routePrefixes: [],
  permissions: {
    "reports.export": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "export",
    },
  },
};

let rows: Customer[];
let queryError: Error | null;
let askedGroups: AskedGroups[];
let windows: PageWindow[];
let scopes: (string | undefined)[];
let logs: LogCapture;

const customerSource = defineListSource<Customer>({
  module: "customers" as string as ModuleKey,
  groups: ({ organizationId, userId }, input) => {
    askedGroups.push({ organizationId, userId, input });
    return [
      {
        count: async () => rows.length,
        find: async (page) => {
          windows.push(page);
          scopes.push(currentRequestOrganization());
          if (queryError !== null) {
            throw queryError;
          }
          return rows.slice(page.skip, page.skip + page.take);
        },
      },
    ];
  },
});

function register(change: Partial<ListExport<Customer>> = {}) {
  const definition = defineListExport<Customer>({
    key: "customers.list",
    source: customerSource,
    permission: "customers.export" as string as PermissionKey,
    columns: [
      { key: "name", type: "text", value: ({ name }) => name },
      { key: "city", type: "text", value: ({ city }) => city },
    ],
    ...change,
  });
  io.exports.splice(0, io.exports.length, {
    module: "customers",
    value: { load: async () => ({ listExports: [definition] }) },
  });
}

function useModules(...modules: ModuleDef[]) {
  io.modules.splice(0, io.modules.length, ...modules);
}

function signIn(
  input: {
    userId?: string;
    role?: string;
    memberRole?: string | null;
    organizationId?: string | null;
    impersonatedBy?: string;
    banned?: boolean;
  } = {},
) {
  const {
    userId = USER_ID,
    role = "user",
    memberRole = "owner",
    organizationId = ORG_A,
    impersonatedBy,
    banned = false,
  } = input;
  io.getSession.mockResolvedValue({
    user: { id: userId, role, banned, banExpires: null },
    session: {
      id: "session-1",
      activeOrganizationId: organizationId,
      impersonatedBy,
    },
  });
  io.findMember.mockResolvedValue(
    memberRole === null ? null : { role: memberRole },
  );
}

function get(search: string, key = "customers.list") {
  return GET(new Request(`http://localhost/api/list-exports/${key}${search}`), {
    params: Promise.resolve({ key }),
  });
}

async function textOf(response: Response) {
  return Buffer.from(await response.arrayBuffer()).toString("utf8");
}

function auditEvents(): AuditEvent[] {
  return io.writeAudit.mock.calls.map(([event]) => event as AuditEvent);
}

function filtersOf({ newData }: AuditEvent): unknown {
  return (newData as { filters?: unknown }).filters;
}

function expectNothingWasRead() {
  expect(askedGroups).toEqual([]);
  expect(windows).toEqual([]);
  expect(auditEvents()).toEqual([]);
  expect(io.redirect).not.toHaveBeenCalled();
}

async function expectRefusal(response: Response, status: number, body: string) {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe(body);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expectNothingWasRead();
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-31T23:30:00.000Z"),
  });
  logs = captureLogs();
  rows = [ANNA, JAN];
  queryError = null;
  askedGroups = [];
  windows = [];
  scopes = [];
  useModules(listExportModule, customersModule, reportsModule);
  register();
  io.getSession.mockResolvedValue(null);
  io.findMember.mockResolvedValue(null);
  io.findOrganization.mockResolvedValue({ timezone: "Europe/Warsaw" });
  io.writeAudit.mockResolvedValue(undefined);
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

describe("GET /api/list-exports/[key]: who is refused", () => {
  it.each([
    ["a good address", "?format=csv&locale=en", "customers.list"],
    ["a wrong format", "?format=pdf&locale=en", "customers.list"],
    ["an unknown key", "?format=csv&locale=en", "customers.other"],
  ])("answers 401 without a session to %s", async (_label, search, key) => {
    await expectRefusal(
      await get(search, key),
      401,
      '{"error":"unauthorized"}',
    );
  });

  it("answers 401 to a suspended owner", async () => {
    signIn({ banned: true });

    await expectRefusal(
      await get("?format=csv&locale=en"),
      401,
      '{"error":"unauthorized"}',
    );
  });

  it.each([
    ["without an active organization", { organizationId: null }],
    ["outside the organization of the session", { memberRole: null }],
  ])("answers 403 to a person %s", async (_label, session) => {
    signIn(session);

    await expectRefusal(
      await get("?format=csv&locale=en"),
      403,
      '{"error":"forbidden"}',
    );
  });

  it.each([
    "customers.other",
    "invoices.list",
    "customers",
    "constructor.list",
  ])("answers 404 with an empty body to the unknown key %s", async (key) => {
    signIn();

    await expectRefusal(await get("?format=csv&locale=en", key), 404, "");
  });

  it("answers 404 when the module of the list is off", async () => {
    signIn();
    useModules(listExportModule, reportsModule);

    await expectRefusal(await get("?format=csv&locale=en"), 404, "");
  });

  it("answers 404 when the module list-export is off", async () => {
    signIn();
    useModules(customersModule, reportsModule);

    await expectRefusal(await get("?format=csv&locale=en"), 404, "");
  });

  it.each(["?format=csv&locale=en", "?format=pdf&locale=en"])(
    "answers 404 without the permission of the export to %s",
    async (search) => {
      signIn({ memberRole: "member" });

      await expectRefusal(await get(search), 404, "");
    },
  );

  it("answers 404 with the permission but without access to the module of the list", async () => {
    signIn({ memberRole: "member" });
    useModules(listExportModule, customersForOwners);

    await expectRefusal(await get("?format=csv&locale=en"), 404, "");
  });

  it("answers 404 with the permission of an open module but without access to the module of the list", async () => {
    signIn({ memberRole: "member" });
    useModules(listExportModule, customersForOwners, reportsModule);
    register({ permission: "reports.export" as string as PermissionKey });

    await expectRefusal(await get("?format=csv&locale=en"), 404, "");
  });
});

describe("GET /api/list-exports/[key]: a wrong address", () => {
  const ENGLISH =
    '{"error":"Wrong address of the export","code":"list-export.wrong-request"}';
  const POLISH =
    '{"error":"Błędny adres eksportu","code":"list-export.wrong-request"}';

  it.each([
    ["no format", "?locale=en", ENGLISH],
    ["an unknown format", "?format=pdf&locale=en", ENGLISH],
    ["an unknown format, in Polish", "?format=pdf&locale=pl", POLISH],
    ["a language outside the project", "?format=csv&locale=de", POLISH],
  ])("answers 400 to %s", async (_label, search, body) => {
    signIn();

    await expectRefusal(await get(search), 400, body);
  });

  it.each([
    ["csv", "xlsx"],
    ["xlsx", "csv"],
  ] as const)(
    "answers 400 to %s when the export has only %s",
    async (asked, only) => {
      signIn();
      register({ formats: [only] });

      await expectRefusal(
        await get(`?format=${asked}&locale=en`),
        400,
        ENGLISH,
      );
      expect((await get(`?format=${only}&locale=en`)).status).toBe(200);
    },
  );
});

describe("GET /api/list-exports/[key]: the file", () => {
  it("is a CSV in the language of the address, named with the day of the organization", async () => {
    signIn();

    const response = await get("?format=csv&locale=pl");

    expect(response.status).toBe(200);
    expect(await textOf(response)).toBe(
      '\uFEFFNazwa;Miasto\r\nAnna;Łódź\r\n"Jan; syn";\r\n',
    );
    expect(response.headers.get("content-type")).toBe(
      "text/csv; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename=\"klienci-lodz-2027-01-01.csv\"; filename*=UTF-8''klienci-lodz-2027-01-01.csv",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("is in English when the address says so", async () => {
    signIn();

    const response = await get("?format=csv&locale=en");

    expect(await textOf(response)).toBe(
      "\uFEFFName,City\r\nAnna,Łódź\r\nJan; syn,\r\n",
    );
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename=\"customers-2027-01-01.csv\"; filename*=UTF-8''customers-2027-01-01.csv",
    );
  });

  it("is in the default language when the address has none", async () => {
    signIn();

    const response = await get("?format=csv&search=a&page=3&pageSize=10");

    expect(response.status).toBe(200);
    expect(await textOf(response)).toBe(
      '\uFEFFNazwa;Miasto\r\nAnna;Łódź\r\n"Jan; syn";\r\n',
    );
  });

  it("is an Excel file with the title as the name of the sheet", async () => {
    signIn();

    const response = await get("?format=xlsx&locale=pl");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(XLSX_TYPE);
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename=\"klienci-lodz-2027-01-01.xlsx\"; filename*=UTF-8''klienci-lodz-2027-01-01.xlsx",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const book = await readXlsx(new Uint8Array(await response.arrayBuffer()));
    expect(book.sheets[0]?.name).toBe("Klienci – Łódź");
    expect(book.sheets[0]?.rows).toEqual([
      ["Nazwa", "Miasto"],
      ["Anna", "Łódź"],
      ["Jan; syn", null],
    ]);
  });

  it("asks the list for the filters of the address, in the organization of the session", async () => {
    signIn();

    await get(
      `?format=csv&locale=en&search=a&page=3&pageSize=10&organizationId=01a27925-0900-7000-8000-0000000000b2`,
    );

    expect(askedGroups).toEqual([
      {
        organizationId: "01a27925-0900-7000-8000-0000000000a1",
        userId: "01a27925-0900-7000-8000-000000000001",
        input: {
          search: "a",
          organizationId: "01a27925-0900-7000-8000-0000000000b2",
        },
      },
    ]);
    expect(windows).toEqual([{ skip: 0, take: 10001 }]);
    expect(scopes).toEqual(["01a27925-0900-7000-8000-0000000000a1"]);
  });

  it.each([
    [
      "en",
      "\uFEFFName,Active,Joined\r\nAnna,Yes,2027-01-01 00:30\r\nJan; syn,No,2027-01-01 00:30\r\n",
    ],
    [
      "pl",
      '\uFEFFNazwa;Aktywny;Dołączenie\r\nAnna;Tak;2027-01-01 00:30\r\n"Jan; syn";Nie;2027-01-01 00:30\r\n',
    ],
  ])(
    "has yes and no in the language %s and moments in the timezone of the organization",
    async (locale, text) => {
      signIn();
      register({
        columns: [
          { key: "name", type: "text", value: ({ name }) => name },
          { key: "active", type: "yes-no", value: ({ city }) => city !== null },
          {
            key: "joined",
            type: "moment",
            value: () => new Date("2026-12-31T23:30:00.000Z"),
          },
        ],
      });

      const response = await get(`?format=csv&locale=${locale}`);

      expect(await textOf(response)).toBe(text);
    },
  );

  it("has only the headers when no row fits", async () => {
    signIn();
    rows = [];

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(200);
    expect(await textOf(response)).toBe("\uFEFFName,City\r\n");
  });

  it("is sent also when the change log cannot be written", async () => {
    signIn();
    io.writeAudit.mockRejectedValue(new Error("no change log"));

    expect((await get("?format=csv&locale=en")).status).toBe(200);
    expect(inspect(logs.records, { depth: null })).toContain("no change log");
  });
});

describe("GET /api/list-exports/[key]: the limit", () => {
  it("sends 10 000 rows", async () => {
    signIn();
    rows = Array.from({ length: 10_000 }, () => ANNA);

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(200);
    expect((await textOf(response)).split("\r\n")).toHaveLength(10_002);
    expect(auditEvents()).toMatchObject([{ newData: { rows: 10_000 } }]);
  });

  it.each([
    [
      "en",
      "The list has more than 10,000 rows. Narrow it with filters.",
      10_001,
    ],
    [
      "pl",
      "Lista ma więcej niż 10\u00a0000 wierszy. Zawęź ją filtrami.",
      10_001,
    ],
    [
      "en",
      "The list has more than 10,000 rows. Narrow it with filters.",
      12_000,
    ],
  ])(
    "answers 422 in %s with the text %s to %i rows and sends no file",
    async (locale, error, length) => {
      signIn();
      rows = Array.from({ length }, () => ANNA);

      const response = await get(`?format=xlsx&locale=${locale}`);

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error,
        code: "list-export.too-many-rows",
      });
      expect(response.headers.get("content-disposition")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(auditEvents()).toEqual([]);
      expect(windows).toEqual([{ skip: 0, take: 10001 }]);
    },
  );

  it("asks the second group for exactly the rows that are still missing", async () => {
    signIn();
    const secondWindows: PageWindow[] = [];
    register({
      maxRows: 4,
      source: defineListSource<Customer>({
        module: "customers" as string as ModuleKey,
        groups: () => [
          { count: async () => 2, find: async () => [ANNA, JAN] },
          {
            count: async () => 2,
            find: async (page) => {
              secondWindows.push(page);
              return [JAN, ANNA];
            },
          },
        ],
      }),
    });

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(200);
    expect(await textOf(response)).toBe(
      "\uFEFFName,City\r\nAnna,Łódź\r\nJan; syn,\r\nJan; syn,\r\nAnna,Łódź\r\n",
    );
    expect(secondWindows).toEqual([{ skip: 0, take: 3 }]);
  });

  it("never asks the second group when the first one is already over it", async () => {
    signIn();
    const secondWindows: PageWindow[] = [];
    register({
      maxRows: 3,
      source: defineListSource<Customer>({
        module: "customers" as string as ModuleKey,
        groups: () => [
          { count: async () => 4, find: async () => [ANNA, JAN, ANNA, JAN] },
          {
            count: async () => 1,
            find: async (page) => {
              secondWindows.push(page);
              return [];
            },
          },
        ],
      }),
    });

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "The list has more than 3 rows. Narrow it with filters.",
      code: "list-export.too-many-rows",
    });
    expect(secondWindows).toEqual([]);
  });

  it("is the one of the export when it has its own", async () => {
    signIn();
    register({ maxRows: 1 });

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "The list has more than 1 rows. Narrow it with filters.",
      code: "list-export.too-many-rows",
    });
  });
});

describe("GET /api/list-exports/[key]: the change log", () => {
  it("gets one entry for each file, with the key, the format, the rows and the filters", async () => {
    signIn();

    await get(
      "?format=csv&locale=en&search=a&status=new&status=paid&page=3&pageSize=10",
    );
    await get("?format=xlsx&locale=en");

    expect(auditEvents()).toMatchObject([
      {
        action: "list-export.downloaded",
        entityType: "list-export",
        organizationId: ORG_A,
        actorUserId: USER_ID,
        serviceMode: false,
        impersonatedBy: null,
      },
      { action: "list-export.downloaded" },
    ]);
    expect(auditEvents()).toMatchObject([
      { newData: { format: "csv", rows: 2 } },
      { newData: { format: "xlsx", rows: 2 } },
    ]);
    expect(auditEvents().map(filtersOf)).toEqual([
      { search: "a", status: ["new", "paid"] },
      {},
    ]);
    expect(inspect(auditEvents()[0])).toContain("'customers.list'");
    expect(inspect(auditEvents()[1])).toContain("'customers.list'");
  });

  it("says that it was service mode, without a confirmation", async () => {
    signIn({ userId: ADMIN_ID, role: "superadmin", memberRole: null });

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(200);
    expect(auditEvents()).toMatchObject([
      { actorUserId: ADMIN_ID, organizationId: ORG_A, serviceMode: true },
    ]);
  });

  it("names the admin who acts as another person", async () => {
    signIn({ impersonatedBy: ADMIN_ID });

    await get("?format=csv&locale=en");

    expect(auditEvents()).toMatchObject([
      { actorUserId: USER_ID, impersonatedBy: ADMIN_ID },
    ]);
  });

  it("keeps the first 20 filters, and the list still gets all of them", async () => {
    signIn();

    await get(
      "?format=csv&locale=en&a=1&b=2&c=3&d=4&e=5&f=6&g=7&h=8&i=9&j=10&k=11&l=12&m=13&n=14&o=15&p=16&q=17&r=18&s=19&t=20&u=21",
    );

    expect(Object.keys(filtersOf(auditEvents()[0]!) as object).join("")).toBe(
      "abcdefghijklmnopqrst",
    );
    expect(askedGroups[0]?.input).toHaveProperty("u", "21");
  });

  it("keeps the first 20 values of a repeated filter", async () => {
    signIn();

    await get(
      "?format=csv&locale=en&s=1&s=2&s=3&s=4&s=5&s=6&s=7&s=8&s=9&s=10&s=11&s=12&s=13&s=14&s=15&s=16&s=17&s=18&s=19&s=20&s=21",
    );

    expect(auditEvents().map(filtersOf)).toEqual([
      {
        s: [
          "1",
          "2",
          "3",
          "4",
          "5",
          "6",
          "7",
          "8",
          "9",
          "10",
          "11",
          "12",
          "13",
          "14",
          "15",
          "16",
          "17",
          "18",
          "19",
          "20",
        ],
      },
    ]);
  });

  it("cuts a filter to 200 characters, also inside a repeated one", async () => {
    signIn();

    await get(
      `?format=csv&locale=en&search=${"a".repeat(201)}&city=${"b".repeat(200)}&status=${"c".repeat(201)}&status=new`,
    );

    expect(auditEvents()).toMatchObject([
      {
        newData: {
          filters: {
            search: "a".repeat(200),
            city: "b".repeat(200),
            status: ["c".repeat(200), "new"],
          },
        },
      },
    ]);
    expect(askedGroups[0]?.input).toHaveProperty("search", "a".repeat(201));
  });
});

describe("GET /api/list-exports/[key]: a failure", () => {
  it.each([
    ["en", "The file was not made. Try again."],
    ["pl", "Nie udało się przygotować pliku. Spróbuj ponownie."],
  ])(
    "of the query answers 500 in %s, with the error only in the logs",
    async (locale, error) => {
      signIn();
      queryError = new Error("db down");

      const response = await get(
        `?format=csv&locale=${locale}&search=Kowalska`,
      );

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error,
        code: "list-export.failed",
      });
      expect(response.headers.get("content-disposition")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(auditEvents()).toEqual([]);
      const logged = inspect(logs.records, { depth: null });
      expect(logged).toContain("db down");
      expect(logged).toContain("customers.list");
      expect(logged).not.toContain("Kowalska");
      expect(logs.records.map(({ level }) => level)).toContain("error");
    },
  );

  it("of a column leaves no entry about a file that was not made", async () => {
    signIn();
    register({
      columns: [{ key: "name", type: "number", value: ({ name }) => name }],
    });

    const response = await get("?format=csv&locale=en");

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "The file was not made. Try again.",
      code: "list-export.failed",
    });
    expect(auditEvents()).toEqual([]);
  });
});
