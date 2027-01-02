import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchEntries } from "../fetch-entries";

const ABOUT = { companyId: "0190a000-0000-7000-8000-000000000001" };
const NOTHING = { entries: [], nextCursor: null };

const request =
  vi.fn<(address: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
});

afterEach(() => vi.unstubAllGlobals());

describe("a request for older entries", () => {
  it("gives the page of a good answer", async () => {
    request.mockResolvedValue(Response.json(NOTHING));

    expect(await fetchEntries(ABOUT, "cursor")).toEqual({
      entries: [],
      nextCursor: null,
    });
  });

  it.each([401, 404, 500])(
    "fails on the status %i although the body looks like a page",
    async (status) => {
      request.mockResolvedValue(Response.json(NOTHING, { status }));

      await expect(fetchEntries(ABOUT, "cursor")).rejects.toThrow(
        String(status),
      );
    },
  );

  it("does not follow a redirect to another page", async () => {
    request.mockResolvedValue(Response.json(NOTHING));

    await fetchEntries(ABOUT, "cursor");

    expect(request.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
  });
});
