import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  completedCount,
  runJobsScenario,
  type HttpRequest,
  type HttpResponse,
  type JobsScenarioOptions,
} from "../scenario.ts";

const TICK = "jobs.organization-schedules-tick";
const ALERT = "No worker is running";

function row(job: string, cells: (number | string)[]): string {
  return `<tr><td>${job}</td>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
}

function table(rows: string[]): string {
  return `<table><thead><tr><th>Queue</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function page(rows: string[], alert = false): string {
  const banner = alert ? `<div role="alert">${ALERT}</div>` : "";
  return `<html><body>${banner}${table(rows)}</body></html>`;
}

function tickPage(completed: number | string, alert = false): string {
  return page([row(TICK, [0, 0, 0, 0, completed])], alert);
}

function respond(
  status: number,
  body: string,
  headers: Record<string, string[]> = {},
): HttpResponse {
  return { status, headers, body: new TextEncoder().encode(body) };
}

const SESSION = { "set-cookie": ["session=abc; Path=/; HttpOnly"] };

type Harness = {
  options: JobsScenarioOptions;
  requests: HttpRequest[];
  sleeps: number[];
  logs: string[];
  elapsed: () => number;
};

function harness(
  healthResponses: (() => HttpResponse)[],
  pages: (() => HttpResponse)[],
  overrides: Partial<JobsScenarioOptions> = {},
): Harness {
  const requests: HttpRequest[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  let clock = 1_000_000;
  let healthCalls = 0;
  let pageCalls = 0;
  const options: JobsScenarioOptions = {
    appUrl: "http://app:3000",
    publicUrl: "https://app.example.com",
    relayUrl: "http://relay:8025",
    workerUrl: "http://worker:3100",
    email: "admin@example.com",
    password: "secret-password",
    log: (message) => logs.push(message),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    http: async (request) => {
      requests.push(request);
      if (requests.length > 1000) {
        throw new Error("runaway: the scenario never stopped polling");
      }
      if (request.url.endsWith("/health")) {
        const next =
          healthResponses[Math.min(healthCalls++, healthResponses.length - 1)];
        return next();
      }
      if (request.url.endsWith("/api/auth/sign-in/email")) {
        return respond(200, "{}", SESSION);
      }
      if (request.url.endsWith("/en/admin/jobs")) {
        const next = pages[Math.min(pageCalls++, pages.length - 1)];
        return next();
      }
      throw new Error(`unexpected request ${request.method} ${request.url}`);
    },
    ...overrides,
  };
  return { options, requests, sleeps, logs, elapsed: () => clock - 1_000_000 };
}

const healthy = () => respond(200, "ok");
const pageOf = (html: string) => () => respond(200, html);

describe("completedCount", () => {
  it("reads the sixth cell of the row for the requested job", () => {
    assert.equal(completedCount(page([row(TICK, [0, 0, 0, 0, 3])]), TICK), 3);
  });

  it("does not confuse the completed cell with its neighbours", () => {
    assert.equal(
      completedCount(page([row(TICK, [11, 12, 13, 14, 15, 16])]), TICK),
      15,
    );
  });

  it("returns undefined when only another job has a row", () => {
    assert.equal(
      completedCount(page([row("jobs.other", [0, 0, 0, 0, 9])]), TICK),
      undefined,
    );
  });

  it("returns the count of the requested job when two jobs are listed", () => {
    const html = page([
      row("jobs.other", [0, 0, 0, 0, 9]),
      row(TICK, [0, 0, 0, 0, 4]),
    ]);
    assert.equal(completedCount(html, TICK), 4);
    assert.equal(completedCount(html, "jobs.other"), 9);
  });

  it("returns undefined for a non-numeric completed cell", () => {
    assert.equal(completedCount(tickPage("n/a"), TICK), undefined);
  });

  it("returns undefined for an empty completed cell", () => {
    assert.equal(completedCount(tickPage(""), TICK), undefined);
  });

  it("returns 0 for a completed cell of zero", () => {
    assert.equal(completedCount(tickPage(0), TICK), 0);
  });

  it("reads cells that carry attributes and nested markup", () => {
    const html =
      `<table><tbody><tr class="r"><td class="name"><code>${TICK}</code></td>` +
      `<td class="n">0</td><td>0</td><td>0</td><td>0</td>` +
      `<td class="n"><span>7</span></td></tr></tbody></table>`;
    assert.equal(completedCount(html, TICK), 7);
  });

  it("returns undefined when the page has no table", () => {
    assert.equal(
      completedCount("<html><body>nothing</body></html>", TICK),
      undefined,
    );
  });

  it("returns undefined when the row has fewer than six cells", () => {
    assert.equal(completedCount(page([row(TICK, [0, 0, 0])]), TICK), undefined);
  });

  it("looks only at the first table of the page", () => {
    const html =
      table([row("jobs.other", [0, 0, 0, 0, 1])]) +
      table([row(TICK, [0, 0, 0, 0, 5])]);
    assert.equal(completedCount(html, TICK), undefined);
  });
});

describe("runJobsScenario", () => {
  it("resolves when health is ok and the tick completed twice with no alert", async () => {
    const { options, requests, sleeps } = harness(
      [healthy],
      [pageOf(tickPage(2))],
    );
    await runJobsScenario(options);
    assert.equal(requests[0].method, "GET");
    assert.equal(requests[0].url, "http://worker:3100/health");
    assert.deepStrictEqual(sleeps, []);
  });

  it("uses the configured worker url for the health check", async () => {
    const { options, requests } = harness([healthy], [pageOf(tickPage(1))], {
      workerUrl: "http://other-worker:9",
    });
    await runJobsScenario(options);
    assert.equal(requests[0].url, "http://other-worker:9/health");
  });

  it("signs in as the admin and polls the admin jobs page with the session cookie", async () => {
    const { options, requests } = harness([healthy], [pageOf(tickPage(1))]);
    await runJobsScenario(options);
    const signIn = requests.find((request) =>
      request.url.endsWith("/api/auth/sign-in/email"),
    );
    assert.equal(signIn?.method, "POST");
    assert.equal(signIn?.url, "http://app:3000/api/auth/sign-in/email");
    assert.deepStrictEqual(signIn?.json, {
      email: "admin@example.com",
      password: "secret-password",
    });
    const poll = requests.find((request) =>
      request.url.endsWith("/en/admin/jobs"),
    );
    assert.equal(poll?.method, "GET");
    assert.equal(poll?.url, "http://app:3000/en/admin/jobs");
    assert.equal(poll?.headers?.cookie, "session=abc");
  });

  it("talks to the container and names the public address as the origin", async () => {
    const { options, requests } = harness([healthy], [pageOf(tickPage(1))]);
    await runJobsScenario(options);
    assert.deepStrictEqual(
      requests.map((request) => `${request.method} ${request.url}`),
      [
        "GET http://worker:3100/health",
        "POST http://app:3000/api/auth/sign-in/email",
        "GET http://app:3000/en/admin/jobs",
      ],
    );
    assert.equal(requests[1].headers?.origin, "https://app.example.com");
    assert.ok(
      [undefined, "https://app.example.com"].includes(
        requests[2].headers?.origin,
      ),
      requests[2].headers?.origin,
    );
  });

  it("sends the secure session cookie back on every poll of the jobs page", async () => {
    const pages = [tickPage(0), tickPage(1)];
    const { options, requests } = harness([], [], {
      http: async (request) => {
        requests.push(request);
        if (request.url === "http://worker:3100/health") {
          return respond(200, "ok");
        }
        if (request.url === "http://app:3000/api/auth/sign-in/email") {
          return respond(200, "{}", {
            "set-cookie": [
              "__Secure-better-auth.session_token=token.signature%3D; Path=/; HttpOnly; Secure; SameSite=Lax",
            ],
          });
        }
        return respond(200, pages.shift() ?? tickPage(1));
      },
    });
    await runJobsScenario(options);
    assert.deepStrictEqual(
      requests.map((request) => request.headers?.cookie),
      [
        undefined,
        undefined,
        "__Secure-better-auth.session_token=token.signature%3D",
        "__Secure-better-auth.session_token=token.signature%3D",
      ],
    );
  });

  it("does not invite, upload or read the relay", async () => {
    const { options, requests } = harness([healthy], [pageOf(tickPage(1))]);
    await runJobsScenario(options);
    for (const request of requests) {
      assert.ok(
        !request.url.includes("invite-member") &&
          !request.url.includes("/api/uploads") &&
          !request.url.startsWith("http://relay:8025"),
        request.url,
      );
    }
  });

  it("logs the steps it runs", async () => {
    const { options, logs } = harness([healthy], [pageOf(tickPage(1))]);
    await runJobsScenario(options);
    assert.ok(logs.length >= 3, String(logs.length));
  });

  it("retries a failing health check every 2000 ms until it returns ok", async () => {
    const { options, sleeps } = harness(
      [() => respond(503, "down"), () => respond(200, "starting"), healthy],
      [pageOf(tickPage(1))],
    );
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, [2000, 2000]);
  });

  it("retries a health check that throws", async () => {
    const { options } = harness(
      [
        () => {
          throw new Error("connection refused");
        },
        healthy,
      ],
      [pageOf(tickPage(1))],
    );
    await runJobsScenario(options);
  });

  it("rejects naming /health when health is never ok within the window", async () => {
    const { options, requests, elapsed } = harness(
      [() => respond(503, "down")],
      [pageOf(tickPage(1))],
    );
    await assert.rejects(runJobsScenario(options), /\/health/);
    const healthCalls = requests.filter((r) =>
      r.url.endsWith("/health"),
    ).length;
    assert.ok(healthCalls >= 14 && healthCalls <= 17, String(healthCalls));
    assert.ok(elapsed() >= 28_000 && elapsed() <= 34_000, String(elapsed()));
    assert.equal(
      requests.some((r) => r.url.endsWith("/api/auth/sign-in/email")),
      false,
    );
  });

  it("rejects when health answers 200 with a body other than ok", async () => {
    const { options } = harness(
      [() => respond(200, "degraded")],
      [pageOf(tickPage(1))],
    );
    await assert.rejects(runJobsScenario(options), /\/health/);
  });

  it("rejects when the admin sign-in fails", async () => {
    const { options } = harness([healthy], [pageOf(tickPage(1))], {
      http: async (request) => {
        if (request.url.endsWith("/health")) {
          return respond(200, "ok");
        }
        return respond(401, "nope");
      },
    });
    await assert.rejects(runJobsScenario(options), /sign-in/);
  });

  it("keeps polling every 5000 ms while the alert shows and resolves once the count appears", async () => {
    const { options, sleeps } = harness(
      [healthy],
      [
        pageOf(tickPage(0, true)),
        pageOf(tickPage(0, true)),
        pageOf(tickPage(1, false)),
      ],
    );
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, [5000, 5000]);
  });

  it("keeps polling while the row is missing and resolves when it appears", async () => {
    const { options, sleeps } = harness(
      [healthy],
      [pageOf(page([])), pageOf(tickPage(1))],
    );
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, [5000]);
  });

  it("does not pass while the alert is shown even with completed jobs", async () => {
    const { options, sleeps } = harness(
      [healthy],
      [pageOf(tickPage(1, true)), pageOf(tickPage(1, false))],
    );
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, [5000]);
  });

  it("still resolves when the count appears after about 95 seconds", async () => {
    const pages = [...Array(19).keys()].map(() => pageOf(tickPage(0)));
    pages.push(pageOf(tickPage(1)));
    const { options, elapsed } = harness([healthy], pages);
    await runJobsScenario(options);
    assert.equal(elapsed(), 95_000);
  });

  it("rejects with the last observed count when completed stays 0 until the deadline", async () => {
    const { options, requests, elapsed } = harness(
      [healthy],
      [pageOf(tickPage(0))],
    );
    await assert.rejects(runJobsScenario(options), (error: Error) => {
      assert.match(error.message, /last observed/);
      assert.match(error.message, /completed 0/);
      return true;
    });
    const polls = requests.filter((r) =>
      r.url.endsWith("/en/admin/jobs"),
    ).length;
    assert.ok(polls >= 29 && polls <= 32, String(polls));
    assert.ok(elapsed() >= 145_000 && elapsed() <= 160_000, String(elapsed()));
  });

  it("rejects with worker alert present when the alert never clears", async () => {
    const { options } = harness([healthy], [pageOf(tickPage(3, true))]);
    await assert.rejects(runJobsScenario(options), (error: Error) => {
      assert.match(error.message, /last observed/);
      assert.match(error.message, /worker alert present/);
      return true;
    });
  });

  it("rejects with not found when the tick row never appears", async () => {
    const { options } = harness([healthy], [pageOf(page([]))]);
    await assert.rejects(runJobsScenario(options), (error: Error) => {
      assert.match(error.message, /last observed/);
      assert.match(error.message, /not found/);
      return true;
    });
  });

  it("does not report a stale completed count when the alert is the last state", async () => {
    const { options } = harness(
      [healthy],
      [pageOf(tickPage(0)), pageOf(tickPage(0, true))],
    );
    await assert.rejects(runJobsScenario(options), /worker alert present/);
  });
  it("ignores the alert text when it only appears inside a script payload", async () => {
    const payload =
      '<script>self.__next_f.push([1,"{\\"noWorker\\":\\"No worker is running: jobs are queued but nothing processes them\\"}"])</script>';
    const html = `<html><body>${payload}${table([row(TICK, [0, 0, 0, 0, 2])])}</body></html>`;
    const { options, sleeps } = harness([healthy], [pageOf(html)]);
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, []);
  });

  it("treats an alert block with nested markup and leading attributes as the worker alert", async () => {
    const html = `<html><body><div class="x" role="alert"><p>${ALERT}: jobs are queued but nothing processes them</p></div>${table([row(TICK, [0, 0, 0, 0, 2])])}</body></html>`;
    const { options } = harness([healthy], [pageOf(html)]);
    await assert.rejects(runJobsScenario(options), /worker alert present/);
  });

  it("keeps polling past a script payload with the alert text while an alert block shows, then resolves", async () => {
    const payload = `<script>{"noWorker":"${ALERT}"}</script>`;
    const alerting = `<html><body>${payload}<div class="x" role="alert"><p>${ALERT}</p></div>${table([row(TICK, [0, 0, 0, 0, 2])])}</body></html>`;
    const clear = `<html><body>${payload}${table([row(TICK, [0, 0, 0, 0, 2])])}</body></html>`;
    const { options, sleeps } = harness(
      [healthy],
      [pageOf(alerting), pageOf(clear)],
    );
    await runJobsScenario(options);
    assert.deepStrictEqual(sleeps, [5000]);
  });

  it("does not count another alert as the worker alert and lists it in the timeout error", async () => {
    const html = `<html><body><div role="alert"><p>Redis is unreachable</p></div>${table([row(TICK, [0, 0, 0, 0, 0])])}</body></html>`;
    const { options } = harness([healthy], [pageOf(html)]);
    await assert.rejects(runJobsScenario(options), (error: Error) => {
      assert.equal(
        error.message,
        "jobs.organization-schedules-tick did not complete within 150 s, last observed: completed 0 | alerts: Redis is unreachable",
      );
      return true;
    });
  });

  it("passes with another alert shown when the tick completed and no worker alert exists", async () => {
    const html = `<html><body><div role="alert"><p>Redis is unreachable</p></div>${table([row(TICK, [0, 0, 0, 0, 1])])}</body></html>`;
    const { options } = harness([healthy], [pageOf(html)]);
    await runJobsScenario(options);
  });

  it("lists every alert block joined by a semicolon in the timeout error", async () => {
    const html = `<html><body><div role="alert">First problem</div><section role="alert"><b>Second</b> problem</section>${table([row(TICK, [0, 0, 0, 0, 0])])}</body></html>`;
    const { options } = harness([healthy], [pageOf(html)]);
    await assert.rejects(runJobsScenario(options), (error: Error) => {
      assert.ok(
        error.message.endsWith(
          "completed 0 | alerts: First problem ; Second problem",
        ),
        error.message,
      );
      return true;
    });
  });
});
