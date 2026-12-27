// @vitest-environment node
import { inspect } from "node:util";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { SelfContext } from "@/shared/lib/auth/self-context";
import type * as ProbeModule from "@/shared/lib/devtools/probe";
import type { OperationResult } from "@/shared/types/common";
import type {
  AnyRegisteredCommandHook,
  CommandHook,
  CommandInput,
  CommandSchema,
  SelfCommandHook,
} from "../define-command";
import type * as DefineCommandModule from "../define-command";
import type * as RunCommandModule from "../run-command";
import { createIntlMock } from "./intl-fixture";

const { mockGetOrgContext, mockGetSelfContext, mockLogger, intl, hookStore } =
  vi.hoisted(() => ({
    mockGetOrgContext: vi.fn(),
    mockGetSelfContext: vi.fn(),
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    intl: {
      locale: "en" as "en" | "pl",
      failTranslations: false,
      translationCalls: 0,
    },
    hookStore: { entries: [] as AnyRegisteredCommandHook[] },
  }));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/self-context", () => ({
  getSelfContext: () => mockGetSelfContext(),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({ getAdminUserOrNull: vi.fn() }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(),
  checkModuleAccess: vi.fn(),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookStore.entries,
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.price", "probe.order"],
      permissions: {
        "probe.manage": {
          defaultRoles: ["owner"],
          labelKey: "permission-manage",
        },
      },
    },
    {
      key: "account",
      nav: [],
      routePrefixes: [],
      commands: ["account.price"],
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

let defineCommand: typeof DefineCommandModule.defineCommand;
let runCommand: typeof RunCommandModule.runCommand;
let installDevtoolsSink: typeof ProbeModule.installDevtoolsSink;
let removeDevtoolsSink: typeof ProbeModule.removeDevtoolsSink;

const FAILURE = "Price failed";
const FAILURE_RESULT = { success: false, error: "Price failed" };
const OWN_OUTPUT_ERROR =
  "input schema of probe.price does not accept its own output: move the .transform() into run";
const HOOK_ERROR = "before hooks returned invalid input for probe.price";

const CENTS = z.object({
  amount: z.coerce.number().transform((n) => n * 100),
});

const CUT_AFTER_TRIM = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.slice(0, 5)),
});

const SPLIT_TEXT = z.object({
  tags: z.any().transform((v) => v.split(",")),
});

const runSpy =
  vi.fn<(input: CommandInput) => Promise<OperationResult<unknown>>>();

function priceCommand(
  input: CommandSchema,
  options: {
    key?: string;
    permission?: string;
    deniedMessage?: string;
    invalidInputMessage?: (error: z.ZodError) => string;
  } = {},
) {
  return defineCommand({
    key: "probe.price",
    module: "probe",
    access: "member",
    input,
    failureMessage: FAILURE,
    run: (accepted) => runSpy(accepted),
    ...options,
  });
}

function selfPriceCommand(input: CommandSchema) {
  return defineCommand({
    key: "account.price",
    module: "account",
    access: "self",
    blockedWhenImpersonating: false,
    input,
    failureCode: "account.name-save-failed",
    run: (accepted) => runSpy(accepted),
  });
}

function memberContext(): OrgContext {
  return {
    userId: "user-1",
    organizationId: "org-a",
    orgRole: "member",
    memberRole: "member",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
  };
}

function selfContext(): SelfContext {
  return {
    scope: "self",
    userId: "user-1",
    userRole: "user",
    impersonatedBy: null,
  };
}

function registerHook(before: CommandHook["before"]) {
  const spy = vi.fn<CommandHook["before"]>(before);
  hookStore.entries.push({
    module: "probe",
    command: "probe.price",
    hook: { id: "probe.check", before: spy },
  });
  return spy;
}

function registerSelfHook(before: SelfCommandHook["before"]) {
  const spy = vi.fn<SelfCommandHook["before"]>(before);
  hookStore.entries.push({
    module: "probe",
    command: "account.price",
    hook: { id: "probe.self-check", scope: "self", before: spy },
  });
  return spy;
}

function runInputs(): unknown[] {
  return runSpy.mock.calls.map(([input]) => input);
}

function loggedErrors(): unknown[] {
  return mockLogger.error.mock.calls.map(([label, data]) => [
    label,
    data.err.name,
    data.err.message,
  ]);
}

beforeEach(async () => {
  vi.resetModules();
  ({ defineCommand } = await import("../define-command"));
  ({ runCommand } = await import("../run-command"));
  ({ installDevtoolsSink, removeDevtoolsSink } =
    await import("@/shared/lib/devtools/probe"));
  hookStore.entries.length = 0;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => memberContext());
  mockGetSelfContext.mockReset();
  mockGetSelfContext.mockImplementation(async () => selfContext());
  runSpy.mockReset();
  runSpy.mockImplementation(async (input) => ({ success: true, data: input }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDevtoolsSink();
});

let cached: ReturnType<typeof priceCommand> | null = null;

beforeEach(() => {
  cached = null;
});

function cachedCommand(schema: CommandSchema) {
  cached ??= priceCommand(schema);
  return cached;
}

describe("runCommand: an input schema that changes its own output", () => {
  it.each<[string, CommandSchema, unknown]>([
    ["multiplies a number", CENTS, { amount: "5" }],
    [
      "turns an empty text into null",
      z.object({
        note: z.string().transform((v) => (v === "" ? null : v)),
      }),
      { note: "" },
    ],
    [
      "turns a text into a number",
      z.object({ amount: z.string().transform(Number) }),
      { amount: "5" },
    ],
    [
      "hides the second failure behind a catch",
      z.object({ amount: z.string().transform(Number).catch(0) }),
      { amount: "5" },
    ],
    [
      "adds text to a text",
      z.object({ code: z.string().transform((v) => `PL-${v}`) }),
      { code: "7" },
    ],
    [
      "moves a date",
      z.object({
        due: z.coerce.date().transform((d) => new Date(d.getTime() + 1)),
      }),
      { due: "2027-01-04" },
    ],
    [
      "changes one row of a nested list",
      z.object({
        rows: z.array(
          z.object({
            id: z.string(),
            cents: z.number().transform((n) => n * 2),
          }),
        ),
      }),
      {
        rows: [
          { id: "a", cents: 0 },
          { id: "b", cents: 1 },
        ],
      },
    ],
    [
      "changes a value inside a Map",
      z.object({
        prices: z.map(
          z.string(),
          z.number().transform((n) => n * 2),
        ),
      }),
      { prices: new Map([["a", 1]]) },
    ],
    [
      "changes a value inside a Set",
      z.object({ prices: z.set(z.number().transform((n) => n * 2)) }),
      { prices: new Set([1]) },
    ],
    ["cuts a text after trimming it", CUT_AFTER_TRIM, { code: "abcd efg" }],
    ["throws on its own output", SPLIT_TEXT, { tags: "a,b" }],
    [
      "gives a row another id on each parse",
      z.object({
        row: z
          .object({ name: z.string() })
          .transform((row) => ({ ...row, id: crypto.randomUUID() })),
      }),
      { row: { name: "Ada" } },
    ],
  ])(
    "a schema that %s fails the command, run not called",
    async (_case, schema, input) => {
      const result = await runCommand(priceCommand(schema), input, undefined);

      expect(result).toEqual(FAILURE_RESULT);
      expect(runSpy).not.toHaveBeenCalled();
      expect(loggedErrors()).toEqual([
        [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
      ]);
    },
  );

  it("fails before the hook of another module is called", async () => {
    const before = registerHook(() => ({ amount: 1 }));

    const result = await runCommand(
      priceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
    ]);
  });

  it("blames the schema, not the hooks, when the second parse is refused with a hook", async () => {
    const before = registerHook(() => undefined);

    await runCommand(
      priceCommand(z.object({ amount: z.string().transform(Number) })),
      { amount: "5" },
      undefined,
    );

    expect(before).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
    ]);
  });

  it("does not present the author's mistake as an invalid input of the user", async () => {
    const invalidInputMessage = vi.fn(() => "Enter an amount");

    const result = await runCommand(
      priceCommand(z.object({ amount: z.string().transform(Number) }), {
        invalidInputMessage,
      }),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(invalidInputMessage).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
    ]);
  });

  it("a caller without the permission is still denied first", async () => {
    const result = await runCommand(
      priceCommand(CENTS, {
        permission: "probe.manage",
        deniedMessage: "Price denied",
      }),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Price denied" });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("fails again on a second call", async () => {
    const command = priceCommand(CENTS);

    const first = await runCommand(command, { amount: "5" }, undefined);
    const second = await runCommand(command, { amount: "5" }, undefined);

    expect(first).toEqual(FAILURE_RESULT);
    expect(second).toEqual(FAILURE_RESULT);
    expect(runSpy).not.toHaveBeenCalled();
  });

  test.prop([fc.integer({ min: 1, max: 1_000_000 }), fc.boolean()])(
    "no amount reaches run multiplied twice, with or without a hook",
    async (amount, withHook) => {
      hookStore.entries.length = 0;
      runSpy.mockClear();
      const before = withHook ? registerHook(() => undefined) : vi.fn();
      const command = cachedCommand(CENTS);

      const result = await runCommand(
        command,
        { amount: String(amount) },
        undefined,
      );

      expect(result).toEqual(FAILURE_RESULT);
      expect(before).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();
    },
  );
});

class Money {
  readonly cents: number;
  constructor(value: number | Money) {
    this.cents = value instanceof Money ? value.cents : value;
  }
}

const ATTACHMENT = new File(["report"], "report.txt", { type: "text/plain" });
const FORM = new FormData();
FORM.set("attachment", ATTACHMENT);

function hasInvalidDate(value: unknown): boolean {
  return inspect(value, {
    depth: Infinity,
    maxArrayLength: Infinity,
  }).includes("Invalid Date");
}

// WHY: on Node 22 isDeepStrictEqual says that two invalid dates differ, wherever they are.
const valueWithoutInvalidDate = fc
  .anything({
    withBigInt: true,
    withDate: true,
    withMap: true,
    withSet: true,
    withSparseArray: true,
    withTypedArray: true,
  })
  .filter((value) => !hasInvalidDate(value));

type AcceptedCase = [string, CommandSchema, unknown, unknown];

const ACCEPTED: AcceptedCase[] = [
  [
    "trim and lower case",
    z.object({ name: z.string().trim().toLowerCase() }),
    { name: " Ada " },
    { name: "ada" },
  ],
  [
    "a coerced number with a default, key left out",
    z.object({ limit: z.coerce.number().default(10) }),
    {},
    { limit: 10 },
  ],
  [
    "a coerced number with a default, text given",
    z.object({ limit: z.coerce.number().default(10) }),
    { limit: "3" },
    { limit: 3 },
  ],
  [
    "a coerced date",
    z.object({ due: z.coerce.date() }),
    { due: "2027-01-04" },
    { due: new Date("2027-01-04T00:00:00.000Z") },
  ],
  [
    "a pipe after a normalization",
    z.object({ email: z.string().trim().toLowerCase().pipe(z.email()) }),
    { email: " Ada@Example.com " },
    { email: "ada@example.com" },
  ],
  [
    "a transform that normalizes an id",
    z.object({ id: z.uuid().transform((value) => value.toLowerCase()) }),
    { id: "0190A000-0000-7000-8000-00000000000A" },
    { id: "0190a000-0000-7000-8000-00000000000a" },
  ],
  [
    "a conversion that also takes its own result",
    z.object({
      amount: z.union([z.string().transform(Number), z.number()]),
    }),
    { amount: "5" },
    { amount: 5 },
  ],
  [
    "a preprocess that splits only a text",
    z.object({
      tags: z.preprocess(
        (v) => (typeof v === "string" ? v.split(",") : v),
        z.array(z.string()),
      ),
    }),
    { tags: "a,b" },
    { tags: ["a", "b"] },
  ],
  [
    "a list without repeats, sorted",
    z.object({
      tags: z.array(z.string()).transform((tags) => [...new Set(tags)].sort()),
    }),
    { tags: ["b", "a", "b"] },
    { tags: ["a", "b"] },
  ],
  [
    "a rounded amount",
    z.object({
      amount: z.number().transform((n) => Math.round(n * 100) / 100),
    }),
    { amount: 19.999 },
    { amount: 20 },
  ],
  [
    "an optional field left out",
    z.object({ id: z.string(), note: z.string().trim().optional() }),
    { id: "a" },
    { id: "a" },
  ],
  [
    "an optional field given as undefined",
    z.object({ note: z.string().optional() }),
    { note: undefined },
    { note: undefined },
  ],
  [
    "an empty text of an optional field read as undefined",
    z.object({
      note: z
        .string()
        .optional()
        .transform((v) => (v === "" ? undefined : v)),
    }),
    { note: "" },
    { note: undefined },
  ],
  [
    "a preprocessed optional field left out",
    z.object({
      note: z.preprocess(
        (v) => (v === "" ? undefined : v),
        z.string().optional(),
      ),
    }),
    {},
    {},
  ],
  [
    "NaN",
    z.object({ ratio: z.unknown().transform(Number) }),
    { ratio: "none" },
    { ratio: Number.NaN },
  ],
  [
    "NaN in the keys of a Map and the members of a Set",
    z.object({ seen: z.any().transform((v) => structuredClone(v)) }),
    {
      seen: [
        new Map<unknown, number>([
          [Number.NaN, 1],
          [{ ratio: Number.NaN }, 2],
        ]),
        new Set([Number.NaN, [Number.NaN]]),
      ],
    },
    {
      seen: [
        new Map<unknown, number>([
          [Number.NaN, 1],
          [{ ratio: Number.NaN }, 2],
        ]),
        new Set([Number.NaN, [Number.NaN]]),
      ],
    },
  ],
  [
    "an invalid date the schema passes on",
    z.object({ due: z.any() }),
    { due: new Date(Number.NaN) },
    { due: new Date(Number.NaN) },
  ],
  [
    "minus zero",
    z.object({ delta: z.number().transform((n) => Math.round(n)) }),
    { delta: -0.4 },
    { delta: -0 },
  ],
  [
    "a coerced bigint",
    z.object({ total: z.coerce.bigint() }),
    { total: "9007199254740993" },
    { total: BigInt("9007199254740993") },
  ],
  [
    "a Map with object values",
    z.object({
      prices: z.map(z.string(), z.object({ net: z.coerce.number() })),
    }),
    {
      prices: new Map([
        ["b", { net: "2" }],
        ["a", { net: "1" }],
      ]),
    },
    {
      prices: new Map([
        ["b", { net: 2 }],
        ["a", { net: 1 }],
      ]),
    },
  ],
  [
    "a Set of objects",
    z.object({ people: z.set(z.object({ name: z.string().trim() })) }),
    { people: new Set([{ name: " Ada" }, { name: "Eve" }]) },
    { people: new Set([{ name: "Ada" }, { name: "Eve" }]) },
  ],
  [
    "a new class instance on each parse",
    z.object({
      price: z
        .union([z.number(), z.instanceof(Money)])
        .transform((value) => new Money(value)),
    }),
    { price: 500 },
    { price: new Money(500) },
  ],
  [
    "a new URL on each parse",
    z.object({
      site: z
        .union([z.url(), z.instanceof(URL)])
        .transform((value) => new URL(value)),
    }),
    { site: "https://shop.example" },
    { site: new URL("https://shop.example/") },
  ],
  [
    "unknown keys let through",
    z.looseObject({ name: z.string().trim() }),
    { extra: { b: 1, a: [2] }, name: " Ada " },
    { name: "Ada", extra: { a: [2], b: 1 } },
  ],
];

describe("runCommand: an input schema that accepts its own output", () => {
  it.each(ACCEPTED)("%s runs", async (_case, schema, input, expected) => {
    const result = await runCommand(priceCommand(schema), input, undefined);

    expect(result.success).toBe(true);
    expect(runInputs()).toStrictEqual([expected]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it.each(ACCEPTED)(
    "%s runs next to a hook that returns nothing, and the hook sees the same value",
    async (_case, schema, input, expected) => {
      const before = registerHook(() => undefined);

      const result = await runCommand(priceCommand(schema), input, undefined);

      expect(result.success).toBe(true);
      expect(before.mock.calls.map(([seen]) => seen)).toStrictEqual([expected]);
      expect(runInputs()).toStrictEqual([expected]);
    },
  );

  it("a coerced date reaches run as a Date with the same instant", async () => {
    await runCommand(
      priceCommand(z.object({ due: z.coerce.date() })),
      { due: "2027-01-04" },
      undefined,
    );

    const [{ due }] = runInputs() as [{ due: Date }];
    expect(due).toBeInstanceOf(Date);
    expect(due.toISOString()).toBe("2027-01-04T00:00:00.000Z");
  });

  it("a generated default is kept: run gets the value the hook saw", async () => {
    let made = 0;
    const requestId = z.string().default(() => {
      made += 1;
      return `request-${made}`;
    });
    const seen: unknown[] = [];
    registerHook((input) => {
      seen.push(input.requestId);
    });

    const result = await runCommand(
      priceCommand(z.object({ requestId })),
      {},
      undefined,
    );

    expect(result.success).toBe(true);
    expect(seen).toEqual([expect.stringMatching(/^request-\d+$/)]);
    expect(runInputs()).toStrictEqual([{ requestId: seen[0] }]);
  });

  it("a File and a FormData reach run as the same objects", async () => {
    await runCommand(
      priceCommand(
        z.object({
          attachment: z.file(),
          all: z.array(z.file()),
          form: z.instanceof(FormData),
        }),
      ),
      { attachment: ATTACHMENT, all: [ATTACHMENT], form: FORM },
      undefined,
    );

    const [accepted] = runInputs() as [
      { attachment: File; all: File[]; form: FormData },
    ];
    expect(accepted.attachment).toBe(ATTACHMENT);
    expect(accepted.all[0]).toBe(ATTACHMENT);
    expect(accepted.form).toBe(FORM);
  });

  it("20000 rows run", async () => {
    const rows = Array.from({ length: 20_000 }, (_, index) => ({
      id: ` row-${index} `,
      quantity: String(index),
    }));

    const result = await runCommand(
      priceCommand(
        z.object({
          rows: z.array(
            z.object({ id: z.string().trim(), quantity: z.coerce.number() }),
          ),
        }),
      ),
      { rows },
      undefined,
    );

    expect(result.success).toBe(true);
    const [accepted] = runInputs() as [{ rows: unknown[] }];
    expect(accepted.rows).toHaveLength(20_000);
    expect(accepted.rows[19_999]).toStrictEqual({
      id: "row-19999",
      quantity: 19_999,
    });
  });

  test.prop([fc.string({ unit: "binary" }), fc.boolean()])(
    "no text is refused by a schema that trims and lowers it",
    async (name, withHook) => {
      hookStore.entries.length = 0;
      if (withHook) {
        registerHook(() => undefined);
      }

      const result = await runCommand(
        cachedCommand(z.object({ name: z.string().trim().toLowerCase() })),
        { name },
        undefined,
      );

      expect(result.success).toBe(true);
    },
  );

  test.prop([valueWithoutInvalidDate])(
    "no value is refused by a schema that returns an equal copy each time",
    async (value) => {
      const result = await runCommand(
        cachedCommand(
          z.object({ value: z.any().transform((v) => structuredClone(v)) }),
        ),
        { value },
        undefined,
      );

      expect(result.success).toBe(true);
    },
  );
});

describe("runCommand: hooks behind an input schema that accepts its own output", () => {
  const TEXT_ID = z.object({ id: z.string().trim() });

  it("a hook returning a number for a text field is blamed for it", async () => {
    registerHook(() => ({ id: 42 }));

    const result = await runCommand(
      priceCommand(TEXT_ID),
      { id: "a" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(runSpy).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([[FAILURE, "CommandError", HOOK_ERROR]]);
  });

  it("a hook may return a value the schema still has to normalize", async () => {
    registerHook(() => ({ id: "  b  " }));

    const result = await runCommand(
      priceCommand(TEXT_ID),
      { id: "a" },
      undefined,
    );

    expect(result.success).toBe(true);
    expect(runInputs()).toStrictEqual([{ id: "b" }]);
  });

  it("a hook may change the input in place", async () => {
    registerHook((input) => {
      input.id = " c ";
    });

    const result = await runCommand(
      priceCommand(TEXT_ID),
      { id: "a" },
      undefined,
    );

    expect(result.success).toBe(true);
    expect(runInputs()).toStrictEqual([{ id: "c" }]);
  });
});

describe("runCommand on a self command: an input schema that changes its own output", () => {
  const SELF_FAILURE_RESULT = {
    success: false,
    code: "account.name-save-failed",
    error: "Could not save your name.",
  };
  const SELF_ERROR =
    "input schema of account.price does not accept its own output: move the .transform() into run";

  it("fails the command with its own key, run not called", async () => {
    const result = await runCommand(
      selfPriceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual(SELF_FAILURE_RESULT);
    expect(runSpy).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      ["account.name-save-failed", "CommandError", SELF_ERROR],
    ]);
  });

  it("fails before a self hook is called", async () => {
    const before = registerSelfHook(() => ({ amount: 1 }));

    const result = await runCommand(
      selfPriceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual(SELF_FAILURE_RESULT);
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe("runCommand: the dev console steps around the check", () => {
  interface RecordedCommand {
    input: unknown;
    failedAt: string | null;
    thrown: { name: string; message: string } | null;
    steps: { name: string }[];
  }

  function captureCommands(): RecordedCommand[] {
    const entries: RecordedCommand[] = [];
    installDevtoolsSink(
      {
        record: (kind, data) => {
          if (kind === "command") {
            entries.push(data as unknown as RecordedCommand);
          }
        },
      },
      vi.fn(),
    );
    return entries;
  }

  it("a command without hooks records the same steps in the same order", async () => {
    const entries = captureCommands();

    await runCommand(
      priceCommand(z.object({ name: z.string().trim() })),
      { name: " Ada " },
      undefined,
    );

    expect(entries).toHaveLength(1);
    expect(entries[0].steps.map(({ name }) => name)).toEqual([
      "module-enabled",
      "declared",
      "session",
      "confirmation",
      "parse",
      "permission",
      "reparse",
      "organization",
      "run",
    ]);
  });

  it("a refused schema with a hook fails at reparse, before the hook step", async () => {
    registerHook(() => undefined);
    const entries = captureCommands();

    await runCommand(priceCommand(CENTS), { amount: "5" }, undefined);

    expect(entries).toHaveLength(1);
    expect(entries[0].input).toEqual({ amount: 500 });
    expect(entries[0].failedAt).toBe("reparse");
    expect(entries[0].thrown).toMatchObject({
      name: "CommandError",
      message: OWN_OUTPUT_ERROR,
    });
    expect(entries[0].steps.map(({ name }) => name)).not.toContain(
      "hook:probe.check",
    );
  });

  it("a refused schema without hooks fails at reparse and shows the parsed input", async () => {
    const entries = captureCommands();

    await runCommand(priceCommand(CENTS), { amount: "5" }, undefined);

    expect(entries).toHaveLength(1);
    expect(entries[0].input).toEqual({ amount: 500 });
    expect(entries[0].failedAt).toBe("reparse");
    expect(entries[0].thrown).toMatchObject({
      name: "CommandError",
      message: OWN_OUTPUT_ERROR,
    });
    expect(entries[0].steps.map(({ name }) => name)).toEqual([
      "module-enabled",
      "declared",
      "session",
      "confirmation",
      "parse",
      "permission",
      "reparse",
    ]);
  });
});

function logged(): string {
  return inspect(
    Object.values(mockLogger).flatMap((log) => log.mock.calls),
    { depth: Infinity },
  );
}

describe("runCommand in development: an input schema that changes its own output", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it.each([
    ["without a hook", false],
    ["with a hook", true],
  ])("fails the command %s", async (_case, withHook) => {
    if (withHook) {
      registerHook(() => undefined);
    }

    const result = await runCommand(
      priceCommand(CUT_AFTER_TRIM),
      { code: "abcd efg" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(runSpy).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
    ]);
  });
});

describe("runCommand in production: an input schema that changes its own output", () => {
  const WARNING = [OWN_OUTPUT_ERROR, { command: "probe.price" }];

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
  });

  it.each<[string, CommandSchema, unknown, unknown]>([
    ["a multiplied number", CENTS, { amount: "5" }, { amount: 500 }],
    [
      "a text cut after trimming",
      CUT_AFTER_TRIM,
      { code: "abcd efg" },
      { code: "abcd " },
    ],
    [
      "an empty text turned into null",
      z.object({ note: z.string().transform((v) => (v === "" ? null : v)) }),
      { note: "" },
      { note: null },
    ],
    [
      "a second value hidden behind a catch",
      z.object({ amount: z.string().transform(Number).catch(0) }),
      { amount: "5" },
      { amount: 5 },
    ],
    [
      "a transform that throws on its own output",
      SPLIT_TEXT,
      { tags: "a,b" },
      { tags: ["a", "b"] },
    ],
  ])(
    "without hooks run gets the first parse of %s, with a warning",
    async (_case, schema, input, expected) => {
      const result = await runCommand(priceCommand(schema), input, undefined);

      expect(result).toEqual({ success: true, data: expected });
      expect(runInputs()).toStrictEqual([expected]);
      expect(mockLogger.warn.mock.calls).toEqual([WARNING]);
      expect(mockLogger.error).not.toHaveBeenCalled();
    },
  );

  it("a self command without hooks gets the first parse, with a warning of its own key", async () => {
    const result = await runCommand(
      selfPriceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual({ success: true, data: { amount: 500 } });
    expect(mockLogger.warn.mock.calls).toEqual([
      [
        "input schema of account.price does not accept its own output: move the .transform() into run",
        { command: "account.price" },
      ],
    ]);
  });

  it("two calls of one command run with their own values and warn once", async () => {
    const command = priceCommand(CENTS);

    await runCommand(command, { amount: "5" }, undefined);
    await runCommand(command, { amount: "7" }, undefined);

    expect(runInputs()).toStrictEqual([{ amount: 500 }, { amount: 700 }]);
    expect(mockLogger.warn.mock.calls).toEqual([WARNING]);
  });

  it("two commands warn twice, each with its own key", async () => {
    await runCommand(priceCommand(CENTS), { amount: "5" }, undefined);
    await runCommand(
      priceCommand(CENTS, { key: "probe.order" }),
      { amount: "5" },
      undefined,
    );

    expect(mockLogger.warn.mock.calls).toEqual([
      WARNING,
      [
        "input schema of probe.order does not accept its own output: move the .transform() into run",
        { command: "probe.order" },
      ],
    ]);
  });

  it("a harmless first call does not use up the warning", async () => {
    const command = priceCommand(CUT_AFTER_TRIM);

    await runCommand(command, { code: "abc" }, undefined);
    expect(mockLogger.warn).not.toHaveBeenCalled();
    await runCommand(command, { code: "abcd efg" }, undefined);

    expect(mockLogger.warn.mock.calls).toEqual([WARNING]);
  });

  it.each<[string, CommandSchema, unknown]>([
    ["a multiplied number", CENTS, { amount: "5" }],
    ["a text cut after trimming", CUT_AFTER_TRIM, { code: "abcd efg" }],
  ])(
    "with an enabled hook %s fails the command before the hook",
    async (_case, schema, input) => {
      const before = registerHook(() => undefined);

      const result = await runCommand(priceCommand(schema), input, undefined);

      expect(result).toEqual(FAILURE_RESULT);
      expect(before).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();
      expect(loggedErrors()).toEqual([
        [FAILURE, "CommandError", OWN_OUTPUT_ERROR],
      ]);
    },
  );

  it("with an enabled self hook a self command fails before the hook", async () => {
    const before = registerSelfHook(() => undefined);

    const result = await runCommand(
      selfPriceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result.success).toBe(false);
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a hook of a module that is not enabled does not make the command fail", async () => {
    const before = vi.fn<CommandHook["before"]>(() => undefined);
    hookStore.entries.push({
      module: "ghost",
      command: "probe.price",
      hook: { id: "ghost.check", before },
    });

    const result = await runCommand(
      priceCommand(CENTS),
      { amount: "5" },
      undefined,
    );

    expect(result).toEqual({ success: true, data: { amount: 500 } });
    expect(before).not.toHaveBeenCalled();
  });

  it("another organization's id in a scoped field is refused, also when the schema changes its output", async () => {
    const command = priceCommand(
      z.object({
        amount: z.coerce.number().transform((n) => n * 100),
        workspaceId: z.string().meta({ organizationScoped: true }),
      }),
    );

    const foreign = await runCommand(
      command,
      { amount: "5", workspaceId: "org-b" },
      undefined,
    );
    const own = await runCommand(
      command,
      { amount: "5", workspaceId: "org-a" },
      undefined,
    );

    expect(foreign).toEqual(FAILURE_RESULT);
    expect(own.success).toBe(true);
    expect(runInputs()).toStrictEqual([{ amount: 500, workspaceId: "org-a" }]);
    expect(loggedErrors()).toEqual([
      [
        FAILURE,
        "CommandError",
        "organization-scoped field rejected for probe.price: workspaceId",
      ],
    ]);
  });

  it.each(ACCEPTED)(
    "%s runs without a warning",
    async (_case, schema, input, expected) => {
      await runCommand(priceCommand(schema), input, undefined);

      expect(runInputs()).toStrictEqual([expected]);
      expect(mockLogger.warn).not.toHaveBeenCalled();
    },
  );

  it("a hook returning a number for a text field is still blamed for it", async () => {
    registerHook(() => ({ id: 42 }));

    const result = await runCommand(
      priceCommand(z.object({ id: z.string() })),
      { id: "a" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(loggedErrors()).toEqual([[FAILURE, "CommandError", HOOK_ERROR]]);
  });

  test.prop([fc.string({ unit: "grapheme" })])(
    "no text makes a command that cuts it fail",
    async (code) => {
      const result = await runCommand(
        cachedCommand(CUT_AFTER_TRIM),
        { code },
        undefined,
      );

      expect(result.success).toBe(true);
    },
  );
});

describe("runCommand: the log of an input schema that changes its own output", () => {
  it.each([
    ["production", false],
    ["production", true],
    ["development", false],
    ["development", true],
  ])(
    "has no input value in %s (with a hook: %s)",
    async (environment, withHook) => {
      vi.stubEnv("NODE_ENV", environment);
      if (withHook) {
        registerHook(() => undefined);
      }

      await runCommand(
        priceCommand(
          z.object({ token: z.string().transform((v) => `ref-${v}`) }),
        ),
        { token: "hidden-7731" },
        undefined,
      );

      expect(logged()).toContain(OWN_OUTPUT_ERROR);
      expect(logged()).not.toContain("hidden-7731");
    },
  );
});

describe("runCommand: an organization-scoped field behind the check", () => {
  const SCOPED = z.object({
    name: z.string().trim(),
    workspaceId: z.string().trim().meta({ organizationScoped: true }),
  });

  it("a member of org-a sending org-b is refused, run not called", async () => {
    const result = await runCommand(
      priceCommand(SCOPED),
      { name: " Ada ", workspaceId: "org-b" },
      undefined,
    );

    expect(result).toEqual(FAILURE_RESULT);
    expect(runSpy).not.toHaveBeenCalled();
    expect(loggedErrors()).toEqual([
      [
        FAILURE,
        "CommandError",
        "organization-scoped field rejected for probe.price: workspaceId",
      ],
    ]);
  });

  it("a member of org-a sending org-a runs", async () => {
    await runCommand(
      priceCommand(SCOPED),
      { name: " Ada ", workspaceId: " org-a " },
      undefined,
    );

    expect(runInputs()).toStrictEqual([{ name: "Ada", workspaceId: "org-a" }]);
  });
});
