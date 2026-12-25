import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BODY_OF_A_CALL,
  BODY_OF_A_LIMITED_CALL,
  readCallBody,
} from "../services/call-body";

const TEN_BYTES = { maxBytes: 10, deadlineMs: null };

function requestWith(
  body: BodyInit | undefined,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost:3000/api/mcp", {
    method: "POST",
    headers,
    body,
    duplex: "half",
  } as RequestInit);
}

function openBody(sent: string) {
  const cancelled = vi.fn();
  let source: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller;
      controller.enqueue(new TextEncoder().encode(sent));
    },
    cancel: cancelled,
  });
  return {
    body,
    cancelled,
    send(part: string) {
      source?.enqueue(new TextEncoder().encode(part));
    },
    finishWith(rest: string) {
      source?.enqueue(new TextEncoder().encode(rest));
      source?.close();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the size of a body", () => {
  it("may be exactly the limit, as sent and as declared", async () => {
    expect(
      await readCallBody(
        requestWith('{"a":1234}', { "content-length": "10" }),
        TEN_BYTES,
      ),
    ).toEqual({ kind: "call", call: { a: 1234 } });
  });

  it("over the limit is refused when it is declared, before the body is read", async () => {
    const request = requestWith("{}", { "content-length": "11" });

    expect(await readCallBody(request, TEN_BYTES)).toEqual({
      kind: "too-large",
    });
    expect(request.bodyUsed).toBe(false);
  });

  it("over the limit is refused when nothing or less is declared", async () => {
    expect(await readCallBody(requestWith('{"a":12345}'), TEN_BYTES)).toEqual({
      kind: "too-large",
    });
    expect(
      await readCallBody(
        requestWith('{"a":12345}', { "content-length": "2" }),
        TEN_BYTES,
      ),
    ).toEqual({ kind: "too-large" });
  });
});

describe("the time for a body", () => {
  it("is enough for a call within its limit that ends in 14,999 ms", async () => {
    const { body, finishWith } = openBody('{"a":');
    const reading = readCallBody(requestWith(body), BODY_OF_A_CALL);

    await vi.advanceTimersByTimeAsync(14_999);
    finishWith("1}");

    expect(await reading).toEqual({ kind: "call", call: { a: 1 } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends after 15,000 ms for a call within its limit", async () => {
    const { body, cancelled } = openBody('{"a":');
    const answered = vi.fn();
    void readCallBody(requestWith(body), BODY_OF_A_CALL).then(answered);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(answered.mock.calls).toEqual([[{ kind: "timeout" }]]);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is counted from the start, not from the last part that came", async () => {
    const { body, send } = openBody('{"a":');
    const answered = vi.fn();
    void readCallBody(requestWith(body), BODY_OF_A_CALL).then(answered);

    for (let second = 1; second < 15; second += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      send(" ");
    }
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);

    expect(answered.mock.calls).toEqual([[{ kind: "timeout" }]]);
  });

  it("has no end when the limits name none", async () => {
    const { body, finishWith } = openBody('{"a":');
    const reading = readCallBody(requestWith(body), TEN_BYTES);

    await vi.advanceTimersByTimeAsync(3_600_000);
    finishWith("1}");

    expect(await reading).toEqual({ kind: "call", call: { a: 1 } });
  });

  it("is one second for a call over its limit", async () => {
    const { body, finishWith } = openBody('{"a":');
    const intime = readCallBody(requestWith(body), BODY_OF_A_LIMITED_CALL);
    await vi.advanceTimersByTimeAsync(999);
    finishWith("1}");
    expect(await intime).toEqual({ kind: "call", call: { a: 1 } });

    const late = readCallBody(
      requestWith(openBody('{"a":').body),
      BODY_OF_A_LIMITED_CALL,
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(await late).toEqual({ kind: "too-large" });
  });
});

describe("a body after the answer is known", () => {
  it("that never ends is cancelled and leaves no timer", async () => {
    const { body, cancelled } = openBody('{"a":');
    const reading = readCallBody(requestWith(body), BODY_OF_A_LIMITED_CALL);
    await vi.advanceTimersByTimeAsync(1000);
    await reading;

    expect(cancelled).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("that is too large is cancelled and leaves no timer", async () => {
    const { body, cancelled } = openBody("x".repeat(65_537));
    expect(
      await readCallBody(requestWith(body), BODY_OF_A_LIMITED_CALL),
    ).toEqual({ kind: "too-large" });

    expect(cancelled).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("that was read whole leaves no timer", async () => {
    await readCallBody(requestWith("{}"), BODY_OF_A_LIMITED_CALL);

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a body that is not one call", () => {
  it.each([undefined, "", "{", "null", "5", '"text"', "true", "[]", "[{}]"])(
    "%j is invalid",
    async (sent) => {
      expect(await readCallBody(requestWith(sent), BODY_OF_A_CALL)).toEqual({
        kind: "invalid",
      });
    },
  );
});
