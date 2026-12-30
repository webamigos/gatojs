import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchOptions } from "../fetch-options";

const PAGE = { options: [{ value: "1", label: "Ann" }], hasMore: false };

const server = vi.fn<typeof fetch>();
const signal = new AbortController().signal;

function answerWith(body: unknown, status = 200) {
  server.mockImplementation(async () => Response.json(body, { status }));
}

beforeEach(() => {
  vi.stubGlobal("fetch", server);
  answerWith(PAGE);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchOptions: the request", () => {
  it("asks once for the text, follows no redirect and returns the answer as it is", async () => {
    const page = await fetchOptions("/api/x")("ann", signal);

    expect(server).toHaveBeenCalledTimes(1);
    const [url, init] = server.mock.calls[0] ?? [];
    expect(url).toBe("/api/x?query=ann");
    expect(init?.signal).toBe(signal);
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("accept")).toBe("application/json");
    expect(page).toEqual({
      options: [{ value: "1", label: "Ann" }],
      hasMore: false,
    });
  });

  it("sends nothing before a text is searched", () => {
    fetchOptions("/api/x");

    expect(server).not.toHaveBeenCalled();
  });

  it.each([
    ["/api/x", "Łódź & co", "/api/x?query=%C5%81%C3%B3d%C5%BA+%26+co"],
    ["/api/x", "", "/api/x"],
    ["/api/x?kind=a", "ann", "/api/x?kind=a&query=ann"],
    ["/api/x?kind=a", "", "/api/x?kind=a"],
  ])("the path %s with the text %j asks for %s", async (path, text, url) => {
    await fetchOptions(path)(text, signal);

    expect(server.mock.calls.map(([asked]) => asked)).toEqual([url]);
  });
});

describe("fetchOptions: a refused request", () => {
  it.each([
    [401, /^Options request failed: 401$/],
    [403, /^Options request failed: 403$/],
    [404, /^Options request failed: 404$/],
    [500, /^Options request failed: 500$/],
  ])(
    "rejects a status %i, also with a body of the right shape",
    async (status, message) => {
      answerWith(PAGE, status);

      await expect(fetchOptions("/api/x")("ann", signal)).rejects.toThrow(
        message,
      );
    },
  );

  it("rejects a refusal without a body by its status", async () => {
    server.mockResolvedValue(new Response(null, { status: 404 }));

    await expect(fetchOptions("/api/x")("ann", signal)).rejects.toThrow(
      /^Options request failed: 404$/,
    );
  });

  it("rejects when the network fails", async () => {
    server.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(fetchOptions("/api/x")("ann", signal)).rejects.toThrow(Error);
  });

  it("rejects when the search is aborted", async () => {
    const controller = new AbortController();
    server.mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return Response.json(PAGE);
    });
    controller.abort();

    await expect(
      fetchOptions("/api/x")("ann", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("fetchOptions: the body", () => {
  it.each([
    ["a list", []],
    ["null", null],
    ["an empty object", {}],
    ["options without hasMore", { options: [] }],
    ["options that are not a list", { options: {}, hasMore: false }],
    ["hasMore that is a text", { options: [], hasMore: "no" }],
    [
      "a number as a value",
      { options: [{ value: 1, label: "Ann" }], hasMore: false },
    ],
    [
      "an option without a label",
      { options: [{ value: "1" }], hasMore: false },
    ],
    ["null as an option", { options: [null], hasMore: false }],
    [
      "a wrong option after a right one",
      {
        options: [{ value: "1", label: "Ann" }, { value: "2" }],
        hasMore: false,
      },
    ],
  ])("rejects %s", async (_label, body) => {
    answerWith(body);

    await expect(fetchOptions("/api/x")("ann", signal)).rejects.toThrow(
      /^Options response has another shape$/,
    );
  });

  it("accepts an empty list", async () => {
    answerWith({ options: [], hasMore: false });

    expect(await fetchOptions("/api/x")("ann", signal)).toEqual({
      options: [],
      hasMore: false,
    });
  });

  it("rejects a body that is not JSON", async () => {
    server.mockResolvedValue(new Response("<html></html>"));

    await expect(fetchOptions("/api/x")("ann", signal)).rejects.toThrow(Error);
  });
});
