import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ServiceCallError } from "@/shared/lib/external-services";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  header,
  reportsAt,
  startService,
} from "./service-world";

const LIST = { method: "GET", path: "/v1/reports" } as const;

let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endWorld();
});

function refuse(text: string): never {
  throw new Error(`cannot use ${text}`);
}

describe("a response schema that throws", () => {
  it.each<[string, z.ZodType]>([
    ["a transform", z.string().transform((text) => BigInt(text))],
    ["an async transform", z.string().transform(async (text) => BigInt(text))],
    ["a refinement", z.string().refine((text) => refuse(text))],
    ["an async refinement", z.string().refine(async (text) => refuse(text))],
  ])(
    "in %s is a bad response and shows none of the text",
    async (_label, response) => {
      const server = await startService({ status: 200, body: '"secret text"' });

      const ending = await endingOf(
        reportsAt(server.url).call(CALLER, { ...LIST, response }),
      );

      const error = "error" in ending ? ending.error : undefined;
      expect(error).toBeInstanceOf(ServiceCallError);
      expect(error).toMatchObject({
        code: "core.external-bad-response",
        retryable: false,
        status: 200,
        message: "reports: core.external-bad-response",
      });
      expect(error).not.toHaveProperty("cause");
      expect(
        `${(error as Error).stack} ${JSON.stringify(error)}`,
      ).not.toContain("secret text");
      expect(logs.records).toHaveLength(1);
      expect(JSON.stringify(logs.records)).not.toContain("secret text");
      expect(server.arrivals).toHaveLength(1);
    },
  );
});

describe("the problem in the log of a response that cannot be used", () => {
  it.each([
    ["HTML", "not-json", { status: 200, body: "<html>planted</html>" }],
    ["an unfinished JSON", "not-json", { status: 200, body: '{"id":"plan' }],
    ["an empty body", "not-json", { status: 200 }],
    ["no content", "not-json", { status: 204 }],
    ["a wrong type", "schema-mismatch", { status: 201, body: '{"id":7}' }],
    [
      "an unknown key",
      "schema-mismatch",
      { status: 200, body: '{"id":"r-1","planted":1}' },
    ],
    [
      "a value that a transform cannot read",
      "schema-mismatch",
      { status: 200, body: '{"id":"r-1","count":"planted"}' },
    ],
  ])("of %s is %s, without the issues", async (_label, problem, answer) => {
    const server = await startService(answer);

    await endingOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        response: z.strictObject({
          id: z.string(),
          count: z
            .string()
            .transform((text) => BigInt(text))
            .optional(),
        }),
      }),
    );

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.level).toBe("warn");
    expect(logs.records[0]?.attributes).toEqual({
      service: "reports",
      method: "GET",
      path: "/v1/reports",
      status: answer.status,
      code: "core.external-bad-response",
      problem,
      attempts: 1,
      durationMs: 0,
      requestId: header(server.arrivals[0], "webhook-id"),
    });
  });
});
