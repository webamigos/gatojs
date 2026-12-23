import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  requestTarget,
  ServiceRequestError,
  type ServiceQuery,
} from "@/shared/lib/external-services/request-target";

const BASE_URL = "http://reports:8000";

type TargetInput = Parameters<typeof requestTarget>[2];

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("requestTarget", () => {
  it.each([
    [
      "a base without a path",
      "http://reports:8000",
      "/v1/reports",
      "http://reports:8000/v1/reports",
    ],
    [
      "a base with a path",
      "http://reports:8000/api",
      "/v1/reports",
      "http://reports:8000/api/v1/reports",
    ],
    [
      "a base with a path and a last slash",
      "http://reports:8000/api/",
      "/v1/reports",
      "http://reports:8000/api/v1/reports",
    ],
    [
      "a template with a last slash",
      "http://reports:8000",
      "/v1/reports/",
      "http://reports:8000/v1/reports/",
    ],
  ])("joins %s", (_label, baseUrl, template, expected) => {
    expect(requestTarget(baseUrl, template, {}).href).toBe(expected);
  });

  it("builds the target of the published test vector", () => {
    const url = requestTarget(
      "http://reports:8000/api",
      "/v1/reports/{reportId}",
      { params: { reportId: "łódź 1" }, query: { tag: ["x y", "z"] } },
    );

    expect(url.href).toBe(
      "http://reports:8000/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z",
    );
  });

  it.each([
    ["non-ASCII text", "łódź 1", "/v1/reports/%C5%82%C3%B3d%C5%BA%201"],
    ["a number", 42, "/v1/reports/42"],
    ["zero", 0, "/v1/reports/0"],
    ["encoded dots", "%2e%2e", "/v1/reports/%252e%252e"],
    ["query and fragment marks", "a?b#c", "/v1/reports/a%3Fb%23c"],
    ["three dots", "...", "/v1/reports/..."],
  ])("encodes a parameter with %s", (_label, reportId, expected) => {
    const url = requestTarget(BASE_URL, "/v1/reports/{reportId}", {
      params: { reportId },
    });

    expect(url.href).toBe(`http://reports:8000${expected}`);
  });

  it("puts each parameter in its own place", () => {
    const url = requestTarget(BASE_URL, "/v1/{kind}/items/{itemId}", {
      params: { itemId: "7", kind: "{itemId}" },
    });

    expect(url.href).toBe("http://reports:8000/v1/%7BitemId%7D/items/7");
  });

  it.each([
    ["an empty string", ""],
    ["a dot", "."],
    ["two dots", ".."],
    ["a slash", "a/b"],
    ["a backslash", "a\\b"],
    ["a lone surrogate", "\ud800"],
  ])("refuses a parameter that is or contains %s", (_label, reportId) => {
    expect(() =>
      requestTarget(BASE_URL, "/v1/reports/{reportId}", {
        params: { reportId },
      }),
    ).toThrow(ServiceRequestError);
  });

  it.each([
    ["no parameters", "/v1/reports/{reportId}", undefined],
    ["another parameter", "/v1/reports/{reportId}", { id: "1" }],
    ["an inherited property name", "/v1/reports/{constructor}", {}],
  ])("refuses a missing parameter, given %s", (_label, template, params) => {
    expect(() => requestTarget(BASE_URL, template, { params })).toThrow(
      ServiceRequestError,
    );
  });

  it("refuses a parameter that is not in the template", () => {
    const error = thrownBy(() =>
      requestTarget(BASE_URL, "/v1/reports/{reportId}", {
        params: { reportId: "1", ownerId: "planted-value" },
      }),
    );

    expect(error).toBeInstanceOf(ServiceRequestError);
    expect(String(error)).toContain("ownerId");
    expect(String(error)).not.toContain("planted-value");
  });

  it("names the refused parameter and never its value", () => {
    const error = thrownBy(() =>
      requestTarget(BASE_URL, "/v1/reports/{reportId}", {
        params: { reportId: "planted/value" },
      }),
    );

    expect(error).toBeInstanceOf(ServiceRequestError);
    expect(error).toHaveProperty("name", "ServiceRequestError");
    expect(String(error)).toContain("reportId");
    expect(String(error)).not.toContain("planted");
  });

  it.each([
    ["v1/reports"],
    [""],
    ["//evil.example/x"],
    ["https://evil.example/x"],
    ["/v1/../x"],
    ["/v1/./x"],
    ["/v1/%2e%2e/x"],
    ["/v1/reports?x=1"],
    ["/v1/reports?"],
    ["/v1/reports#x"],
    ["/v1/reports#"],
    ["/v1/r{id}"],
    ["/v1/{id}r"],
    ["/v1//x"],
    ["/v1/a%20b"],
    ["/v1/100%"],
    ["/v1/a\\b"],
    ["/v1/a b"],
    ["/v1/ł"],
  ])("refuses the template %j", (template) => {
    expect(() => requestTarget(BASE_URL, template, {})).toThrow(
      ServiceRequestError,
    );
  });

  it.each([["/v1/r{id}"], ["/v1/{id}r"]])(
    "refuses the template %j, even when its parameter is given",
    (template) => {
      expect(() =>
        requestTarget(BASE_URL, template, { params: { id: "1" } }),
      ).toThrow(ServiceRequestError);
    },
  );

  it.each<[string, string, TargetInput, string]>([
    [
      "a template without the first slash",
      "planted/reports",
      {},
      "A path template must start with one slash",
    ],
    [
      "a bad template segment",
      "/v1/planted segment",
      {},
      "A path template has a segment that is neither plain text nor a whole {parameter}",
    ],
    [
      "a missing parameter",
      "/v1/reports/{reportId}",
      {},
      'Path parameter "reportId" is missing',
    ],
    [
      "a refused parameter",
      "/v1/reports/{reportId}",
      { params: { reportId: "planted/value" } },
      'Path parameter "reportId" cannot be sent as one path segment',
    ],
    [
      "an unknown parameter",
      "/v1/reports",
      { params: { ownerId: "planted" } },
      'Path parameter "ownerId" is not in the path template',
    ],
    [
      "a malformed query value",
      "/v1/reports",
      { query: { tag: "planted\ud800" } },
      'Query parameter "tag" is not well-formed text',
    ],
    [
      "a malformed query name",
      "/v1/reports",
      { query: { "q\ud800": "planted" } },
      "The name of a query parameter is not well-formed text",
    ],
  ])(
    "explains %s without repeating the value",
    (_label, template, input, message) => {
      const run = () => requestTarget(BASE_URL, template, input);

      expect(run).toThrow(new ServiceRequestError(message));
      expect(run).not.toThrow("planted");
    },
  );

  it("serializes the query in the order it was written", () => {
    const url = requestTarget(BASE_URL, "/v1/reports", {
      query: { tag: ["x y", "z"], page: 2, open: false, q: undefined },
    });

    expect(url.href).toBe(
      "http://reports:8000/v1/reports?tag=x+y&tag=z&page=2&open=false",
    );
  });

  it("keeps separators inside a query value", () => {
    const url = requestTarget(BASE_URL, "/v1/reports", {
      query: { q: "a&b=c#d" },
    });

    expect(url.href).toBe("http://reports:8000/v1/reports?q=a%26b%3Dc%23d");
  });

  it.each<[string, ServiceQuery]>([
    ["a value", { q: "a\ud800" }],
    ["a value in a list", { tag: ["ok", "\udc00"] }],
    ["a key", { "q\ud800": "1" }],
  ])("refuses a lone surrogate in %s of the query", (_label, query) => {
    expect(() => requestTarget(BASE_URL, "/v1/reports", { query })).toThrow(
      ServiceRequestError,
    );
  });

  it.each([
    ["no query", undefined],
    ["an empty query", {}],
    ["only an undefined value", { q: undefined }],
    ["only an empty list", { tag: [] }],
  ])("adds no question mark for %s", (_label, query) => {
    expect(requestTarget(BASE_URL, "/v1/reports", { query }).href).toBe(
      "http://reports:8000/v1/reports",
    );
  });

  const acceptedParameter = fc
    .oneof(
      fc.string({ unit: "binary", minLength: 1 }),
      fc
        .array(
          fc.constantFrom(
            "%2e",
            "%2F",
            "%5c",
            "%",
            ".",
            "?",
            "#",
            "@",
            ":",
            ";",
            "\t",
            "\n",
            " ",
            "{id}",
            "ł",
          ),
          { minLength: 1, maxLength: 6 },
        )
        .map((parts) => parts.join("")),
    )
    .filter((value) => value !== "." && value !== ".." && !/[/\\]/.test(value));

  test.prop([acceptedParameter, acceptedParameter])(
    "keeps every accepted parameter inside its own path segment",
    (reportId, itemId) => {
      const url = requestTarget(
        "http://reports:8000/api",
        "/v1/reports/{reportId}/items/{itemId}",
        { params: { reportId, itemId } },
      );
      const segments = url.pathname.split("/");

      expect(url.origin).toBe("http://reports:8000");
      expect(url.search).toBe("");
      expect(url.hash).toBe("");
      expect(segments).toHaveLength(7);
      expect(decodeURIComponent(segments[4] ?? "")).toBe(reportId);
      expect(decodeURIComponent(segments[6] ?? "")).toBe(itemId);
    },
  );
});
