import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import webhooksModule from "../module";

interface CatalogEntry {
  stability: string;
  description: string;
}

interface Catalog {
  stability: string;
  nav: Record<string, CatalogEntry>;
  commands: Record<string, CatalogEntry>;
  permissions: Record<string, CatalogEntry>;
  events: Record<string, CatalogEntry>;
  jobs: Record<string, CatalogEntry>;
  schedules: Record<string, CatalogEntry>;
  emails: Record<string, CatalogEntry>;
}

function catalog(): Catalog {
  return JSON.parse(
    readFileSync(
      path.join(process.cwd(), "src/features/webhooks/extension-points.json"),
      "utf8",
    ),
  ) as Catalog;
}

describe("webhooks module", () => {
  it("is named webhooks, owns /webhooks and is open to owners and admins", () => {
    expect(webhooksModule.key).toBe("webhooks");
    expect(webhooksModule.routePrefixes).toEqual(["/webhooks"]);
    expect(webhooksModule.roles).toEqual(["owner", "admin"]);
  });

  it("declares one navigation item after the API keys", () => {
    expect(webhooksModule.nav).toEqual([
      expect.objectContaining({
        id: "webhooks.list",
        href: "/webhooks",
        labelKey: "nav",
        icon: "webhook",
        order: 86,
        permission: "webhooks.manage",
      }),
    ]);
  });

  it("declares webhooks.manage for owners and admins", () => {
    expect(webhooksModule.permissions).toEqual({
      "webhooks.manage": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permissions.manage",
      },
    });
  });

  it("declares the seven commands of the module", () => {
    expect([...webhooksModule.commands].sort()).toEqual([
      "webhooks.create-endpoint",
      "webhooks.delete-endpoint",
      "webhooks.resend-delivery",
      "webhooks.rotate-secret",
      "webhooks.send-test",
      "webhooks.set-endpoint-enabled",
      "webhooks.update-endpoint",
    ]);
  });

  it("labels the nine audit actions", () => {
    expect(
      Object.fromEntries(
        webhooksModule.auditActions.map(({ action, labelKey }) => [
          action,
          labelKey,
        ]),
      ),
    ).toEqual({
      "webhook.endpoint_created": "audit.endpoint-created",
      "webhook.endpoint_updated": "audit.endpoint-updated",
      "webhook.endpoint_enabled": "audit.endpoint-enabled",
      "webhook.endpoint_disabled": "audit.endpoint-disabled",
      "webhook.endpoint_auto_disabled": "audit.endpoint-auto-disabled",
      "webhook.endpoint_deleted": "audit.endpoint-deleted",
      "webhook.secret_rotated": "audit.secret-rotated",
      "webhook.delivery_resent": "audit.delivery-resent",
      "webhook.test_sent": "audit.test-sent",
    });
  });
});

describe("webhooks in the generated registries", () => {
  it("is registered with its roles", () => {
    expect(
      modules.find((moduleDef) => moduleDef.key === "webhooks"),
    ).toMatchObject({ key: "webhooks", roles: ["owner", "admin"] });
  });

  it("is listed as an experimental module in the extension point catalog", () => {
    expect(
      extensionPoints.modules.filter(({ key }) => key === "webhooks"),
    ).toEqual([
      expect.objectContaining({
        module: "webhooks",
        stability: "experimental",
      }),
    ]);
  });

  it("publishes none of its own events as a webhook", () => {
    expect(
      webhookEventNames(extensionPoints).filter((name) =>
        name.startsWith("webhooks."),
      ),
    ).toEqual([]);
  });
});

describe("webhooks extension-points.json", () => {
  it("is experimental", () => {
    expect(catalog().stability).toBe("experimental");
  });

  it.each([
    ["nav", "webhooks.list"],
    ["permissions", "webhooks.manage"],
    ["commands", "webhooks.create-endpoint"],
    ["commands", "webhooks.update-endpoint"],
    ["commands", "webhooks.set-endpoint-enabled"],
    ["commands", "webhooks.rotate-secret"],
    ["commands", "webhooks.delete-endpoint"],
    ["commands", "webhooks.resend-delivery"],
    ["commands", "webhooks.send-test"],
    ["events", "webhooks.endpoint-created"],
    ["events", "webhooks.endpoint-updated"],
    ["events", "webhooks.endpoint-enabled"],
    ["events", "webhooks.endpoint-disabled"],
    ["events", "webhooks.secret-rotated"],
    ["events", "webhooks.endpoint-deleted"],
    ["events", "webhooks.delivery-resent"],
    ["events", "webhooks.test-sent"],
    ["jobs", "webhooks.fan-out"],
    ["jobs", "webhooks.deliver"],
    ["jobs", "webhooks.prune"],
    ["jobs", "webhooks.recover"],
    ["schedules", "webhooks.prune-daily"],
    ["schedules", "webhooks.recover-stalled"],
    ["emails", "webhooks.endpoint-disabled"],
  ] as const)("lists %s %s as experimental", (kind, key) => {
    expect(catalog()[kind]?.[key]?.stability).toBe("experimental");
  });

  it("says that webhooks.manage covers reading as well", () => {
    expect(catalog().permissions["webhooks.manage"]?.description).toMatch(
      /\bread(ing)?\b/i,
    );
  });

  it("sets the webhook flag on no event", () => {
    expect(
      Object.entries(catalog().events)
        .filter(([, entry]) => "webhook" in entry)
        .map(([name]) => name),
    ).toEqual([]);
  });
});
