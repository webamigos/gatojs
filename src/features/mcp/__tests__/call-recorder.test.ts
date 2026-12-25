import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { log } = vi.hoisted(() => ({
  log: { rows: [] as unknown[], failure: null as Error | null },
}));

vi.mock("@/shared/lib/call-log", () => ({
  callLogSettled: async () => undefined,
  recordCall: (row: unknown) => {
    if (log.failure !== null) {
      throw log.failure;
    }
    log.rows.push(row);
  },
}));

import { captureLogs, type LogCapture } from "@/test/logs";
import { recordToolCall } from "../services/call-recorder";
import { isEventStream, withStreamEnd } from "../services/stream-end";
import type { ToolCall } from "../services/tool-call";

const CALL: ToolCall = {
  connection: {
    clientId: "client-1",
    userId: "user-1",
    organizationId: "organization-1",
    scopes: ["mcp:read"],
    issuedAtSeconds: 0,
  },
  operation: "account.report",
  correlationId: "0190a000-0000-7000-8000-000000000001",
};
const OK = { outcome: "ok", durationMs: 12 } as const;

let logs: LogCapture;

beforeEach(() => {
  log.rows.length = 0;
  log.failure = null;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("a call that is not for a tool", () => {
  it("is answered without a row, whatever is reported", async () => {
    const answer = new Response("done");

    expect(
      await recordToolCall(null, async (report) => {
        report.started();
        report.ended(OK);
        return answer;
      }),
    ).toBe(answer);
    expect(log.rows).toEqual([]);
  });
});

describe("a call for a tool", () => {
  it("has one row with who called what and how it ended", async () => {
    await recordToolCall(CALL, async (report) => {
      report.started();
      report.ended(OK);
      return new Response("done");
    });

    expect(log.rows).toEqual([
      {
        organizationId: "organization-1",
        credentialType: "oauth_client",
        credentialId: "client-1",
        userId: "user-1",
        operation: "account.report",
        method: null,
        status: null,
        outcome: "ok",
        reason: null,
        durationMs: 12,
        correlationId: "0190a000-0000-7000-8000-000000000001",
        refusal: false,
      },
    ]);
  });

  it("is answered when its row fails, and the log says so", async () => {
    log.failure = new TypeError("secret detail");

    const answer = await recordToolCall(CALL, async (report) => {
      report.started();
      report.ended(OK);
      return new Response("done");
    });

    expect(await answer.text()).toBe("done");
    expect(logs.records).toMatchObject([
      {
        level: "error",
        message: "[MCP] The call could not be recorded",
        attributes: {
          correlationId: "0190a000-0000-7000-8000-000000000001",
          err: "TypeError",
        },
      },
    ]);
  });
});

describe("the end of a stream", () => {
  function streamOf(...parts: string[]): Response {
    return new Response(
      new ReadableStream({
        start(controller) {
          parts.forEach((part) =>
            controller.enqueue(new TextEncoder().encode(part)),
          );
          controller.close();
        },
      }),
      { status: 202, headers: { "content-type": "text/event-stream" } },
    );
  }

  it("is noticed after the last part, and the answer stays the same", async () => {
    const ended = vi.fn(async () => undefined);

    const answer = withStreamEnd(streamOf("a", "b"), ended);

    expect(await answer.text()).toBe("ab");
    expect(answer.status).toBe(202);
    expect(answer.headers.get("content-type")).toBe("text/event-stream");
    expect(ended).toHaveBeenCalledOnce();
  });

  it("is noticed when the reader leaves", async () => {
    const ended = vi.fn(async () => undefined);
    const waiting = new Response(
      new ReadableStream({ start: () => undefined }),
    );

    await withStreamEnd(waiting, ended).body?.cancel();

    expect(ended).toHaveBeenCalledOnce();
  });

  it("does not exist in an answer without a body", () => {
    const answer = withStreamEnd(
      new Response(null, { status: 204 }),
      async () => undefined,
    );

    expect(answer.status).toBe(204);
    expect(answer.body).toBeNull();
  });

  it("is not waited for in an answer without a content type", () => {
    expect(isEventStream(new Response(null))).toBe(false);
  });
});
