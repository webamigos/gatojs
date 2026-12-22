import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OutboundPolicy } from "@/shared/lib/outbound";
import {
  createEndpointSchema,
  deliveryIdSchema,
  endpointIdSchema,
  endpointUrlSchema,
  invalidEndpointCode,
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

describe("updateEndpointSchema", () => {
  const schema = updateEndpointSchema(PRODUCTION);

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
