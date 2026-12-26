import { describe, expect, it } from "vitest";
import { legalSettings } from "../legal-settings";

describe("the legal config of this project", () => {
  it("is valid", () => {
    expect(legalSettings.error).toBeNull();
  });
});
