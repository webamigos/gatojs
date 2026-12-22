// @vitest-environment node
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check } from "prettier";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { extensionPoints } from "@/extension-points.generated";
import { moduleEvents } from "@/server-registry.generated";
import { coreEvents } from "@/shared/lib/events/core-events";
import { webhookSchemaSnapshot } from "@/shared/lib/events/webhook-schemas";
import { checkWebhookSchemaFiles } from "../../lib/webhook-schemas-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const GATO = "webhook-schemas.gato.json";
const PROJECT = "webhook-schemas.project.json";
const $schema = "https://json-schema.org/draft/2020-12/schema";

const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");
const json = <T>(file: string) => JSON.parse(read(file)) as T;

describe("the committed webhook schema files", () => {
  it("hold the 11 events of the webhooks spec in the GatoJS file", () => {
    expect(Object.keys(json<Record<string, unknown>>(GATO))).toEqual([
      "api-keys.created",
      "api-keys.deleted",
      "api-keys.revoked",
      "organizations.member-added",
      "organizations.member-removed",
      "organizations.member-role-changed",
      "organizations.timezone-changed",
      "uploads.deleted",
      "users.invitation-accepted",
      "users.invitation-canceled",
      "users.invited",
    ]);
  });

  it("hold the payloads receivers get", () => {
    expect(json(GATO)).toEqual({
      "api-keys.created": {
        $schema,
        type: "object",
        properties: {
          apiKeyId: { type: "string" },
          name: { type: "string" },
          scopes: { type: "array", items: { type: "string" } },
        },
        required: ["apiKeyId", "name", "scopes"],
        additionalProperties: false,
      },
      "api-keys.deleted": {
        $schema,
        type: "object",
        properties: { apiKeyId: { type: "string" } },
        required: ["apiKeyId"],
        additionalProperties: false,
      },
      "api-keys.revoked": {
        $schema,
        type: "object",
        properties: { apiKeyId: { type: "string" } },
        required: ["apiKeyId"],
        additionalProperties: false,
      },
      "organizations.member-added": {
        $schema,
        type: "object",
        properties: {
          memberId: { type: "string" },
          userId: { type: "string" },
          role: { type: "string" },
        },
        required: ["memberId", "userId", "role"],
        additionalProperties: false,
      },
      "organizations.member-removed": {
        $schema,
        type: "object",
        properties: {
          memberId: { type: "string" },
          userId: { type: "string" },
          role: { type: "string", maxLength: 64 },
        },
        required: ["memberId", "userId", "role"],
        additionalProperties: false,
      },
      "organizations.member-role-changed": {
        $schema,
        type: "object",
        properties: {
          memberId: { type: "string" },
          userId: { type: "string" },
          previousRole: { type: "string", maxLength: 64 },
          role: { type: "string" },
        },
        required: ["memberId", "userId", "previousRole", "role"],
        additionalProperties: false,
      },
      "organizations.timezone-changed": {
        $schema,
        type: "object",
        properties: {
          previous: { type: ["string", "null"] },
          timezone: { type: ["string", "null"] },
        },
        required: ["previous", "timezone"],
        additionalProperties: false,
      },
      "uploads.deleted": {
        $schema,
        type: "object",
        properties: { uploadId: { type: "string" } },
        required: ["uploadId"],
        additionalProperties: false,
      },
      "users.invitation-accepted": {
        $schema,
        type: "object",
        properties: {
          invitationId: { type: "string" },
          userId: { type: "string" },
        },
        required: ["invitationId", "userId"],
        additionalProperties: false,
      },
      "users.invitation-canceled": {
        $schema,
        type: "object",
        properties: { invitationId: { type: "string" } },
        required: ["invitationId"],
        additionalProperties: false,
      },
      "users.invited": {
        $schema,
        type: "object",
        properties: {
          invitationId: { type: "string" },
          email: { type: "string" },
          role: { type: "string" },
        },
        required: ["invitationId", "email", "role"],
        additionalProperties: false,
      },
    });
  });

  it("are formatted with Prettier", async () => {
    expect(await check(read(GATO), { parser: "json" })).toBe(true);
  });

  it("have no project events in this repository", () => {
    expect(read(PROJECT)).toBe("{}\n");
  });

  it("ship the GatoJS file with core and keep the project file out of the modules", () => {
    const { files } = json<{ files: string[] }>("gato/modules/core.json");
    const gato = json<{ gatoOnly: string[]; generatedFiles: string[] }>(
      "gato/gato.json",
    );
    expect(files).toContain(GATO);
    expect(files).not.toContain(PROJECT);
    expect(gato.gatoOnly).toContain(PROJECT);
    expect(gato.generatedFiles).not.toContain(PROJECT);
    expect(gato.generatedFiles).not.toContain(GATO);
  });
});

describe("the committed GatoJS file in a project with fewer modules", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function createProject(features: readonly string[]): string {
    const root = mkdtempSync(path.join(tmpdir(), "webhook-project-"));
    roots.push(root);
    for (const feature of features) {
      mkdirSync(path.join(root, "src/features", feature), { recursive: true });
    }
    mkdirSync(path.join(root, ".gato"));
    writeFileSync(
      path.join(root, ".gato/state.json"),
      '{ "modules": {}, "projectModules": {} }',
    );
    cpSync(path.join(repoRoot, GATO), path.join(root, GATO));
    writeFileSync(path.join(root, PROJECT), "{}\n");
    return root;
  }

  const current = (modules: readonly string[]) =>
    webhookSchemaSnapshot({
      catalog: {
        events: extensionPoints.events.filter(({ module }) =>
          modules.includes(module),
        ),
      },
      core: coreEvents,
      events: moduleEvents.filter(({ module }) => modules.includes(module)),
    });

  it.each([
    ["core only", ["organizations", "users"]],
    ["core and uploads", ["organizations", "users", "uploads"]],
    ["core and api-keys", ["organizations", "users", "api-keys"]],
  ])("passes with %s", async (_label, modules) => {
    expect(
      await checkWebhookSchemaFiles({
        root: createProject(modules),
        current: current(modules),
        env: {},
      }),
    ).toEqual([]);
  });

  it("fails when an installed module lost its event", async () => {
    expect(
      await checkWebhookSchemaFiles({
        root: createProject(["organizations", "users", "uploads"]),
        current: current(["organizations", "users"]),
        env: {},
      }),
    ).toEqual(["webhook payload uploads.deleted: event-removed"]);
  });
});

describe("workflows that run the repository tests", () => {
  interface Job {
    steps: { uses?: string; with?: Record<string, unknown> }[];
  }

  it.each([
    ["ci.yml", "verify"],
    ["mutation.yml", "stryker"],
  ])("%s checks out the release tags for the %s job", (file, job) => {
    const { jobs } = parse(read(`.github/workflows/${file}`)) as {
      jobs: Record<string, Job>;
    };
    const checkout = jobs[job].steps.find(({ uses }) =>
      uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });
});
