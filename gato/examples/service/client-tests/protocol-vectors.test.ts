import { readFileSync } from "node:fs";
import path from "node:path";
import { externalServiceEnvSchema } from "@gatojs/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  type ExternalService,
} from "@/shared/lib/external-services";
import { CALLER } from "@/shared/lib/external-services/__tests__/service-world";
import { jobContext } from "@/shared/lib/external-services/__tests__/stream-world";
import { startLocalServer, type LocalServer } from "./example-process";

const { randomUUID } = vi.hoisted(() => ({ randomUUID: vi.fn() }));
vi.mock("node:crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:crypto")>()),
  randomUUID,
}));

const vectorsSchema = z.array(
  z.strictObject({
    name: z.string(),
    secret: z.string(),
    previousSecret: z.string().optional(),
    now: z.int(),
    request: z.strictObject({
      method: z.string(),
      target: z.string(),
      headers: z.record(z.string(), z.string()),
      body: z.string(),
    }),
    expected: z.enum(["accepted", "refused"]),
    signedText: z.string(),
  }),
);

const vectors = vectorsSchema.parse(
  JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../protocol-vectors.json"),
      "utf8",
    ),
  ),
);

const PROTOCOL_HEADER = /^(?:webhook-|gato-|idempotency-key$)/;
const SALES = { title: "Sales" };

const callsOfTheClient: [
  name: string,
  call: (reports: ExternalService) => Promise<void>,
][] = [
  [
    "empty body",
    (reports) =>
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/reports",
        response: null,
      }),
  ],
  [
    "non-ASCII text in the body",
    (reports) =>
      reports.call(CALLER, {
        method: "POST",
        path: "/v1/reports",
        body: { title: "Zażółć" },
        idempotencyKey: null,
        response: null,
      }),
  ],
  [
    "query with a repeated name",
    (reports) =>
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/reports",
        query: { tag: ["b", "a"] },
        response: null,
      }),
  ],
  [
    "with an idempotency key",
    (reports) =>
      reports.call(CALLER, {
        method: "POST",
        path: "/v1/reports",
        body: SALES,
        idempotencyKey: "create-report-1",
        response: null,
      }),
  ],
  [
    "without an idempotency key",
    (reports) =>
      reports.call(CALLER, {
        method: "POST",
        path: "/v1/reports",
        body: SALES,
        idempotencyKey: null,
        response: null,
      }),
  ],
  [
    "second secret during rotation",
    (reports) =>
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/reports",
        response: null,
      }),
  ],
  [
    "system call of a job",
    (reports) =>
      reports.call(jobContext({ actorUserId: null }), {
        method: "POST",
        path: "/v1/reports",
        body: SALES,
        idempotencyKey: "nightly-report-1",
        response: null,
      }),
  ],
];

function vectorNamed(name: string) {
  const vector = vectors.find((candidate) => candidate.name === name);
  if (vector === undefined) {
    throw new Error(`no vector is named ${name}`);
  }
  return vector;
}

describe("the TypeScript client and the protocol vectors", () => {
  let server: LocalServer;

  beforeEach(async () => {
    server = await startLocalServer((_arrived, response) => response.end());
  });

  afterEach(async () => {
    vi.useRealTimers();
    randomUUID.mockReset();
    await server.stop();
  });

  function clientOf({
    secret,
    previousSecret,
  }: {
    secret: string;
    previousSecret?: string;
  }): ExternalService {
    return defineExternalService({
      id: "reports",
      env: () => ({
        url: server.url,
        secret,
        ...(previousSecret === undefined ? {} : { previousSecret }),
      }),
    });
  }

  it.each(callsOfTheClient)(
    "sends the request of the vector: %s",
    async (name, call) => {
      const vector = vectorNamed(name);
      vi.useFakeTimers({ now: vector.now * 1000, toFake: ["Date"] });
      randomUUID.mockReturnValue(vector.request.headers["webhook-id"]);

      await call(clientOf(vector));

      expect(server.arrivals).toHaveLength(1);
      const [arrived] = server.arrivals;
      expect({
        method: arrived?.method,
        target: arrived?.url,
        headers: Object.fromEntries(
          Object.entries(arrived?.headers ?? {}).filter(([header]) =>
            PROTOCOL_HEADER.test(header),
          ),
        ),
        body: arrived?.body.toString("utf8"),
      }).toStrictEqual(vector.request);
    },
  );

  it("sends every accepted vector except the one with an encoded slash", () => {
    const sent = callsOfTheClient.map(([name]) => name);
    const notSent = vectors
      .filter(({ name, expected }) => {
        return expected === "accepted" && !sent.includes(name);
      })
      .map(({ name }) => name);

    expect(notSent).toEqual(["encoded slash in the path"]);
  });

  it("refuses to send a parameter with a slash, so other callers need that vector", async () => {
    const reports = clientOf(vectorNamed("encoded slash in the path"));

    await expect(
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/files/{name}",
        params: { name: "2026/sales.csv" },
        response: null,
      }),
    ).rejects.toMatchObject({ name: "ServiceRequestError" });
    expect(server.arrivals).toEqual([]);
  });
});

describe("the secrets of the protocol vectors", () => {
  const secrets = [
    ...new Set(
      vectors.flatMap(({ secret, previousSecret }) =>
        previousSecret === undefined ? [secret] : [secret, previousSecret],
      ),
    ),
  ];

  function problemsOf(secret: string, targetEnv: string) {
    const result = externalServiceEnvSchema("REPORTS").safeParse({
      TARGET_ENV: targetEnv,
      REPORTS_SERVICE_URL: "https://reports.example.com",
      REPORTS_SERVICE_SECRET: secret,
    });
    return result.error?.issues.map(({ path: [variable], message }) => ({
      variable,
      message,
    }));
  }

  it("are two: the current one and the previous one", () => {
    expect(secrets).toEqual([
      "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=",
      "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtcHJldmlvdXM=",
    ]);
  });

  it.each(secrets)("work on the computer of a developer: %s", (secret) => {
    expect(problemsOf(secret, "local")).toBeUndefined();
  });

  it.each(
    secrets.flatMap((secret) => [
      ["staging", secret],
      ["production", secret],
    ]),
  )("are refused in %s: %s", (targetEnv, secret) => {
    expect(problemsOf(secret, targetEnv)).toEqual([
      {
        variable: "REPORTS_SERVICE_SECRET",
        message: "must not be the .env.example value in staging or production",
      },
    ]);
  });
});
