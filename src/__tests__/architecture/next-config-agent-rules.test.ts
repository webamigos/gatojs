// @vitest-environment node
import { describe, expect, it } from "vitest";
import config from "../../../next.config";

describe("next.config", () => {
  it("turns off the agent rules Next.js writes into the project", () => {
    expect(config("phase-development-server").agentRules).toBe(false);
  });

  it("turns off the agent rules in the production build too", () => {
    expect(config("phase-production-build").agentRules).toBe(false);
  });
});
