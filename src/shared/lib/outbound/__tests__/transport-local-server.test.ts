import type http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { operatorAddressPolicy } from "../operator-policy";
import {
  sendOutbound,
  type OutboundLimits,
  type OutboundRequest,
} from "../transport";
import { startLocalServer, type LocalServer } from "./local-server";

const LIMITS: OutboundLimits = {
  connectTimeoutMs: 10_000,
  totalTimeoutMs: 10_000,
  maxResponseBytes: 1_048_576,
};

const running: LocalServer[] = [];

async function serve(answer: (response: http.ServerResponse) => void) {
  const server = await startLocalServer(answer);
  running.push(server);
  return server;
}

function send(
  { port }: LocalServer,
  request: Partial<Omit<OutboundRequest, "url">> = {},
  limits: Partial<OutboundLimits> = {},
) {
  return sendOutbound(
    {
      url: new URL(`http://reports:${port}/v1/x?a=1&b=2`),
      method: "GET",
      headers: {},
      ...request,
    },
    { ...LIMITS, ...limits },
    operatorAddressPolicy(async () => [{ address: "127.0.0.1", family: 4 }]),
  );
}

const BROKEN_BODIES: [string, string][] = [
  [
    "in chunks",
    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nfirst\r\n",
  ],
  [
    "that ends with the connection",
    "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nfirst",
  ],
  [
    "shorter than its length",
    "HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nfirst",
  ],
];

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

describe("sendOutbound to a local server: the request", () => {
  it("a GET without a body arrives with its path, headers and an empty body", async () => {
    const server = await serve((response) => response.end());

    await send(server, { headers: { "x-request": "r-1" } });

    expect(server.received).toHaveLength(1);
    expect(server.received[0]).toMatchObject({
      method: "GET",
      url: "/v1/x?a=1&b=2",
      body: "",
      headers: { "x-request": "r-1" },
    });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "a %s arrives with its method and whole body",
    async (method) => {
      const server = await serve((response) => response.end());

      const answer = await send(server, {
        method,
        body: '{"title":"Zażółć"}',
      });

      expect(answer.status).toBe(200);
      expect(server.received).toHaveLength(1);
      expect(server.received[0]?.method).toBe(method);
      expect(server.received[0]?.body).toBe('{"title":"Zażółć"}');
    },
  );

  it("a DELETE without a body arrives with an empty body", async () => {
    const server = await serve((response) => response.writeHead(204).end());

    const answer = await send(server, { method: "DELETE" });

    expect(answer.status).toBe(204);
    expect(server.received).toHaveLength(1);
    expect(server.received[0]).toMatchObject({ method: "DELETE", body: "" });
  });
});

describe("sendOutbound to a local server: the answer", () => {
  it("returns the status, the headers and the body as the exact bytes", async () => {
    const server = await serve((response) => {
      response.writeHead(201, { "X-Answer": "a-1" });
      response.end(Buffer.from([0x00, 0xff, 0xfe, 0xc5, 0x82, 0x80]));
    });

    const answer = await send(server);

    expect(answer.status).toBe(201);
    expect(answer.headers["x-answer"]).toBe("a-1");
    expect(Buffer.isBuffer(answer.body)).toBe(true);
    expect([...answer.body]).toEqual([0x00, 0xff, 0xfe, 0xc5, 0x82, 0x80]);
  });

  it("does not follow a redirect", async () => {
    const server = await serve((response) => {
      response.writeHead(302, { Location: "/other" }).end();
    });

    const answer = await send(server);

    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe("/other");
    expect(server.received).toHaveLength(1);
  });

  it("returns a body of exactly maxResponseBytes whole", async () => {
    const server = await serve((response) =>
      response.end(Buffer.alloc(1_048_576, "a")),
    );

    const { body } = await send(server);

    expect(body.length).toBe(1_048_576);
    expect(body.equals(Buffer.alloc(1_048_576, "a"))).toBe(true);
  });

  it("refuses a body one byte over maxResponseBytes", async () => {
    const server = await serve((response) =>
      response.end(Buffer.alloc(1_048_577, "a")),
    );

    await expect(send(server)).rejects.toHaveProperty(
      "code",
      "response-too-large",
    );
  });
});

describe("sendOutbound to a local server: giving up", () => {
  it("a server that never answers ends with timeout", async () => {
    const server = await serve(() => {});

    await expect(
      send(server, {}, { totalTimeoutMs: 50 }),
    ).rejects.toHaveProperty("code", "timeout");
  });

  it("an abort rejects with the caller's error and closes the socket", async () => {
    const server = await serve(() => {});
    const controller = new AbortController();
    const reason = new Error("stop");
    const failure = send(server, { signal: controller.signal }).catch(
      (error: unknown) => error,
    );
    await server.firstRequest;

    controller.abort(reason);

    expect(await failure).toBe(reason);
    await expect(server.firstSocketClosed).resolves.toBeUndefined();
  });
});

describe("sendOutbound to a local server: a connection reset", () => {
  it("after the whole answer gives that answer", async () => {
    const server = await serve((response) => {
      const { socket } = response;
      socket?.write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nfirst");
      setTimeout(() => socket?.resetAndDestroy(), 50);
    });

    const { body } = await send(server);

    expect(body.toString("utf8")).toBe("first");
  });

  it.each(BROKEN_BODIES)(
    "in the middle of a body %s ends with connect",
    async (_name, answer) => {
      const server = await serve((response) => {
        const { socket } = response;
        socket?.write(answer);
        setTimeout(() => socket?.resetAndDestroy(), 50);
      });

      await expect(send(server)).rejects.toHaveProperty("code", "connect");
      expect(server.received).toHaveLength(1);
    },
  );
});
