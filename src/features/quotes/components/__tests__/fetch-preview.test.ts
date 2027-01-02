import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPreview } from "../fetch-preview";

const QUESTION = {
  companyId: null,
  currency: "PLN",
  items: [
    {
      variantId: "0190a000-0000-7000-8000-0000000000e1",
      quantity: "2",
      discountPercent: "10",
    },
  ],
};

const PREVIEW = {
  items: [
    {
      code: null,
      name: "Copper cable",
      unitName: "m",
      quantityDigits: 2,
      taxRateName: "Full",
      listPrice: "100",
      priceListName: "Standard",
      unitPrice: "100",
      net: "180",
    },
    null,
  ],
  totals: null,
};

const TOTALS = {
  net: "180",
  tax: "41.4",
  gross: "221.4",
  rates: [
    {
      taxRateId: "0190a000-0000-7000-8000-0000000000d1",
      taxRateName: "Full",
      net: "180",
      tax: "41.4",
    },
  ],
};

const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const { signal } = new AbortController();

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
});

describe("asking the server for the amounts of a quote", () => {
  it("sends the question as JSON, with the signal to give it up", async () => {
    request.mockResolvedValue(Response.json(PREVIEW));

    await fetchPreview(QUESTION, signal);

    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0] ?? [];
    expect(url).toBe("/api/quotes/preview");
    expect(init?.method).toBe("POST");
    expect(init?.signal).toBe(signal);
    expect(new Headers(init?.headers).get("content-type")).toMatch(
      /^application\/json/,
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      companyId: null,
      currency: "PLN",
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "2",
          discountPercent: "10",
        },
      ],
    });
  });

  it("gives the items and the totals, also when some are missing", async () => {
    request.mockResolvedValueOnce(Response.json(PREVIEW));
    expect(await fetchPreview(QUESTION, signal)).toEqual({
      success: true,
      preview: PREVIEW,
    });

    request.mockResolvedValueOnce(Response.json({ items: [], totals: TOTALS }));
    expect(await fetchPreview(QUESTION, signal)).toEqual({
      success: true,
      preview: { items: [], totals: TOTALS },
    });
  });

  it.each([
    [422, "quotes.amount-too-large"],
    [403, "forbidden"],
  ])(
    "gives the code of a refusal with the status %i",
    async (status, error) => {
      request.mockResolvedValue(Response.json({ error }, { status }));

      expect(await fetchPreview(QUESTION, signal)).toEqual({
        success: false,
        code: error,
      });
    },
  );

  it.each([
    ["a lost connection", () => Promise.reject(new TypeError("offline"))],
    [
      "an answer that is not JSON",
      async () => new Response("<html>", { status: 502 }),
    ],
    ["an answer of another shape", async () => Response.json({ items: [{}] })],
    [
      "an amount that is a number",
      async () => Response.json({ items: [], totals: { ...TOTALS, net: 180 } }),
    ],
    [
      "a refusal without a code",
      async () => Response.json({}, { status: 500 }),
    ],
  ])("fails for %s", async (_, answer) => {
    request.mockImplementation(answer);

    await expect(fetchPreview(QUESTION, signal)).rejects.toThrow(
      /^(?!not implemented)/,
    );
  });
});
