import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OutboundPolicy } from "@/shared/lib/outbound";
import {
  createEndpointSchema,
  deliveryIdSchema,
  deliveryListSchema,
  endpointIdSchema,
  endpointUrlSchema,
  invalidEndpointCode,
  setEndpointEnabledSchema,
  updateEndpointSchema,
} from "../webhook.schemas";

const PRODUCTION: OutboundPolicy = { allowHttp: false };
const LOCAL: OutboundPolicy = { allowHttp: true };
const PARTNER_ONLY: OutboundPolicy = { allowedHosts: ["*.partner.example"] };
const ID = "0190a000-0000-7000-8000-000000000001";
const VALID = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["organizations.member-added"],
};

function urlWithCredentials(): string {
  const url = new URL("https://hooks.example.com/in");
  url.username = "someone";
  url.password = "hidden";
  return url.toString();
}

function accepts(
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
): boolean {
  return schema.safeParse(value).success;
}

describe("endpointUrlSchema", () => {
  it.each([
    "https://hooks.example.com/in",
    "https://hooks.example.com:8443/in",
    "https://hooks.example.com/in?key=value",
  ])("accepts %s and keeps it unchanged", (url) => {
    expect(endpointUrlSchema(PRODUCTION).parse(url)).toBe(url);
  });

  it.each([
    [" https://HOOKS.example.com/in ", "https://hooks.example.com/in"],
    ["https://hooks.example.com", "https://hooks.example.com/"],
    ["\nhttps://hooks.example.com/in\r\n", "https://hooks.example.com/in"],
    ["https://hooks.example.com/i\nn", "https://hooks.example.com/in"],
    ["https://hooks.example.com/i\tn", "https://hooks.example.com/in"],
    [
      "https://hooks.example.com/\u202ein",
      "https://hooks.example.com/%E2%80%AEin",
    ],
    ["https://hooks.example.com/\u0000in", "https://hooks.example.com/%00in"],
    ["HTTPS:hooks.example.com", "https://hooks.example.com/"],
    ["https://hooks.example.com:443/in", "https://hooks.example.com/in"],
    ["https://hooks.example.com/a/../in", "https://hooks.example.com/in"],
    ["https://hooks.example.com/IN", "https://hooks.example.com/IN"],
    [
      "https://\u017c\u00f3\u0142w.example.com/in",
      "https://xn--w-uga1v8h.example.com/in",
    ],
  ])("turns %j into the parsed address %s", (typed, parsed) => {
    expect(endpointUrlSchema(PRODUCTION).parse(typed)).toBe(parsed);
  });

  it.each([
    ["a direction override in the host", "https://ho\u202eoks.example.com/in"],
    [
      "a direction override before the scheme",
      "\u202ehttps://hooks.example.com/in",
    ],
    ["a NUL in the host", "https://ho\u0000oks.example.com/in"],
    ["a space in the host", "https://ho oks.example.com/in"],
    ["a loopback address written as one number", "https://2130706433/in"],
    ["a line break hiding a private address", "https://10.0.\n0.5/in"],
    [
      "an address that parses to more than 2048 characters",
      `https://hooks.example.com/${"\u017c".repeat(400)}`,
    ],
  ])("refuses %s as webhooks.invalid-url", (_label, url) => {
    const result = endpointUrlSchema(PRODUCTION).safeParse(url);

    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      "webhooks.invalid-url",
    ]);
  });

  test.prop([fc.string({ unit: "binary" })])(
    "accepts its own result again without a change",
    (path) => {
      const schema = endpointUrlSchema(PRODUCTION);
      const first = schema.safeParse(`https://hooks.example.com/${path}`);
      fc.pre(first.success);

      expect(schema.parse(first.data)).toBe(first.data);
    },
  );

  it.each([
    ["plain http", "http://hooks.example.com"],
    ["the metadata address", "https://169.254.169.254/latest"],
    ["a private address", "https://10.0.0.5/in"],
    ["a loopback address", "https://[::1]/in"],
    ["localhost", "https://localhost/in"],
    ["an internal name", "https://billing.internal/in"],
    ["https on port 8080", "https://hooks.example.com:8080/in"],
    ["a privileged port", "https://hooks.example.com:22/in"],
    ["credentials", urlWithCredentials()],
    ["a fragment", "https://hooks.example.com/in#part"],
    ["another scheme", "ftp://hooks.example.com/in"],
    ["no URL at all", "hooks"],
    ["an empty text", ""],
    ["a number", 5],
    ["nothing", undefined],
    [
      "an address over 2048 characters",
      `https://a.example/${"x".repeat(2048)}`,
    ],
  ])("refuses %s", (_label, url) => {
    expect(accepts(endpointUrlSchema(PRODUCTION), url)).toBe(false);
  });

  it("accepts http only when the policy allows it", () => {
    expect(
      accepts(endpointUrlSchema(LOCAL), "http://hooks.example.com/in"),
    ).toBe(true);
  });

  it("accepts only the hosts of the policy", () => {
    const schema = endpointUrlSchema(PARTNER_ONLY);

    expect(accepts(schema, "https://erp.partner.example/in")).toBe(true);
    expect(accepts(schema, "https://hooks.example.com")).toBe(false);
  });

  test.prop([fc.string()])("never throws on any text", (text) => {
    expect(() => endpointUrlSchema(PRODUCTION).safeParse(text)).not.toThrow();
  });
});

describe("createEndpointSchema", () => {
  const schema = createEndpointSchema(PRODUCTION);

  it("accepts a valid endpoint", () => {
    expect(schema.parse(VALID)).toEqual({
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["organizations.member-added"],
    });
  });

  it("accepts a description of 1 and of 200 characters", () => {
    expect(accepts(schema, { ...VALID, description: "x" })).toBe(true);
    expect(accepts(schema, { ...VALID, description: "x".repeat(200) })).toBe(
      true,
    );
  });

  it("returns the parsed address", () => {
    expect(
      schema.parse({ ...VALID, url: " https://HOOKS.example.com/in " }),
    ).toEqual({
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["organizations.member-added"],
    });
  });

  it.each([
    ["an empty description", { ...VALID, description: "" }],
    [
      "a description of 201 characters",
      { ...VALID, description: "x".repeat(201) },
    ],
    ["no description", { url: VALID.url, events: VALID.events }],
    ["no events", { ...VALID, events: [] }],
    ["a missing event list", { url: VALID.url, description: "ERP" }],
    [
      "an event that is not a webhook event",
      { ...VALID, events: ["users.banned"] },
    ],
    ["an unknown event", { ...VALID, events: ["organizations.nothing"] }],
    ["a wildcard", { ...VALID, events: ["*"] }],
    [
      "an event of the module itself",
      { ...VALID, events: ["webhooks.endpoint-created"] },
    ],
    [
      "one unknown event next to a known one",
      { ...VALID, events: ["organizations.member-added", "users.banned"] },
    ],
    [
      "the same event twice",
      {
        ...VALID,
        events: ["organizations.member-added", "organizations.member-added"],
      },
    ],
    ["a private address", { ...VALID, url: "https://10.0.0.5/in" }],
    ["a missing address", { description: "ERP", events: VALID.events }],
  ])("refuses %s", (_label, input) => {
    expect(accepts(schema, input)).toBe(false);
  });
});

describe("error codes of a refused endpoint", () => {
  const REFUSED: [string, OutboundPolicy, object, string][] = [
    ["no events", PRODUCTION, { events: [] }, "webhooks.no-events"],
    [
      "an event that is not a webhook event",
      PRODUCTION,
      { events: ["users.banned"] },
      "webhooks.unknown-event",
    ],
    [
      "a private address",
      PRODUCTION,
      { url: "https://10.0.0.5/in" },
      "webhooks.invalid-url",
    ],
    [
      "a host outside the policy",
      PARTNER_ONLY,
      { url: "https://hooks.example.com" },
      "webhooks.host-not-allowed",
    ],
  ];

  it.each(REFUSED)("create reports %s", (_label, policy, change, code) => {
    const result = createEndpointSchema(policy).safeParse({
      url: "https://erp.partner.example/in",
      description: "ERP",
      events: ["organizations.member-added"],
      ...change,
    });

    expect(result.error?.issues.map(({ message }) => message)).toEqual([code]);
  });

  it.each(REFUSED)("update reports %s", (_label, policy, change, code) => {
    const result = updateEndpointSchema(policy).safeParse({
      id: ID,
      ...change,
    });

    expect(result.error?.issues.map(({ message }) => message)).toEqual([code]);
  });
});

describe("characters of a description", () => {
  const create = createEndpointSchema(PRODUCTION);
  const update = updateEndpointSchema(PRODUCTION);

  it.each([
    ["a NUL", "ER\u0000P"],
    ["a NUL at the end", "ERP\u0000"],
    ["a tab", "ER\tP"],
    ["a line break", "ER\nP"],
    ["the last C0 control character", "ER\u001fP"],
    ["a DEL", "ER\u007fP"],
    ["the last C1 control character", "ER\u009fP"],
    ["the direction embedding U+202A", "ER\u202aP"],
    ["the direction override U+202E", "ER\u202eP"],
    ["the direction isolate U+2066", "ER\u2066P"],
    ["the direction isolate end U+2069", "ER\u2069P"],
  ])("refuses %s with webhooks.failed", (_label, description) => {
    const created = create.safeParse({ ...VALID, description });
    const updated = update.safeParse({ id: ID, description });

    expect(created.success).toBe(false);
    expect(updated.success).toBe(false);
    expect(created.error && invalidEndpointCode(created.error)).toBe(
      "webhooks.failed",
    );
    expect(updated.error && invalidEndpointCode(updated.error)).toBe(
      "webhooks.failed",
    );
  });

  it.each([
    ["an emoji with a zero-width joiner", "\u{1f469}\u200d\u{1f4bb} ERP"],
    [
      "Polish letters",
      "Za\u017c\u00f3\u0142\u0107 g\u0119\u015bl\u0105 ja\u017a\u0144",
    ],
    ["a no-break space", "ERP\u00a02"],
    ["a narrow no-break space", "ERP\u202f2"],
    ["Arabic letters", "\u0645\u0631\u062d\u0628\u0627"],
  ])("keeps %s", (_label, description) => {
    expect(create.parse({ ...VALID, description }).description).toBe(
      description,
    );
    expect(update.parse({ id: ID, description }).description).toBe(description);
  });
});

describe("updateEndpointSchema", () => {
  const schema = updateEndpointSchema(PRODUCTION);

  it("returns the parsed address", () => {
    expect(schema.parse({ id: ID, url: "HTTPS:hooks.example.com" })).toEqual({
      id: ID,
      url: "https://hooks.example.com/",
    });
  });

  it.each([
    ["the address", { id: ID, url: "https://new.example.com/in" }],
    ["the description", { id: ID, description: "ERP 2" }],
    ["the events", { id: ID, events: ["users.invited"] }],
  ])("accepts a change of only %s", (_label, input) => {
    expect(schema.parse(input)).toEqual(input);
  });

  it.each([
    ["no id", { description: "ERP 2" }],
    ["an id that is not a UUID", { id: "e-1", description: "ERP 2" }],
    ["http", { id: ID, url: "http://hooks.example.com" }],
    ["the metadata address", { id: ID, url: "https://169.254.169.254/latest" }],
    ["an empty event list", { id: ID, events: [] }],
    ["an unknown event", { id: ID, events: ["users.banned"] }],
    ["an empty description", { id: ID, description: "" }],
    [
      "a description of 201 characters",
      { id: ID, description: "x".repeat(201) },
    ],
  ])("refuses %s", (_label, input) => {
    expect(accepts(schema, input)).toBe(false);
  });
});

describe("endpointIdSchema and deliveryIdSchema", () => {
  it("take a UUID under their own key", () => {
    expect(endpointIdSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(deliveryIdSchema.parse({ deliveryId: ID })).toEqual({
      deliveryId: ID,
    });
  });

  it.each([{}, { id: "e-1" }, { id: 7 }, { deliveryId: "d-1" }, null])(
    "refuse %j",
    (input) => {
      expect(accepts(endpointIdSchema, input)).toBe(false);
      expect(accepts(deliveryIdSchema, input)).toBe(false);
    },
  );
});

describe("ids typed in another case", () => {
  const TYPED = "0190A000-0000-7000-8000-0000000000AB";
  const STORED = "0190a000-0000-7000-8000-0000000000ab";

  it("become the lower-case id of the row in every contract", () => {
    expect(endpointIdSchema.parse({ id: TYPED })).toEqual({ id: STORED });
    expect(
      setEndpointEnabledSchema.parse({ id: TYPED, enabled: true }),
    ).toEqual({ id: STORED, enabled: true });
    expect(
      updateEndpointSchema(PRODUCTION).parse({ id: TYPED, description: "ERP" }),
    ).toEqual({ id: STORED, description: "ERP" });
    expect(deliveryIdSchema.parse({ deliveryId: TYPED })).toEqual({
      deliveryId: STORED,
    });
    expect(
      deliveryListSchema.parse({ endpointId: TYPED, cursor: TYPED }),
    ).toEqual({ endpointId: STORED, cursor: STORED });
  });

  it("list needs no cursor", () => {
    expect(deliveryListSchema.parse({ endpointId: STORED })).toEqual({
      endpointId: STORED,
    });
  });

  it.each([
    {},
    { endpointId: "e-1" },
    { endpointId: STORED, cursor: "d-1" },
    { endpointId: STORED, cursor: "" },
    { cursor: STORED },
  ])("list refuses %j", (input) => {
    expect(accepts(deliveryListSchema, input)).toBe(false);
  });

  it("enabled refuses an id that is not a UUID", () => {
    expect(
      accepts(setEndpointEnabledSchema, { id: "e-1", enabled: true }),
    ).toBe(false);
  });
});

describe("invalidEndpointCode", () => {
  function errorWith(...messages: string[]): z.ZodError {
    return new z.ZodError(
      messages.map((message) => ({
        code: "custom",
        path: [],
        message,
        input: undefined,
      })),
    );
  }

  it.each([
    [["webhooks.no-events", "webhooks.invalid-url"], "webhooks.invalid-url"],
    [
      ["webhooks.unknown-event", "webhooks.host-not-allowed"],
      "webhooks.host-not-allowed",
    ],
    [["Too small", "webhooks.unknown-event"], "webhooks.unknown-event"],
    [["Too small"], "webhooks.failed"],
  ])("turns the problems %j into %s", (messages, code) => {
    expect(invalidEndpointCode(errorWith(...messages))).toBe(code);
  });
});
