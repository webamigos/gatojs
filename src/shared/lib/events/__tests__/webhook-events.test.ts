// @vitest-environment node
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ExtensionPoint } from "@/extension-points.generated";
import { userEvent } from "../define-events";
import type { DeclaredEvents } from "../event-scope";
import { webhookEventNames, webhookEventProblems } from "../webhook-events";

function event(
  key: string,
  flags: Pick<ExtensionPoint, "webhook" | "webhookDeprecated"> = {},
): ExtensionPoint {
  return {
    key,
    module: "demo",
    stability: "stable",
    description: "d",
    ...flags,
  };
}

const webhook = (key: string) => event(key, { webhook: true });

const DECLARED: DeclaredEvents = {
  core: {
    "organizations.member-added": z.object({ userId: z.string() }),
    "users.banned": userEvent(z.object({ userId: z.string() })),
  },
  events: [
    { module: "first", value: { "first.done": z.object({}) } },
    {
      module: "second",
      value: {
        "second.done": z.object({}),
        "second.seen": userEvent(z.object({ userId: z.string() })),
      },
    },
  ],
};

const problems = (events: readonly ExtensionPoint[]) =>
  webhookEventProblems({ catalog: { events }, ...DECLARED });

describe("webhookEventNames", () => {
  it("lists only the events with the webhook flag", () => {
    expect(
      webhookEventNames({
        events: [webhook("a.one"), event("a.two"), webhook("b.three")],
      }),
    ).toEqual(["a.one", "b.three"]);
  });

  it("keeps a deprecated event, which is still delivered", () => {
    expect(
      webhookEventNames({
        events: [
          event("a.one", { webhook: true, webhookDeprecated: "" }),
          event("a.two", { webhook: true, webhookDeprecated: "a.three" }),
        ],
      }),
    ).toEqual(["a.one", "a.two"]);
  });

  it("is empty when no event has the flag", () => {
    expect(webhookEventNames({ events: [event("a.one")] })).toEqual([]);
    expect(webhookEventNames({ events: [] })).toEqual([]);
  });

  test.prop([
    fc.shuffledSubarray(["b.one", "a.a", "a-b.c", "a.B", "a.b"], {
      minLength: 5,
    }),
  ])(
    "sorts by code point whatever the catalog order, without changing the catalog",
    (keys) => {
      const events = Object.freeze(keys.map(webhook));
      expect(webhookEventNames({ events })).toEqual([
        "a-b.c",
        "a.B",
        "a.a",
        "a.b",
        "b.one",
      ]);
    },
  );
});

describe("webhookEventProblems", () => {
  it("accepts organization events declared by core and by any module", () => {
    expect(
      problems([
        webhook("first.done"),
        webhook("organizations.member-added"),
        webhook("second.done"),
      ]),
    ).toEqual([]);
  });

  it("reports a webhook event that nothing declares", () => {
    expect(problems([webhook("ghost.event")])).toEqual([
      "webhook event ghost.event is not declared on the bus",
    ]);
  });

  it("does not take an inherited object property for a declaration", () => {
    expect(problems([webhook("toString")])).toEqual([
      "webhook event toString is not declared on the bus",
    ]);
  });

  it("reports a user-scoped core event", () => {
    expect(problems([webhook("users.banned")])).toEqual([
      "webhook event users.banned is user-scoped",
    ]);
  });

  it("reports a user-scoped event of a module", () => {
    expect(problems([webhook("second.seen")])).toEqual([
      "webhook event second.seen is user-scoped",
    ]);
  });

  it("reports a deprecated webhook event like any other", () => {
    expect(
      problems([
        event("users.banned", { webhook: true, webhookDeprecated: "" }),
      ]),
    ).toEqual(["webhook event users.banned is user-scoped"]);
  });

  it("ignores undeclared and user-scoped events without the flag", () => {
    expect(problems([event("ghost.event"), event("users.banned")])).toEqual([]);
  });

  it("reports every wrong event, in name order, and leaves out the correct one", () => {
    expect(
      problems([
        webhook("ghost.event"),
        webhook("organizations.member-added"),
        webhook("users.banned"),
      ]),
    ).toEqual([
      "webhook event ghost.event is not declared on the bus",
      "webhook event users.banned is user-scoped",
    ]);
  });
});
