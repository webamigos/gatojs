// @vitest-environment node
import { describe, expect, it } from "vitest";
import { gatoConfig, jobRuntimes } from "@/server-registry.generated";
import { registeredWorkflows } from "../services/registry";
import { silentDeadlines } from "../testing";

describe("the workflows of this project", () => {
  it("have no reminder and no automatic transition without its schedule in src/gato.config.ts", async () => {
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
