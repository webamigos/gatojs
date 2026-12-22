// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(repoRoot, relativePath), "utf8"),
  ) as Record<string, unknown>;
}

describe("the webhooks manifest", () => {
  const manifest = () => readJson("gato/modules/webhooks.json");

  it("names the module, starts at 0.1.0 and requires jobs and encryption", () => {
    expect(manifest()).toMatchObject({
      name: "webhooks",
      version: "0.1.0",
      requires: ["jobs", "encryption"],
    });
  });

  it("requires core 0.80.0 or newer", () => {
    expect(manifest().requiresCore).toBe(">=0.80.0");
  });

  it("owns the schema, the feature and the pages", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/webhooks.prisma",
      "src/features/webhooks/**",
      "src/app/[locale]/(app)/webhooks/**",
    ]);
  });

  function relationsOf(model: string) {
    const relations = manifest().schemaRelations as {
      model: string;
      field: string;
    }[];
    return relations.filter((relation) => relation.model === model);
  }

  it("adds the endpoints and the deliveries a user created to User", () => {
    expect(relationsOf("User")).toEqual([
      { model: "User", field: "createdWebhookEndpoints WebhookEndpoint[]" },
      { model: "User", field: "createdWebhookDeliveries WebhookDelivery[]" },
    ]);
  });

  it("adds the four relations of Organization", () => {
    expect(relationsOf("Organization")).toEqual([
      { model: "Organization", field: "webhookEndpoints WebhookEndpoint[]" },
      { model: "Organization", field: "webhookEvents WebhookEvent[]" },
      { model: "Organization", field: "webhookDeliveries WebhookDelivery[]" },
      { model: "Organization", field: "webhookAttempts WebhookAttempt[]" },
    ]);
  });
});

describe("webhooks in the repository", () => {
  it.each([
    /^\s*createdWebhookEndpoints\s+WebhookEndpoint\[\]$/m,
    /^\s*createdWebhookDeliveries\s+WebhookDelivery\[\]$/m,
  ])("has the generated User relation %s", (relation) => {
    const region = readFileSync(
      path.join(repoRoot, "prisma/schema/auth.prisma"),
      "utf8",
    )
      .split("// gato:relations:start")[1]
      ?.split("// gato:relations:end")[0];

    expect(region).toMatch(relation);
  });

  it("is recorded in .gato/state.json with its 0.1.0 manifest", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<
        string,
        { manifest: { name: string; version: string; requiresCore?: string } }
      >;
    };

    expect(state.modules.webhooks?.manifest).toMatchObject({
      name: "webhooks",
      version: "0.1.0",
      requiresCore: ">=0.80.0",
    });
  });
});
