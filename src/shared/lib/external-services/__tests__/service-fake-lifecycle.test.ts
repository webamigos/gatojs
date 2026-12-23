import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  type ExternalService,
} from "@/shared/lib/external-services";
import {
  fakeExternalService,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";
import {
  CALLER,
  endWorld,
  freezeTime,
  SECRET_B,
  startService,
  verifyArrival,
} from "./service-world";

const HASH_OF_NOTHING =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const ITEM = z.object({ id: z.string() });
const NO_ANSWER = /^fake reports: no answer for GET \/v1\/other$/;

const unconfigured = (id: string) =>
  defineExternalService({ id, env: () => null });

const reports = unconfigured("reports");
const billing = unconfigured("billing");

const read = (service: ExternalService, path: string) =>
  service.call(CALLER, { method: "GET", path, response: ITEM });

const active: ServiceFake[] = [];

function fakeOf(service: ExternalService): ServiceFake {
  const fake = fakeExternalService(service);
  active.push(fake);
  return fake;
}

function thrownBy(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

beforeEach(() => freezeTime());

afterEach(async () => {
  active.splice(0).forEach((fake) => fake.restore());
  await endWorld();
});

describe("a call without a registered answer", () => {
  it("throws, and restore() throws the same text", async () => {
    const fake = fakeOf(reports);

    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);
    expect(() => fake.restore()).toThrow(NO_ANSWER);
  });

  it("fails the test in restore() when the code under test caught the error", async () => {
    const fake = fakeOf(reports);
    const command = async () => {
      try {
        return await read(reports, "/v1/other");
      } catch {
        return "failed";
      }
    };

    expect(await command()).toBe("failed");
    expect(() => fake.restore()).toThrow(NO_ANSWER);
  });

  it("is one with the right path and another method", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports", { status: 200, json: { id: "r-1" } });

    await expect(
      reports.call(CALLER, {
        method: "POST",
        path: "/v1/reports",
        idempotencyKey: null,
        response: ITEM,
      }),
    ).rejects.toThrow(/^fake reports: no answer for POST \/v1\/reports$/);
    expect(() => fake.restore()).toThrow(
      /^fake reports: no answer for POST \/v1\/reports$/,
    );
  });

  it("is named by its path template, not by the filled path", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports/r-1", { status: 200, json: { id: "r-1" } });

    await expect(
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/reports/{reportId}",
        params: { reportId: "r-1" },
        response: ITEM,
      }),
    ).rejects.toThrow(
      /^fake reports: no answer for GET \/v1\/reports\/\{reportId\}$/,
    );
    expect(() => fake.restore()).toThrow();
  });

  it("is still reported by restore() after clear()", async () => {
    const fake = fakeOf(reports);
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);

    fake.clear();

    expect(() => fake.restore()).toThrow(NO_ANSWER);
  });

  it("is not reported by the fake of another service", async () => {
    const reportsFake = fakeOf(reports);
    const billingFake = fakeOf(billing);
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);

    expect(() => billingFake.restore()).not.toThrow();
    expect(() => reportsFake.restore()).toThrow(NO_ANSWER);
  });
});

describe("an answer function that throws", () => {
  it.each([
    ["an error of the test", new Error("unexpected title")],
    ["an error that the transport also uses", new SafeFetchError("timeout")],
  ])("passes on %s unchanged, once", async (_name, problem) => {
    const fake = fakeOf(reports);
    const answer = vi.fn(() => {
      throw problem;
    });
    fake.on("GET", "/v1/reports", answer);

    const caught = await read(reports, "/v1/reports").catch(
      (error: unknown) => error,
    );

    expect(caught).toBe(problem);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(thrownBy(() => fake.restore())).toBe(problem);
  });
});

describe("several errors of one fake", () => {
  it("leave the first one for restore(), a missing answer", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports", () => {
      throw new Error("unexpected title");
    });
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);
    await expect(read(reports, "/v1/reports")).rejects.toThrow(
      "unexpected title",
    );

    expect(() => fake.restore()).toThrow(NO_ANSWER);
  });

  it("leave the first one for restore(), an answer function that threw", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports", () => {
      throw new Error("unexpected title");
    });
    await expect(read(reports, "/v1/reports")).rejects.toThrow(
      "unexpected title",
    );
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);

    expect(() => fake.restore()).toThrow(/^unexpected title$/);
  });
});

describe("a second on() for the same method and path", () => {
  it("replaces the first answer", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports", { status: 200, json: { id: "first" } });
    expect(await read(reports, "/v1/reports")).toEqual({ id: "first" });

    fake.on("GET", "/v1/reports", { status: 200, json: { id: "second" } });

    expect(await read(reports, "/v1/reports")).toEqual({ id: "second" });
  });
});

describe("restore()", () => {
  it("leaves nothing for the next fake, also when it throws", async () => {
    const first = fakeOf(reports);
    first.on("GET", "/v1/reports", { status: 200, json: { id: "old" } });
    await read(reports, "/v1/reports");
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);
    expect(() => first.restore()).toThrow(NO_ANSWER);

    const second = fakeOf(reports);

    expect(second.calls).toEqual([]);
    expect(() => second.restore()).not.toThrow();
  });

  it("forgets the registered answers", async () => {
    const first = fakeOf(reports);
    first.on("GET", "/v1/other", { status: 200, json: { id: "old" } });
    first.restore();

    const second = fakeOf(reports);

    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);
    expect(() => second.restore()).toThrow(NO_ANSWER);
  });

  it("reports a call without an answer only once", async () => {
    const fake = fakeOf(reports);
    await expect(read(reports, "/v1/other")).rejects.toThrow(NO_ANSWER);
    expect(() => fake.restore()).toThrow(NO_ANSWER);

    expect(() => fake.restore()).not.toThrow();
  });

  it("of an old fake leaves the active one in place", async () => {
    const old = fakeOf(reports);
    old.restore();
    const current = fakeOf(reports);
    current.on("GET", "/v1/reports", { status: 200, json: { id: "r-1" } });

    old.restore();

    expect(await read(reports, "/v1/reports")).toEqual({ id: "r-1" });
    expect(current.calls).toHaveLength(1);
  });

  it.each([
    ["without a problem", false],
    ["with a call that had no answer", true],
  ])(
    "brings back the real transport and env %s",
    async (_name, hasMissingAnswer) => {
      const server = await startService({ status: 200, body: '{"id":"real"}' });
      const configured = defineExternalService({
        id: "reports",
        env: () => ({ url: server.url, secret: SECRET_B }),
      });
      const fake = fakeOf(configured);
      fake.on("GET", "/v1/reports", { status: 200, json: { id: "fake" } });
      expect(await read(configured, "/v1/reports")).toEqual({ id: "fake" });
      expect(server.arrivals).toHaveLength(0);

      if (hasMissingAnswer) {
        await expect(read(configured, "/v1/other")).rejects.toThrow(NO_ANSWER);
        expect(() => fake.restore()).toThrow(NO_ANSWER);
      } else {
        fake.restore();
      }

      expect(await read(configured, "/v1/reports")).toEqual({ id: "real" });
      expect(server.arrivals).toHaveLength(1);
      expect(
        verifyArrival(server.arrivals[0], SECRET_B, {
          idempotencyKey: "",
          bodyHash: HASH_OF_NOTHING,
        }),
      ).toEqual({ ok: true });
    },
  );
});

describe("clear()", () => {
  it("empties the calls and keeps the answers", async () => {
    const fake = fakeOf(reports);
    fake.on("GET", "/v1/reports", { status: 200, json: { id: "r-1" } });
    await read(reports, "/v1/reports");
    expect(fake.calls).toHaveLength(1);

    fake.clear();

    expect(fake.calls).toEqual([]);
    expect(await read(reports, "/v1/reports")).toEqual({ id: "r-1" });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("two fakes", () => {
  it.each([
    ["the same declaration", reports],
    ["another declaration with the same id", unconfigured("reports")],
  ])("are refused for %s", async (_name, service) => {
    const first = fakeOf(reports);
    first.on("GET", "/v1/reports", { status: 200, json: { id: "r-1" } });

    expect(() => fakeOf(service)).toThrow(
      /^a fake for reports is already active$/,
    );
    expect(await read(reports, "/v1/reports")).toEqual({ id: "r-1" });
  });

  it("of two services keep their own answers and calls", async () => {
    const reportsFake = fakeOf(reports);
    const billingFake = fakeOf(billing);
    reportsFake.on("GET", "/v1/items", { status: 200, json: { id: "r-1" } });
    billingFake.on("GET", "/v1/items", { status: 200, json: { id: "b-1" } });

    expect(await read(reports, "/v1/items")).toEqual({ id: "r-1" });
    expect(await read(billing, "/v1/items")).toEqual({ id: "b-1" });
    expect(reportsFake.calls.map(({ context }) => context.service)).toEqual([
      "reports",
    ]);
    expect(billingFake.calls.map(({ context }) => context.service)).toEqual([
      "billing",
    ]);
  });

  it("of two services are restored one by one", async () => {
    const reportsFake = fakeOf(reports);
    const billingFake = fakeOf(billing);
    billingFake.on("GET", "/v1/items", { status: 200, json: { id: "b-1" } });

    reportsFake.restore();

    expect(await read(billing, "/v1/items")).toEqual({ id: "b-1" });
  });
});

describe("a service without a fake", () => {
  it("still uses the real transport while another service has one", async () => {
    const server = await startService({ status: 200, body: '{"id":"real"}' });
    const fake = fakeOf(reports);
    const real = defineExternalService({
      id: "billing",
      env: () => ({ url: server.url, secret: SECRET_B }),
    });

    expect(await read(real, "/v1/items")).toEqual({ id: "real" });
    expect(server.arrivals).toHaveLength(1);
    expect(fake.calls).toEqual([]);
  });
});
