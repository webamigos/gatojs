import { describe, expect, it } from "vitest";
import * as externalServices from "@/shared/lib/external-services";

describe("the public surface of the external services client", () => {
  it("exports exactly the declaration and the two error classes", () => {
    expect(Object.keys(externalServices).sort()).toEqual([
      "ServiceCallError",
      "ServiceRequestError",
      "defineExternalService",
    ]);
  });
});
