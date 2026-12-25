import http from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  type ExternalService,
} from "@/shared/lib/external-services";
import {
  CALLER,
  reportsAt,
  SECRET_A,
  SECRET_B,
} from "@/shared/lib/external-services/__tests__/service-world";
import { jobContext } from "@/shared/lib/external-services/__tests__/stream-world";
import {
  startExample,
  startLocalServer,
  type Arrived,
  type Example,
  type LocalServer,
} from "./example-process";

const LINK_TOKEN = "link-token-never-log-me";
const STEP = z.object({ step: z.string() });
const ROWS = z.object({ rows: z.number() });
const PREVIEW = {
  method: "POST",
  path: "/v1/previews",
  body: { text: "imię;kwota\nZażółć;1\n" },
  idempotencyKey: "preview-1",
  response: z.object({ text: z.string() }),
} as const;

let example: Example;
let reports: ExternalService;
const localServers: LocalServer[] = [];

beforeAll(async () => {
  example = await startExample(SECRET_A);
  reports = reportsAt(example.url);
});

afterAll(async () => {
  await Promise.all(localServers.map((server) => server.stop()));
  await example?.stop();
});

async function localServer(
  answer: (arrived: Arrived, response: http.ServerResponse) => void,
): Promise<LocalServer> {
  const server = await startLocalServer(answer);
  localServers.push(server);
  return server;
}

function proxyThatSends(
  change: (body: string) => string,
): Promise<LocalServer> {
  return localServer(({ method, url, headers, body }, response) => {
    const forwarded = http.request(
      `${example.url}${url}`,
      { method, headers },
      (answer) => {
        response.writeHead(answer.statusCode ?? 0, answer.headers);
        answer.pipe(response);
      },
    );
    forwarded.end(change(body.toString("utf8")));
  });
}

function streamTo(path: string, idempotencyKey: string) {
  return {
    method: "POST",
    path,
    idempotencyKey,
    response: ROWS,
  } as const;
}

describe("a signed call to the Python example", () => {
  it("is answered", async () => {
    await expect(reports.call(CALLER, PREVIEW)).resolves.toEqual({
      text: "imię,kwota\nZażółć,1\n",
    });
  });

  it("passes a proxy unchanged and is refused with one changed byte", async () => {
    const honest = await proxyThatSends((body) => body);
    await expect(reportsAt(honest.url).call(CALLER, PREVIEW)).resolves.toEqual({
      text: "imię,kwota\nZażółć,1\n",
    });

    const tampering = await proxyThatSends((body) => body.replace("1", "2"));
    await expect(
      reportsAt(tampering.url).call(CALLER, PREVIEW),
    ).rejects.toMatchObject({
      name: "ServiceCallError",
      code: "core.external-rejected",
      status: 401,
      retryable: false,
    });
    expect(tampering.arrivals).toHaveLength(1);
  });

  it("is accepted while the secret changes and refused with only a new secret", async () => {
    const rotating = defineExternalService({
      id: "reports",
      env: () => ({
        url: example.url,
        secret: SECRET_B,
        previousSecret: SECRET_A,
      }),
    });
    await expect(rotating.call(CALLER, PREVIEW)).resolves.toEqual({
      text: "imię,kwota\nZażółć,1\n",
    });

    const changed = defineExternalService({
      id: "reports",
      env: () => ({ url: example.url, secret: SECRET_B }),
    });
    await expect(changed.call(CALLER, PREVIEW)).rejects.toMatchObject({
      status: 401,
    });
  });

  it("is refused when it was signed for another service", async () => {
    const billing = defineExternalService({
      id: "billing",
      env: () => ({ url: example.url, secret: SECRET_A }),
    });
    await expect(billing.call(CALLER, PREVIEW)).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe("a stream from the Python example", () => {
  it("converts a file from link to link with events and a result", async () => {
    const storage = await localServer(({ method }, response) => {
      response.end(method === "GET" ? "imię;kwota\nZażółć;1\n" : undefined);
    });
    const link = {
      url: `${storage.url}/api/storage/links/${LINK_TOKEN}`,
      expiresAt: "2026-12-25T12:15:00.000Z",
    };
    const onEvent = vi.fn<(event: unknown) => void>();

    const result = await reports.stream(
      jobContext(),
      {
        ...streamTo("/v1/conversions", "convert-1"),
        body: {
          source: { ...link, method: "GET", headers: {} },
          result: {
            ...link,
            method: "PUT",
            headers: { "Content-Type": "text/csv", "If-None-Match": "*" },
          },
        },
      },
      { event: STEP, onEvent },
    );

    expect(result).toEqual({ rows: 2 });
    expect(onEvent.mock.calls).toEqual([
      [{ step: "downloaded" }],
      [{ step: "converted" }],
    ]);
    expect(storage.arrivals.map(({ method }) => method)).toEqual([
      "GET",
      "PUT",
    ]);
    expect(storage.arrivals[1]?.body.toString("utf8")).toBe(
      "imię,kwota\nZażółć,1\n",
    );
    expect(storage.arrivals[1]?.headers).toMatchObject({
      "content-type": "text/csv",
      "if-none-match": "*",
    });
    expect(example.output()).toContain("/v1/conversions");
    expect(example.output()).not.toContain(LINK_TOKEN);
  });

  it("lets the job try again after a crash and keeps the reason in the log of the service", async () => {
    const onEvent = vi.fn<(event: unknown) => void>();

    const error: unknown = await reports
      .stream(jobContext(), streamTo("/v1/tests/crash", "crash-1"), {
        event: STEP,
        onEvent,
      })
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      name: "ServiceCallError",
      code: "core.external-unavailable",
      retryable: true,
      status: 200,
    });
    expect(String(error)).not.toContain("crash-text-for-the-log-only");
    expect(onEvent.mock.calls).toEqual([[{ step: "started" }]]);
    await vi.waitFor(() =>
      expect(example.output()).toContain("crash-text-for-the-log-only"),
    );
  });

  it("survives long silent work only because of the empty lines", async () => {
    const options = {
      event: STEP,
      onEvent: () => undefined,
      idleTimeoutMs: 750,
    };

    await expect(
      reports.stream(
        jobContext(),
        streamTo("/v1/tests/silence/100", "silence-1"),
        options,
      ),
    ).resolves.toEqual({ rows: 0 });
    await expect(
      reports.stream(
        jobContext(),
        streamTo("/v1/tests/silence/15000", "silence-2"),
        options,
      ),
    ).rejects.toMatchObject({ code: "core.external-timeout" });
  });

  it.each(["sync", "async"])(
    "cancels %s work when the job is aborted",
    async (kind) => {
      const abort = new AbortController();
      const waitOf = () =>
        reports.call(CALLER, {
          method: "GET",
          path: `/v1/tests/waits/${kind}`,
          response: z.object({ started: z.boolean(), cancelled: z.boolean() }),
        });

      const stream = reports.stream(
        jobContext({ signal: abort.signal }),
        streamTo(`/v1/tests/waits/${kind}`, `wait-${kind}`),
        {
          event: STEP,
          onEvent: async () => {
            expect(await waitOf()).toEqual({ started: true, cancelled: false });
            abort.abort(new Error("the worker stops"));
          },
        },
      );

      await expect(stream).rejects.toThrow("the worker stops");
      await vi.waitFor(
        async () =>
          expect(await waitOf()).toEqual({ started: true, cancelled: true }),
        { timeout: 5_000, interval: 50 },
      );
    },
  );
});
