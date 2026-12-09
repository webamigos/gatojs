// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { guardDevtoolsRequest, readDevtoolsCookie } from "../guard";
import { getCollector } from "../instance";
import { devtoolsRequest, stubDevelopment } from "./request-helpers";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

function cookieHeaders(value: string): Headers {
  return new Headers({ cookie: value });
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(1_700_000_000_000));
  stubDevelopment(stubEnv);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

describe("readDevtoolsCookie", () => {
  it("returns null for a cookie part without an equals sign", () => {
    expect(readDevtoolsCookie(cookieHeaders("gato_devtoolsX"))).toBeNull();
  });

  it("returns null when every part lacks an equals sign", () => {
    expect(
      readDevtoolsCookie(cookieHeaders("theme; gato_devtoolsX; lang")),
    ).toBeNull();
  });

  it("returns null for the bare cookie name without a value separator", () => {
    expect(readDevtoolsCookie(cookieHeaders("gato_devtools"))).toBeNull();
  });

  it("returns the id without the whitespace before the next separator", () => {
    expect(
      readDevtoolsCookie(
        cookieHeaders("gato_devtools=0123456789abcdef0123456789abcdef ;x=1"),
      ),
    ).toBe("0123456789abcdef0123456789abcdef");
  });

  it("returns null without a cookie header", () => {
    expect(readDevtoolsCookie(new Headers())).toBeNull();
  });

  test.prop([fc.stringMatching(/^[0-9a-f]{32}$/)])(
    "finds a hex id surrounded by other cookies and spaces",
    (id) => {
      expect(
        readDevtoolsCookie(
          cookieHeaders(`theme=dark;  gato_devtools=${id} ; x=1`),
        ),
      ).toBe(id);
    },
  );
});

describe("guard with a padded cookie value", () => {
  it("accepts a live session whose cookie value has trailing whitespace", async () => {
    const sessionId = getCollector().openSession();
    const request = devtoolsRequest("entries");
    request.headers.set("cookie", `gato_devtools=${sessionId} ;x=1`);

    const result = await guardDevtoolsRequest(request, {
      requireSession: true,
    });

    expect(result).toEqual({ ok: true, sessionId, loopback: false });
  });
});
