import { describe, expect, it } from "vitest";
import { appEnv } from "../env";

describe("appEnv", () => {
  it.each([
    [{ port: 3000, multiOrg: false, publicSignup: false }],
    [{ port: 3001, multiOrg: true, publicSignup: true }],
  ])("starts the server for %j with TARGET_ENV=e2e", (options) => {
    expect(appEnv(options).TARGET_ENV).toBe("e2e");
  });
});
