import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APIError } from "better-auth/api";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  defineSignupHandler,
  runSignupHandlers,
  type SignupHandlerInput,
} from "../signup-handlers";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const BASE = {
  userId: USER_ID,
  organizationId: ORG_ID,
  method: { kind: "password" } as const,
  invitationId: null,
};

const VALUES = new Map<string, Record<string, unknown>>([
  ["fixture", { "fixture.company": "Acme", "fixture.terms": 2 }],
  ["extra", { "extra.size": "m" }],
]);

let logs: LogCapture;

beforeEach(() => {
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

function recorder() {
  const calls: SignupHandlerInput[] = [];
  const handler = defineSignupHandler(async (input) => {
    calls.push(input);
  });
  return { calls, handler };
}

describe("defineSignupHandler", () => {
  it("returns the handler it was given", () => {
    const handler = async () => {};

    expect(defineSignupHandler(handler)).toBe(handler);
  });
});

describe("runSignupHandlers", () => {
  it("gives each module's handler only that module's values with the shared input", async () => {
    const fixture = recorder();
    const extra = recorder();

    await runSignupHandlers({
      handlers: [
        { module: "fixture", value: fixture.handler },
        { module: "extra", value: extra.handler },
      ],
      valuesByModule: VALUES,
      base: BASE,
    });

    expect(fixture.calls).toEqual([
      {
        userId: USER_ID,
        organizationId: ORG_ID,
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "password" },
        invitationId: null,
      },
    ]);
    expect(extra.calls).toEqual([
      {
        userId: USER_ID,
        organizationId: ORG_ID,
        values: { "extra.size": "m" },
        method: { kind: "password" },
        invitationId: null,
      },
    ]);
  });

  it("passes the social method and the invitation id through", async () => {
    const fixture = recorder();

    await runSignupHandlers({
      handlers: [{ module: "fixture", value: fixture.handler }],
      valuesByModule: VALUES,
      base: {
        ...BASE,
        method: { kind: "social", providerId: "stub" },
        invitationId: "11111111-1111-4111-8111-111111111111",
      },
    });

    expect(fixture.calls).toEqual([
      {
        userId: USER_ID,
        organizationId: ORG_ID,
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "social", providerId: "stub" },
        invitationId: "11111111-1111-4111-8111-111111111111",
      },
    ]);
  });

  it("rejects with SIGNUP_HANDLER_FAILED when a handler throws, after running the earlier one and without running the later one", async () => {
    const first = recorder();
    const last = recorder();
    const failing = defineSignupHandler(async () => {
      throw new Error("boom");
    });

    const error = await rejection(
      runSignupHandlers({
        handlers: [
          { module: "a", value: first.handler },
          { module: "b", value: failing },
          { module: "c", value: last.handler },
        ],
        valuesByModule: VALUES,
        base: BASE,
      }),
    );

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      body: { code: "SIGNUP_HANDLER_FAILED" },
    });
    expect(first.calls).toHaveLength(1);
    expect(last.calls).toEqual([]);
  });

  it("rejects when the first of two handlers throws and never runs the second", async () => {
    const extra = recorder();
    const failing = defineSignupHandler(async () => {
      throw new Error("boom");
    });

    await expect(
      runSignupHandlers({
        handlers: [
          { module: "fixture", value: failing },
          { module: "extra", value: extra.handler },
        ],
        valuesByModule: VALUES,
        base: BASE,
      }),
    ).rejects.toMatchObject({ body: { code: "SIGNUP_HANDLER_FAILED" } });

    expect(extra.calls).toEqual([]);
  });

  it("rejects with SIGNUP_HANDLER_FAILED when a handler throws a value that is not an Error", async () => {
    const failing = defineSignupHandler(async () => {
      throw "plain string";
    });

    await expect(
      runSignupHandlers({
        handlers: [{ module: "fixture", value: failing }],
        valuesByModule: VALUES,
        base: BASE,
      }),
    ).rejects.toMatchObject({ body: { code: "SIGNUP_HANDLER_FAILED" } });
  });

  it("logs one error line with the user id and the failing module key", async () => {
    const first = recorder();
    const failing = defineSignupHandler(async () => {
      throw new Error("boom");
    });

    await rejection(
      runSignupHandlers({
        handlers: [
          { module: "a", value: first.handler },
          { module: "b", value: failing },
        ],
        valuesByModule: VALUES,
        base: BASE,
      }),
    );

    const errors = logs.records.filter((record) => record.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe("[AUTH] Sign-up handler failed");
    expect(errors[0]?.attributes).toMatchObject({
      userId: USER_ID,
      module: "b",
    });
  });

  it("rejects with the BAD_REQUEST status, the code and the English message when a handler throws", async () => {
    const failing = defineSignupHandler(async () => {
      throw new Error("boom");
    });

    const error = await rejection(
      runSignupHandlers({
        handlers: [{ module: "fixture", value: failing }],
        valuesByModule: VALUES,
        base: BASE,
      }),
    );

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      body: {
        code: "SIGNUP_HANDLER_FAILED",
        message: "We could not finish creating your account. Try again.",
      },
    });
  });

  it("logs err as unknown with the user id and the module key when a handler throws a value that is not an Error", async () => {
    const failing = defineSignupHandler(async () => {
      throw "boom";
    });

    await rejection(
      runSignupHandlers({
        handlers: [{ module: "fixture", value: failing }],
        valuesByModule: VALUES,
        base: BASE,
      }),
    );

    const errors = logs.records.filter((record) => record.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe("[AUTH] Sign-up handler failed");
    expect(errors[0]?.attributes).toMatchObject({
      userId: USER_ID,
      module: "fixture",
      err: "unknown",
    });
  });

  it("never writes a field value to the log", async () => {
    const failing = defineSignupHandler(async () => {
      throw new Error("boom");
    });

    await rejection(
      runSignupHandlers({
        handlers: [{ module: "fixture", value: failing }],
        valuesByModule: VALUES,
        base: BASE,
      }),
    );

    expect(JSON.stringify(logs.records)).not.toContain("Acme");
  });

  it("resolves and runs every handler once when all succeed", async () => {
    const fixture = recorder();
    const extra = recorder();

    await expect(
      runSignupHandlers({
        handlers: [
          { module: "fixture", value: fixture.handler },
          { module: "extra", value: extra.handler },
        ],
        valuesByModule: VALUES,
        base: BASE,
      }),
    ).resolves.toBeUndefined();

    expect(fixture.calls).toHaveLength(1);
    expect(extra.calls).toHaveLength(1);
  });

  it("logs nothing at error level when every handler succeeds", async () => {
    const fixture = recorder();

    await runSignupHandlers({
      handlers: [{ module: "fixture", value: fixture.handler }],
      valuesByModule: VALUES,
      base: BASE,
    });

    expect(logs.records.filter((record) => record.level === "error")).toEqual(
      [],
    );
  });
});
