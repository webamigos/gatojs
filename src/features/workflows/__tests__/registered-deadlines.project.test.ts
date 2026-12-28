// @vitest-environment node
import { describe, expect, it } from "vitest";
import { gatoConfig, jobRuntimes } from "@/server-registry.generated";
import { registeredWorkflows } from "../services/registry";
import { silentDeadlines } from "../testing";

describe("the workflows of this project", () => {
  it("have no reminder without a schedule in src/gato.config.ts that sends it", async () => {
    const entries = await registeredWorkflows();

    expect(
      silentDeadlines({
        workflows: entries.map(({ workflow }) => workflow),
        config: gatoConfig,
        hasJobRuntime: jobRuntimes.length > 0,
      }),
    ).toEqual([]);
  });
});
