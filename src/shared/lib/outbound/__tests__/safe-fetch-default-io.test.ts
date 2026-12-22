import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeFetch } from "../safe-fetch";
import { fakeHttps, flush, track, useFakeClock } from "./fake-https";

const io = vi.hoisted(() => ({
  lookup: vi.fn<(host: string, options: object) => Promise<object[]>>(),
  httpsRequest: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const lookup = (
    host: string,
    options: object,
    done: (error: Error | null, answers?: unknown) => void,
  ) => {
    io.lookup(host, options).then((answers) => done(null, answers), done);
  };
  const promises = { ...actual.promises, lookup: io.lookup };
  return {
    ...actual,
    lookup,
    promises,
    default: { ...actual, lookup, promises },
  };
});

vi.mock("node:dns/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns/promises")>();
  return {
    ...actual,
    lookup: io.lookup,
    default: { ...actual, lookup: io.lookup },
  };
});

vi.mock("node:https", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:https")>();
  return {
    ...actual,
    request: io.httpsRequest,
    default: { ...actual, request: io.httpsRequest },
  };
});

vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>();
  return {
    ...actual,
    request: io.httpRequest,
    default: { ...actual, request: io.httpRequest },
  };
});

const INIT = { method: "POST" as const, headers: {}, body: "{}" };

beforeEach(() => {
  useFakeClock();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("safeFetch without injected io", () => {
  it("refuses a private answer of the system resolver", async () => {
    io.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);
    const outcome = track(safeFetch("https://hooks.example.com/in", INIT, {}));
    await flush();

    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(io.lookup.mock.calls).toEqual([
      ["hooks.example.com", expect.objectContaining({ all: true })],
    ]);
    expect(io.httpsRequest).not.toHaveBeenCalled();
    expect(io.httpRequest).not.toHaveBeenCalled();
  });

  it("sends an https URL through node:https", async () => {
    const fake = fakeHttps({ status: 204 });
    io.lookup.mockResolvedValue([{ address: "93.184.215.14", family: 4 }]);
    io.httpsRequest.mockImplementation(fake.request);
    const outcome = track(safeFetch("https://hooks.example.com/in", INIT, {}));
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["93.184.215.14"]);
    expect(io.httpRequest).not.toHaveBeenCalled();
  });

  it("sends an allowed http URL through node:http, which accepts that protocol", async () => {
    const fake = fakeHttps({ status: 204, tls: false });
    io.lookup.mockResolvedValue([{ address: "93.184.215.14", family: 4 }]);
    io.httpRequest.mockImplementation(fake.request);
    const outcome = track(
      safeFetch("http://hooks.example.com/in", INIT, { allowHttp: true }),
    );
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["93.184.215.14"]);
    expect(io.httpsRequest).not.toHaveBeenCalled();
  });
});
