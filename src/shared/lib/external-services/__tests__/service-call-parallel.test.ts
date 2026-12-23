import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CALLER,
  endWorld,
  freezeTime,
  ORG_1,
  ORG_2,
  reportsAt,
  SECRET_A,
  sentContext,
  verifyArrival,
  type Arrival,
} from "./service-world";

const HASH_OF_REPORT_1 =
  "d18cf48fd28c7dd4929d91f1d76220d95bf206baf427783184a80eba6ee821f3";
const HASH_OF_REPORT_2 =
  "6994177477af9941dc2830024c2d3e6ef0f62daff6dd4bf468578bc0cc9e09b5";

interface Held extends Arrival {
  answer: (body: string) => void;
}

let server: http.Server;
let held: Held[];
let bothArrived: Promise<void>;

beforeEach(async () => {
  freezeTime();
  held = [];
  const arrived = Promise.withResolvers<void>();
  bothArrived = arrived.promise;
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      held.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        atMs: 0,
        body: Buffer.concat(chunks).toString("utf8"),
        answer: (body) => response.end(body),
      });
      if (held.length === 2) {
        arrived.resolve();
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
});

afterEach(async () => {
  await endWorld();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
});

function heldWithBody(body: string): Held {
  const found = held.find((request) => request.body === body);
  if (found === undefined) {
    throw new Error(`no request with the body ${body}`);
  }
  return found;
}

describe("two organizations calling one service at the same time", () => {
  it("share no context, key, signature or answer", async () => {
    const { port } = server.address() as AddressInfo;
    const reports = reportsAt(`http://127.0.0.1:${port}`);
    const create = (organizationId: string, key: string, title: string) =>
      reports.call(
        { ...CALLER, organizationId },
        {
          method: "POST",
          path: "/v1/reports",
          body: { title },
          idempotencyKey: key,
          response: z.object({ id: z.string() }),
        },
      );

    const first = create(ORG_1, "key-1", "one");
    const second = create(ORG_2, "key-2", "two");
    await bothArrived;
    const one = heldWithBody('{"title":"one"}');
    const two = heldWithBody('{"title":"two"}');
    two.answer('{"id":"r-2"}');
    one.answer('{"id":"r-1"}');

    expect(await first).toEqual({ id: "r-1" });
    expect(await second).toEqual({ id: "r-2" });
    expect(sentContext(one)).toMatchObject({ organizationId: ORG_1 });
    expect(sentContext(two)).toMatchObject({ organizationId: ORG_2 });
    expect(one.headers["idempotency-key"]).toBe("key-1");
    expect(two.headers["idempotency-key"]).toBe("key-2");
    expect(one.headers["webhook-id"]).not.toBe(two.headers["webhook-id"]);
    expect(
      verifyArrival(one, SECRET_A, {
        idempotencyKey: "key-1",
        bodyHash: HASH_OF_REPORT_1,
      }),
    ).toEqual({ ok: true });
    expect(
      verifyArrival(two, SECRET_A, {
        idempotencyKey: "key-2",
        bodyHash: HASH_OF_REPORT_2,
      }),
    ).toEqual({ ok: true });
  });
});
