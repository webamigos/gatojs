import dns from "node:dns/promises";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  ServiceCallError,
  type ExternalService,
} from "@/shared/lib/external-services";
import { runInJobScope } from "@/shared/lib/jobs";
import {
  CALLER,
  closedPortUrl,
  endingOf,
  endWorld,
  freezeTime,
  reportsAt,
  startService,
  type Answer,
} from "./service-world";

const REPORT = z.object({ id: z.string() });
const CREATE = {
  method: "POST",
  path: "/v1/reports",
  idempotencyKey: "create-report-1",
  response: REPORT,
} as const;

function oneTryAt(
  ...declared: Parameters<typeof reportsAt>
): Pick<ExternalService, "call"> {
  const service = reportsAt(...declared);
  return {
    call: (caller, request) =>
      runInJobScope(() => service.call(caller, request)),
  };
}

async function failureOf(call: Promise<unknown>): Promise<ServiceCallError> {
  const ending = await endingOf(call);
  if (!("error" in ending) || !(ending.error instanceof ServiceCallError)) {
    throw new Error(`expected a ServiceCallError: ${JSON.stringify(ending)}`);
  }
  return ending.error;
}

async function failureFor(answer: Answer, errors?: Record<string, string>) {
  const server = await startService(answer);
  return failureOf(oneTryAt(server.url).call(CALLER, { ...CREATE, errors }));
}

beforeEach(() => freezeTime());
afterEach(endWorld);

describe("an answer with a status that is not a success", () => {
  it.each([
    [300, "core.external-bad-response", false],
    [302, "core.external-bad-response", false],
    [400, "core.external-rejected", false],
    [401, "core.external-rejected", false],
    [403, "core.external-rejected", false],
    [404, "core.external-not-found", false],
    [409, "core.external-conflict", false],
    [422, "core.external-rejected", false],
    [429, "core.external-busy", true],
    [500, "core.external-unavailable", true],
    [502, "core.external-unavailable", true],
    [503, "core.external-unavailable", true],
    [504, "core.external-timeout", true],
  ])("%i rejects with %s, retryable: %s", async (status, code, retryable) => {
    const error = await failureFor({
      status,
      headers: { location: "/other" },
      body: '{"id":"r-1"}',
    });

    expect(error).toMatchObject({
      service: "reports",
      code,
      retryable,
      status,
    });
    expect(error).not.toHaveProperty("cause");
  });

  it("below 200 is a bad response, not a success", async () => {
    const server = net.createServer((socket) => {
      socket.once("data", () =>
        socket.end(
          'HTTP/1.1 099 Odd\r\nContent-Length: 12\r\n\r\n{"id":"r-1"}',
        ),
      );
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = server.address() as net.AddressInfo;

    try {
      expect(
        await failureOf(
          oneTryAt(`http://127.0.0.1:${port}`).call(CALLER, CREATE),
        ),
      ).toMatchObject({ code: "core.external-bad-response", status: 99 });
    } finally {
      server.close();
    }
  });

  it("does not follow a redirect", async () => {
    const server = await startService(
      { status: 302, headers: { location: "/other" } },
      { status: 200, body: '{"id":"r-1"}' },
    );

    await failureOf(oneTryAt(server.url).call(CALLER, CREATE));

    expect(server.arrivals).toHaveLength(1);
  });

  it("rejects also when the call expects no response body", async () => {
    const server = await startService({ status: 422 });

    expect(
      await failureOf(
        oneTryAt(server.url).call(CALLER, { ...CREATE, response: null }),
      ),
    ).toMatchObject({ code: "core.external-rejected" });
  });
});

describe("a successful status with an unexpected body", () => {
  it.each([
    ["HTML", { status: 200, body: "<html>planted</html>" }],
    ["an empty body", { status: 200 }],
    ["no content", { status: 204 }],
    ["JSON that does not match the schema", { status: 200, body: '{"id":7}' }],
    ["an unfinished JSON", { status: 200, body: '{"id":"r-1"' }],
  ])("%s is a bad response", async (_label, answer) => {
    const error = await failureFor(answer);

    expect(error).toMatchObject({
      code: "core.external-bad-response",
      retryable: false,
    });
    expect(error).not.toHaveProperty("cause");
  });

  it.each([
    ["no content", { status: 204 }],
    ["any text", { status: 200, body: "<html>planted</html>" }],
    ["JSON", { status: 200, body: '{"id":"r-1"}' }],
  ])("%s gives undefined when response is null", async (_label, answer) => {
    const server = await startService(answer);

    await expect(
      oneTryAt(server.url).call(CALLER, { ...CREATE, response: null }),
    ).resolves.toBeUndefined();
  });

  it("201 is a success as well", async () => {
    const server = await startService({ status: 201, body: '{"id":"r-1"}' });

    await expect(
      oneTryAt(server.url).call(CALLER, CREATE),
    ).resolves.toStrictEqual({ id: "r-1" });
  });
});

describe("an error that the module knows", () => {
  const errors = { "quota-exceeded": "reports.quota-exceeded" };
  const body =
    '{"error":{"code":"quota-exceeded","message":"planted secret text"}}';

  it("rejects with the module's code and none of the service's text", async () => {
    const error = await failureFor({ status: 422, body }, errors);

    expect(error).toMatchObject({
      code: "reports.quota-exceeded",
      retryable: false,
      status: 422,
    });
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain("planted");
  });

  it("keeps a 503 retryable", async () => {
    expect(await failureFor({ status: 503, body }, errors)).toMatchObject({
      code: "reports.quota-exceeded",
      retryable: true,
    });
  });

  it("changes nothing when the call lists no errors", async () => {
    expect(await failureFor({ status: 422, body })).toMatchObject({
      code: "core.external-rejected",
    });
  });
});

describe("a request that gets no answer", () => {
  it("a refused connection is an unavailable service", async () => {
    const error = await failureOf(
      oneTryAt(await closedPortUrl()).call(CALLER, CREATE),
    );

    expect(error).toMatchObject({
      code: "core.external-unavailable",
      retryable: true,
      status: null,
    });
    expect(error).not.toHaveProperty("cause");
  });

  it("an https URL of a server without TLS is an unavailable service", async () => {
    const server = await startService({ status: 200 });

    expect(
      await failureOf(
        oneTryAt(server.url.replace("http:", "https:")).call(CALLER, CREATE),
      ),
    ).toMatchObject({ code: "core.external-unavailable", retryable: true });
    expect(server.arrivals).toHaveLength(0);
  });

  it("a host that does not resolve is an unavailable service", async () => {
    vi.spyOn(dns, "lookup").mockRejectedValue(new Error("getaddrinfo planted"));

    expect(
      await failureOf(oneTryAt("http://reports:8000").call(CALLER, CREATE)),
    ).toMatchObject({ code: "core.external-unavailable", retryable: true });
  });

  it("a host that resolves to a metadata address is never contacted", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([
      { address: "169.254.169.254", family: 4 },
    ] as never);

    const error = await failureOf(
      oneTryAt("http://reports:8000").call(CALLER, CREATE),
    );

    expect(error).toMatchObject({
      code: "core.external-unavailable",
      retryable: true,
      status: null,
    });
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain("169.254");
  });
});

describe("the size of an answer", () => {
  const TEXT = { ...CREATE, response: z.string() } as const;

  it("accepts 1,048,576 bytes by default", async () => {
    const server = await startService({
      status: 200,
      body: `"${"a".repeat(1_048_574)}"`,
    });

    const text = await oneTryAt(server.url).call(CALLER, TEXT);

    expect(text).toHaveLength(1_048_574);
  });

  it("refuses one byte more", async () => {
    const server = await startService({
      status: 200,
      body: `"${"a".repeat(1_048_575)}"`,
    });

    expect(
      await failureOf(oneTryAt(server.url).call(CALLER, TEXT)),
    ).toMatchObject({
      code: "core.external-bad-response",
      retryable: false,
      status: null,
    });
  });

  it("uses the limit of the declaration", async () => {
    const server = await startService({ status: 200, body: '"12345"' });

    await expect(
      oneTryAt(server.url, { maxResponseBytes: 7 }).call(CALLER, TEXT),
    ).resolves.toBe("12345");
    expect(
      await failureOf(
        oneTryAt(server.url, { maxResponseBytes: 6 }).call(CALLER, TEXT),
      ),
    ).toMatchObject({ code: "core.external-bad-response" });
  });
});
