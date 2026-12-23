import { describe, expect, it } from "vitest";
import {
  errorForStatus,
  errorForTransport,
} from "@/shared/lib/external-services/response-error";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import {
  SafeFetchError,
  type SafeFetchErrorCode,
} from "@/shared/lib/outbound/safe-fetch-error";

const NO_BODY = Buffer.alloc(0);
const KNOWN = { "quota-exceeded": "reports.quota-exceeded" };

function failure(code: string): Buffer {
  return Buffer.from(
    `{"error":{"code":"${code}","message":"planted secret text"}}`,
  );
}

describe("errorForStatus", () => {
  it.each([
    [302, "core.external-bad-response", false],
    [304, "core.external-bad-response", false],
    [399, "core.external-bad-response", false],
    [400, "core.external-rejected", false],
    [401, "core.external-rejected", false],
    [403, "core.external-rejected", false],
    [404, "core.external-not-found", false],
    [409, "core.external-conflict", false],
    [418, "core.external-rejected", false],
    [422, "core.external-rejected", false],
    [429, "core.external-busy", true],
    [499, "core.external-rejected", false],
    [500, "core.external-unavailable", true],
    [501, "core.external-unavailable", true],
    [502, "core.external-unavailable", true],
    [503, "core.external-unavailable", true],
    [504, "core.external-timeout", true],
    [599, "core.external-unavailable", true],
  ])("maps %i to %s, retryable: %s", (status, code, retryable) => {
    const error = errorForStatus("reports", status, NO_BODY, {});

    expect(error).toBeInstanceOf(ServiceCallError);
    expect(error).toMatchObject({
      service: "reports",
      code,
      retryable,
      status,
      message: `reports: ${code}`,
    });
    expect(error).not.toHaveProperty("cause");
  });

  it.each([
    [400, false],
    [404, false],
    [409, false],
    [422, false],
    [429, true],
    [500, true],
    [503, true],
    [504, true],
  ])(
    "gives the module's own code for a known error with %i, retryable: %s",
    (status, retryable) => {
      const error = errorForStatus(
        "reports",
        status,
        failure("quota-exceeded"),
        KNOWN,
      );

      expect(error).toMatchObject({
        code: "reports.quota-exceeded",
        retryable,
        status,
        message: "reports: reports.quota-exceeded",
      });
      expect(JSON.stringify(error)).not.toContain("planted");
    },
  );

  it.each([401, 403])(
    "%i means a wrong key or clock, so a known code does not change it",
    (status) => {
      expect(
        errorForStatus("reports", status, failure("quota-exceeded"), KNOWN),
      ).toMatchObject({ code: "core.external-rejected", retryable: false });
    },
  );

  it.each([
    ["an unknown code", failure("other")],
    ["the code constructor", failure("constructor")],
    ["the code toString", failure("toString")],
    ["the code __proto__", failure("__proto__")],
    ["an empty body", NO_BODY],
    ["a body that is not JSON", Buffer.from("<html>quota-exceeded</html>")],
    ["null", Buffer.from("null")],
    ["a string", Buffer.from('"quota-exceeded"')],
    ["an error of null", Buffer.from('{"error":null}')],
    ["an error that is a string", Buffer.from('{"error":"quota-exceeded"}')],
    ["a code at the top level", Buffer.from('{"code":"quota-exceeded"}')],
    ["a code in a list", Buffer.from('{"error":{"code":["quota-exceeded"]}}')],
  ])("does not read %s as a known error", (_label, body) => {
    expect(errorForStatus("reports", 422, body, KNOWN)).toMatchObject({
      code: "core.external-rejected",
      retryable: false,
      status: 422,
    });
  });
});

describe("errorForStatus without a code in the body", () => {
  it.each([
    ["an empty body", ""],
    ["an error without a code", '{"error":{}}'],
  ])("does not look up a known error for %s", (_label, body) => {
    expect(
      errorForStatus("reports", 422, Buffer.from(body), {
        undefined: "reports.wrong",
      }),
    ).toMatchObject({ code: "core.external-rejected" });
  });
});

describe("errorForTransport", () => {
  it.each<[SafeFetchErrorCode, string, boolean]>([
    ["dns", "core.external-unavailable", true],
    ["connect", "core.external-unavailable", true],
    ["tls", "core.external-unavailable", true],
    ["blocked-address", "core.external-unavailable", true],
    ["timeout", "core.external-timeout", true],
    ["response-too-large", "core.external-bad-response", false],
  ])("maps %s to %s, retryable: %s", (problem, code, retryable) => {
    const error = errorForTransport(
      "reports",
      new SafeFetchError(problem, new Error("connect ECONNREFUSED 10.9.8.7")),
    );

    expect(error).toBeInstanceOf(ServiceCallError);
    expect(error).toMatchObject({
      service: "reports",
      code,
      retryable,
      status: null,
      message: `reports: ${code}`,
    });
    expect(error).not.toHaveProperty("cause");
  });

  it.each([
    ["an error without a code", new Error("planted 10.9.8.7")],
    ["undefined", undefined],
    ["null", null],
    ["a string", "planted 10.9.8.7"],
  ])("treats %s as an unavailable service", (_label, thrown) => {
    const error = errorForTransport("reports", thrown);

    expect(error).toMatchObject({
      code: "core.external-unavailable",
      retryable: true,
      status: null,
      message: "reports: core.external-unavailable",
    });
    expect(error).not.toHaveProperty("cause");
  });
});
