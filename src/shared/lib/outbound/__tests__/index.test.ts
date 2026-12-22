import { describe, expect, it } from "vitest";
import * as outbound from "../index";

describe("outbound index", () => {
  it("exports the guard for other modules", () => {
    expect(outbound).toMatchObject({
      outboundPolicy: expect.any(Function),
      outboundStartupWarning: expect.any(Function),
      isBlockedAddress: expect.any(Function),
      checkOutboundUrl: expect.any(Function),
      safeFetch: expect.any(Function),
      SafeFetchError: expect.any(Function),
    });
  });
});
