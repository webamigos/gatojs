import type http from "node:http";
import { getEventListeners } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { operatorAddressPolicy } from "../operator-policy";
import {
  openOutbound,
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

function open(
  { port }: LocalServer,
  request: Partial<Omit<OutboundRequest, "url">> = {},
  limits: Partial<OutboundLimits> = {},
  address = "127.0.0.1",
) {
  return openOutbound(
    {
      url: new URL(`http://reports:${port}/v1/x`),
      method: "POST",
      headers: {},
      ...request,
    },
    { ...LIMITS, ...limits },
    operatorAddressPolicy(async () => [{ address, family: 4 }]),
  );
}

async function textOf(chunks: AsyncIterable<Buffer>): Promise<string> {
  const received: Buffer[] = [];
  for await (const chunk of chunks) {
    received.push(chunk);
  }
  return Buffer.concat(received).toString("utf8");
}

function errorOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => "no error",
    (error: unknown) => error,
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

describe("openOutbound", () => {
  it("gives the status and the headers before the body ends", async () => {
    let finish = () => {};
    const server = await serve((response) => {
      response.writeHead(201, { "X-Answer": "a-1" });
      response.write("first");
      finish = () => response.end("second");
    });

    const answer = await open(server, { body: '{"title":"Zażółć"}' });

    expect(answer.status).toBe(201);
    expect(answer.headers["x-answer"]).toBe("a-1");
    expect(server.received[0]).toMatchObject({
      method: "POST",
      url: "/v1/x",
      body: '{"title":"Zażółć"}',
    });
    const chunks = answer.chunks[Symbol.asyncIterator]();
    const first = await chunks.next();
    expect(String(first.value)).toBe("first");
    finish();
    expect(String((await chunks.next()).value)).toBe("second");
    expect(await chunks.next()).toMatchObject({ done: true });
  });

  it("does not follow a redirect", async () => {
    const server = await serve((response) => {
      response.writeHead(302, { Location: "/other" }).end("moved");
    });

    const { status, chunks } = await open(server);

    expect(status).toBe(302);
    expect(await textOf(chunks)).toBe("moved");
    expect(server.received).toHaveLength(1);
  });

  it("sends nothing to a blocked address", async () => {
    const server = await serve((response) => response.end());

    await expect(
      open(server, {}, {}, "169.254.169.254"),
    ).rejects.toHaveProperty("code", "blocked-address");
    expect(server.received).toHaveLength(0);
  });

  it("rejects when no status arrives within totalTimeoutMs", async () => {
    const server = await serve(() => {});

    await expect(
      open(server, {}, { totalTimeoutMs: 50 }),
    ).rejects.toHaveProperty("code", "timeout");
    await expect(server.firstSocketClosed).resolves.toBeUndefined();
  });

  it("limits the time of the body too", async () => {
    const server = await serve((response) => {
      response.write("first");
    });
    const { chunks } = await open(server, {}, { totalTimeoutMs: 200 });

    expect(await errorOf(textOf(chunks))).toMatchObject({
      name: "SafeFetchError",
      code: "timeout",
    });
    await expect(server.firstSocketClosed).resolves.toBeUndefined();
  });

  it("gives a body of exactly maxResponseBytes", async () => {
    const server = await serve((response) => response.end("12345"));

    const { chunks } = await open(server, {}, { maxResponseBytes: 5 });

    expect(await textOf(chunks)).toBe("12345");
  });

  it("refuses a body one byte over maxResponseBytes", async () => {
    const server = await serve((response) => {
      response.write("12345");
      response.write("6");
    });

    const { chunks } = await open(server, {}, { maxResponseBytes: 5 });

    expect(await errorOf(textOf(chunks))).toMatchObject({
      name: "SafeFetchError",
      code: "response-too-large",
    });
    await expect(server.firstSocketClosed).resolves.toBeUndefined();
  });

  it("tells a broken connection from the end of the body", async () => {
    let cut = () => {};
    const server = await serve((response) => {
      response.write("first");
      cut = () => response.socket?.destroy();
    });
    const { chunks } = await open(server);

    const failure = errorOf(textOf(chunks));
    cut();

    expect(await failure).toMatchObject({
      name: "SafeFetchError",
      code: "connect",
    });
  });

  it("gives the reason of an abort during the body and closes the socket", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const server = await serve((response) => {
      response.write("first");
    });
    const { chunks } = await open(server, { signal: controller.signal });

    const failure = errorOf(textOf(chunks));
    controller.abort(reason);

    expect(await failure).toBe(reason);
    await expect(server.firstSocketClosed).resolves.toBeUndefined();
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });

  it("gives the reason of an abort that came before anybody read the body", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const server = await serve((response) => {
      response.write("first");
    });
    const { chunks } = await open(server, { signal: controller.signal });

    controller.abort(reason);
    await server.firstSocketClosed;

    expect(await errorOf(textOf(chunks))).toBe(reason);
  });

  it("gives the reason of an abort that came after the whole body, when the connection was already closed", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const server = await serve((response) => response.end("first"));
    const { chunks } = await open(server, { signal: controller.signal });
    await server.firstSocketClosed;
    await wait(50);

    controller.abort(reason);

    expect(await errorOf(textOf(chunks))).toBe(reason);
  });

  it("leaves no timer when the connection is lost and nobody reads the body", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let reset = () => {};
      const server = await serve((response) => {
        response.write("first");
        reset = () => response.socket?.resetAndDestroy();
      });
      await open(server);
      expect(vi.getTimerCount()).toBe(1);

      reset();

      await expect.poll(() => vi.getTimerCount(), { timeout: 5_000 }).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves no timer once the body has been read", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const server = await serve((response) => response.end("first"));
      const { chunks } = await open(server);

      expect(await textOf(chunks)).toBe("first");

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the socket and its timer when the reader stops early", async () => {
    const clear = vi.spyOn(globalThis, "clearTimeout");
    const controller = new AbortController();
    const server = await serve((response) => {
      response.write("first");
    });
    const { chunks } = await open(server, { signal: controller.signal });

    for await (const chunk of chunks) {
      expect(String(chunk)).toBe("first");
      break;
    }

    await expect(server.firstSocketClosed).resolves.toBeUndefined();
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    expect(clear).toHaveBeenCalled();
    clear.mockRestore();
  });
});

describe("openOutbound to a connection reset before the body is read", () => {
  it("gives the whole body when it was complete", async () => {
    const reset = Promise.withResolvers<void>();
    const server = await serve((response) => {
      const { socket } = response;
      socket?.write(
        "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nfirst\r\n0\r\n\r\n",
      );
      setTimeout(() => {
        socket?.resetAndDestroy();
        reset.resolve();
      }, 50);
    });
    const { chunks } = await open(server);
    await reset.promise;
    await wait(50);

    expect(await textOf(chunks)).toBe("first");
  });

  it.each(BROKEN_BODIES)(
    "refuses an incomplete body %s",
    async (_name, answer) => {
      const reset = Promise.withResolvers<void>();
      const server = await serve((response) => {
        const { socket } = response;
        socket?.write(answer);
        setTimeout(() => {
          socket?.resetAndDestroy();
          reset.resolve();
        }, 50);
      });
      const { chunks } = await open(server);
      await reset.promise;
      await wait(50);

      expect(await errorOf(textOf(chunks))).toMatchObject({
        name: "SafeFetchError",
        code: "connect",
      });
    },
  );
});
