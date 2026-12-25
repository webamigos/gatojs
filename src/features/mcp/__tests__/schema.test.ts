import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { isTenantScoped } from "@/shared/lib/tenant-scope";

const SCHEMA_FILE = path.resolve(
  import.meta.dirname,
  "../../../../prisma/schema/mcp.prisma",
);

function modelBlocks(): Map<string, string> {
  const text = existsSync(SCHEMA_FILE) ? readFileSync(SCHEMA_FILE, "utf8") : "";
  return new Map(
    [...text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map((match) => [
      match[1] ?? "",
      match[2] ?? "",
    ]),
  );
}

const OAUTH_MODELS = [
  "Jwks",
  "OauthAccessToken",
  "OauthClient",
  "OauthClientAssertion",
  "OauthClientResource",
  "OauthConsent",
  "OauthRefreshToken",
  "OauthResource",
];

describe("the tables of the authorization server", () => {
  it("are the eight the libraries expect", () => {
    expect([...modelBlocks().keys()]).toEqual(
      expect.arrayContaining(OAUTH_MODELS),
    );
  });

  it.each(OAUTH_MODELS)(
    "%s belongs to no organization, so the tenant guard leaves it to the library",
    (model) => {
      expect(modelBlocks().get(model)).toBeDefined();
      expect(modelBlocks().get(model)).not.toContain("organizationId");
      expect(isTenantScoped(model)).toBe(false);
    },
  );

  it.each(["OauthAccessToken", "OauthConsent", "OauthRefreshToken"])(
    "%s goes away with its user",
    (model) => {
      expect(modelBlocks().get(model)).toMatch(
        /^\s*user\s+User\??\s+@relation\(fields: \[userId\], references: \[id\], onDelete: Cascade\)/m,
      );
    },
  );

  it("lets a user be deleted who created a client", () => {
    expect(modelBlocks().get("OauthClient")).toMatch(
      /^\s*user\s+User\?\s+@relation\(fields: \[userId\], references: \[id\], onDelete: (Cascade|SetNull)\)/m,
    );
  });

  it.each(["OauthAccessToken", "OauthRefreshToken"])(
    "%s remembers its session without a relation the core would have to know",
    (model) => {
      expect(modelBlocks().get(model)).toMatch(/^\s*sessionId\s+String\?/m);
      expect(modelBlocks().get(model)).not.toMatch(/\sSession\??\s/);
    },
  );
});

describe("the tokens and consents of one organization", () => {
  it.each(["OauthRefreshToken", "OauthAccessToken", "OauthConsent"])(
    "are found in %s by an index",
    (model) => {
      expect(modelBlocks().get(model)).toMatch(
        /^\s*@@index\(\[referenceId\]\)$/m,
      );
    },
  );
});

describe("the rows that are deleted by their age", () => {
  it("of registered apps are found by an index on the time of their last use", () => {
    expect(modelBlocks().get("OauthClient")).toMatch(
      /^\s*@@index\(\[(createdAt|updatedAt)\b.*\]\)$/m,
    );
  });

  it("of picked organizations are found by an index on their time", () => {
    expect(modelBlocks().get("McpConnectSelection")).toMatch(
      /^\s*@@index\(\[createdAt\]\)$/m,
    );
  });
});

describe.each([
  ["the table of chosen organizations", "McpConnectSelection"],
  ["the table of the last use of a grant", "McpGrantActivity"],
])("%s", (_label, model) => {
  const block = () => modelBlocks().get(model) ?? "";

  it("belongs to an organization, so the tenant guard watches it", () => {
    expect(isTenantScoped(model)).toBe(true);
  });

  it.each(["user", "organization"])("goes away with its %s", (relation) => {
    expect(block()).toMatch(
      new RegExp(
        `^\\s*${relation}\\s+\\w+\\s+@relation\\(.*onDelete: Cascade`,
        "m",
      ),
    );
  });
});

describe("the last use of a grant", () => {
  it("is one row for a user, an app and an organization", () => {
    expect(modelBlocks().get("McpGrantActivity")).toMatch(
      /^\s*@@unique\(\[userId, clientId, organizationId\]\)/m,
    );
  });
});
