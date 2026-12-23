// @vitest-environment node
import { describe, expect, it } from "vitest";
import overlayConfig from "../e2e/overlay/src/gato.config";

describe("the project config of the fixture build", () => {
  it("refuses a query outside the organization of the request", () => {
    expect(overlayConfig.security).toEqual({ requestTenantGuard: "error" });
  });
});
