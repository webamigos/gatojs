import { beforeEach, describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { logger } from "@/shared/lib/logger";
import { trackAudit, type AuditEvent, type AuditSink } from "../audit";

const ORGANIZATION_EVENT = {
  organizationId: "o1",
  actorUserId: "u1",
  action: "record.archived",
  entityType: "contracts.contract",
  entityId: "c1",
} satisfies AuditEvent;

const ACCOUNT_EVENT = {
  organizationId: null,
  subjectUserId: "u1",
  actorUserId: "u1",
  action: "account.name-changed",
} satisfies AuditEvent;

async function delivered(event: AuditEvent): Promise<AuditEvent> {
  const sink = vi.fn<AuditSink>(async () => undefined);
  await trackAudit(event, [sink]);
  expect(sink).toHaveBeenCalledTimes(1);
  return sink.mock.calls[0]![0];
}

async function deliveredData(newData: unknown): Promise<unknown> {
  return (await delivered({ ...ORGANIZATION_EVENT, newData })).newData;
}

function deepFreeze<Value>(value: Value): Value {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const text = fc.string({
  unit: fc.constantFrom(
    "a",
    " ",
    "\u017c",
    "\u{1f600}",
    "\ufffd",
    "\ud83d",
    "\ude00",
    "\u0000",
  ),
  maxLength: 8,
});

const wellFormedText = fc.string({
  unit: fc.constantFrom("a", " ", "\u017c", "\u{1f600}", "\ufffd", "\n"),
  maxLength: 8,
});

function metadata(texts: fc.Arbitrary<string>) {
  return fc.object({
    key: texts,
    values: [texts, fc.integer(), fc.boolean(), fc.constant(null)],
    maxDepth: 3,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the metadata that trackAudit gives to a sink", () => {
  it.each([
    ["half of a character at the end", "x\ud800", "x\ufffd"],
    ["half of a character at the start", "\udc00x", "\ufffdx"],
    ["a null character", "a\u0000b", "a\ufffdb"],
    [
      "each of several such characters",
      "\u0000a\u0000\ud800b\ud800",
      "\ufffda\ufffd\ufffdb\ufffd",
    ],
    ["halves in the wrong order", "\ude00\ud83d", "\ufffd\ufffd"],
    ["half before a whole emoji", "\ud83d\u{1f600}", "\ufffd\u{1f600}"],
    ["a whole emoji", "Sold \u{1f600}", "Sold \u{1f600}"],
    [
      "ordinary text",
      "Za\u017c\u00f3\u0142\u0107\n\t",
      "Za\u017c\u00f3\u0142\u0107\n\t",
    ],
  ])("holds %s as text that can be stored", async (_what, given, stored) => {
    expect(await deliveredData({ reason: given })).toEqual({ reason: stored });
    expect(await deliveredData(given)).toBe(stored);
  });

  it("can be stored in keys and values at any depth", async () => {
    expect(
      await deliveredData({
        "k\u0000": "v\ud800",
        list: ["a\u0000", ["b\udc00", { "c\ud800": "d\u0000" }]],
        nested: { deeper: { "e\udc00": { f: "g\ud800" } } },
      }),
    ).toEqual({
      "k\ufffd": "v\ufffd",
      list: ["a\ufffd", ["b\ufffd", { "c\ufffd": "d\ufffd" }]],
      nested: { deeper: { "e\ufffd": { f: "g\ufffd" } } },
    });
  });

  it.each([
    ["an organization", ORGANIZATION_EVENT],
    ["an account", ACCOUNT_EVENT],
  ])("can be stored before and after a change of %s", async (_what, event) => {
    expect(
      await delivered({
        ...event,
        oldData: { name: "old\u0000" },
        newData: { name: "new\ud800" },
      }),
    ).toEqual({
      ...event,
      oldData: { name: "old\ufffd" },
      newData: { name: "new\ufffd" },
    });
  });

  it("is the same for every sink", async () => {
    const first = vi.fn<AuditSink>(async () => {
      throw new Error("the first sink is down");
    });
    const second = vi.fn<AuditSink>(async () => undefined);

    await trackAudit({ ...ORGANIZATION_EVENT, newData: ["x\ud800"] }, [
      first,
      second,
    ]);

    expect(first.mock.calls[0]?.[0].newData).toEqual(["x\ufffd"]);
    expect(second.mock.calls[0]?.[0].newData).toEqual(["x\ufffd"]);
  });

  it("keeps every other value next to a changed text", async () => {
    const result = await deliveredData({
      text: "x\ud800",
      count: 7,
      ratio: 0.5,
      none: null,
      missing: undefined,
      yes: true,
      at: new Date("2027-01-05T10:00:00.123Z"),
      list: [1, null, new Date("2027-01-06T10:00:00.000Z")],
      empty: {},
      nothing: [],
    });

    expect(result).toStrictEqual({
      text: "x\ufffd",
      count: 7,
      ratio: 0.5,
      none: null,
      missing: undefined,
      yes: true,
      at: new Date("2027-01-05T10:00:00.123Z"),
      list: [1, null, new Date("2027-01-06T10:00:00.000Z")],
      empty: {},
      nothing: [],
    });
  });

  it.each([[undefined], [null], [0], [false], [""]])(
    "stays %j when that is all there is",
    async (value) => {
      expect(await deliveredData(value)).toBe(value);
    },
  );

  it("keeps the JSON form of a value that has its own", async () => {
    class Money {
      readonly #amount = "12.50";
      toJSON() {
        return this.#amount;
      }
    }

    expect(
      JSON.stringify(
        await deliveredData({ note: "x\ud800", price: new Money() }),
      ),
    ).toBe('{"note":"x\ufffd","price":"12.50"}');
  });

  it("is a copy, so the object of the caller stays as it was", async () => {
    const event = deepFreeze({
      ...ORGANIZATION_EVENT,
      oldData: { "k\u0000": ["a\ud800"] },
      newData: { deep: { text: "b\u0000" } },
    });

    const result = await delivered(event);

    expect(result.oldData).toEqual({ "k\ufffd": ["a\ufffd"] });
    expect(result.newData).toEqual({ deep: { text: "b\ufffd" } });
    expect(event.oldData).toStrictEqual({ "k\u0000": ["a\ud800"] });
    expect(event.newData).toStrictEqual({ deep: { text: "b\u0000" } });
  });

  it("never makes the caller fail, even when it cannot be read", async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const unreadable = {
      get text(): string {
        throw new Error("no text");
      },
    };

    for (const newData of [circular, unreadable]) {
      await expect(
        trackAudit({ ...ORGANIZATION_EVENT, newData }, [async () => undefined]),
      ).resolves.toBeUndefined();
    }
  });

  it.each([
    ["no data", {}],
    ["clean data", { oldData: { name: "old" }, newData: { name: "new" } }],
    ["not a number", { oldData: Number.NaN, newData: Number.NaN }],
  ])("comes in the event of the caller for %s", async (_what, data) => {
    const event = { ...ORGANIZATION_EVENT, ...data };

    expect(await delivered(event)).toBe(event);
  });

  it("changes only on the side with a replaced text", async () => {
    const clean = { name: "clean" };

    const changedOld = await delivered({
      ...ORGANIZATION_EVENT,
      oldData: { name: "x\u0000" },
      newData: clean,
    });
    const changedNew = await delivered({
      ...ORGANIZATION_EVENT,
      oldData: clean,
      newData: { name: "x\u0000" },
    });

    expect(changedOld.oldData).toStrictEqual({ name: "x\ufffd" });
    expect(changedOld.newData).toBe(clean);
    expect(changedNew.oldData).toBe(clean);
    expect(changedNew.newData).toStrictEqual({ name: "x\ufffd" });
  });

  it("is logged for every sink when it refers to itself", async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const sink = vi.fn<AuditSink>(async () => undefined);

    await expect(
      trackAudit({ ...ORGANIZATION_EVENT, oldData: circular }, [sink, sink]),
    ).resolves.toBeUndefined();

    expect(sink).not.toHaveBeenCalled();
    expect(vi.mocked(logger.error).mock.calls).toEqual([
      [
        "trackAudit failed",
        {
          action: "record.archived",
          organizationId: "o1",
          error: expect.any(RangeError),
        },
      ],
      [
        "trackAudit failed",
        {
          action: "record.archived",
          organizationId: "o1",
          error: expect.any(RangeError),
        },
      ],
    ]);
  });

  it("reaches the next sink after it could not be read once", async () => {
    const unreadable = new Error("no text yet");
    const read = vi
      .fn<() => string>()
      .mockImplementationOnce(() => {
        throw unreadable;
      })
      .mockReturnValue("x\u0000");
    const newData = {
      get text() {
        return read();
      },
    };
    const first = vi.fn<AuditSink>(async () => undefined);
    const second = vi.fn<AuditSink>(async () => undefined);

    await trackAudit({ ...ORGANIZATION_EVENT, newData }, [first, second]);

    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls[0]?.[0].newData).toStrictEqual({
      text: "x\ufffd",
    });
    expect(vi.mocked(logger.error).mock.calls).toEqual([
      [
        "trackAudit failed",
        { action: "record.archived", organizationId: "o1", error: unreadable },
      ],
    ]);
  });

  test.prop([metadata(text)])(
    "has no half of a character and no null character",
    async (newData) => {
      const json = JSON.stringify(await deliveredData(newData));

      expect(json).not.toMatch(/\\u(?:0000|d[89a-f])/);
    },
  );

  test.prop([metadata(wellFormedText)])(
    "is what the caller gave when all of it can be stored",
    async (newData) => {
      expect(await deliveredData(newData)).toEqual(newData);
    },
  );
});
