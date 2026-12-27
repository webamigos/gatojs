// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createCollector } from "../collector";
import { createSink } from "../sink";
import { createClock, createHexRandom } from "./collector-helpers";

vi.mock("@/modules.data.generated", () => {
  const modules: ModuleDef[] = [
    {
      key: "devtools",
      public: true,
      nav: [],
      routePrefixes: ["/gato-devtools"],
    },
  ];
  return { modules };
});

const MAIL = {
  templateId: "test.greeting",
  to: "an*@example.com",
  subject: "Hello Ann",
  locale: "en",
  delivery: "console",
  transport: null,
  organizationId: null,
  sensitive: false,
  html: "<p>Hello Ann</p>",
  attachments: [],
  error: null,
};

async function recorded(
  kind: string,
  data: unknown,
  secretValues: ReadonlyMap<string, string> = new Map(),
): Promise<Record<string, unknown>> {
  const collector = createCollector({
    now: createClock().now,
    random: createHexRandom(),
  });
  const session = collector.openSession();
  createSink(collector, {
    secretValues: () => secretValues,
    attribute: async () => ({ session, page: null, requestId: null }),
    sqlParams: () => false,
    onUnknownKind: () => undefined,
  }).record(kind, data);
  await collector.settled();
  const { entries } = collector.entriesFor(session, {
    since: 0,
    limit: 10,
    loopback: true,
  });
  expect(entries).toHaveLength(1);
  return entries[0]?.data as Record<string, unknown>;
}

describe("the html of a recorded mail", () => {
  it.each([2913, 24_000])("of %i characters arrives whole", async (length) => {
    const html = "h".repeat(length);

    expect(await recorded("devtools.mail", { ...MAIL, html })).toEqual({
      ...MAIL,
      html,
    });
  });

  it("of 24,001 characters is cut", async () => {
    const data = await recorded("devtools.mail", {
      ...MAIL,
      html: "h".repeat(24_001),
    });

    expect(data.html).toBe(`${"h".repeat(24_000)}[TRUNCATED 1]`);
  });

  it("stays null for a mail without html", async () => {
    expect(await recorded("devtools.mail", { ...MAIL, html: null })).toEqual({
      ...MAIL,
      html: null,
    });
  });

  it("has its links, tokens and secret values hidden over the whole length", async () => {
    const data = await recorded(
      "devtools.mail",
      {
        ...MAIL,
        html: `${"x".repeat(20_000)} /accept-invitation/inv-1 /api/storage/links/link-2 ?token=tok-3 env-secret-value-4 end`,
      },
      new Map([["env-secret-value-4", "MY_SECRET"]]),
    );

    expect(String(data.html).slice(20_000)).toBe(
      " /accept-invitation/[REDACTED] /api/storage/links/[REDACTED] ?token=[REDACTED] [REDACTED:MY_SECRET] end",
    );
  });

  it("makes the entry a truncated one when it is over 32 KB in bytes", async () => {
    const data = await recorded("devtools.mail", {
      ...MAIL,
      html: "\u6f22".repeat(20_000),
    });

    expect(data.truncated).toBe(true);
    expect(data.bytes).toBeGreaterThan(32_768);
  });
});

describe("a mail entry that holds no mail", () => {
  it.each([null, "no mail"])("is recorded as it is: %j", async (data) => {
    expect(await recorded("devtools.mail", data)).toBe(data);
  });
});

describe("every other recorded string", () => {
  it("of a mail is still cut at 2,000 characters", async () => {
    const data = await recorded("devtools.mail", {
      ...MAIL,
      subject: "s".repeat(2001),
      error: "e".repeat(2002),
    });

    expect(data.subject).toBe(`${"s".repeat(2000)}[TRUNCATED 1]`);
    expect(data.error).toBe(`${"e".repeat(2000)}[TRUNCATED 2]`);
  });

  it("of another kind is still cut at 2,000 characters, also when it is called html", async () => {
    const data = await recorded("log", {
      level: "info",
      message: "m".repeat(2001),
      attributes: { html: "h".repeat(2003) },
      html: "h".repeat(2004),
    });

    expect(data).toEqual({
      level: "info",
      message: `${"m".repeat(2000)}[TRUNCATED 1]`,
      attributes: { html: `${"h".repeat(2000)}[TRUNCATED 3]` },
      html: `${"h".repeat(2000)}[TRUNCATED 4]`,
    });
  });
});
