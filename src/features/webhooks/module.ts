import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "webhooks",
  requires: ["jobs", "encryption"],
  nav: [
    {
      id: "webhooks.list",
      href: "/webhooks",
      labelKey: "nav",
      icon: "webhook",
      order: 86,
      permission: "webhooks.manage",
    },
  ],
  routePrefixes: ["/webhooks"],
  roles: ["owner", "admin"],
  permissions: {
    "webhooks.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permissions.manage",
    },
  },
  auditActions: [
    { action: "webhook.endpoint_created", labelKey: "audit.endpoint-created" },
    { action: "webhook.endpoint_updated", labelKey: "audit.endpoint-updated" },
    { action: "webhook.endpoint_enabled", labelKey: "audit.endpoint-enabled" },
    {
      action: "webhook.endpoint_disabled",
      labelKey: "audit.endpoint-disabled",
    },
    {
      action: "webhook.endpoint_auto_disabled",
      labelKey: "audit.endpoint-auto-disabled",
    },
    { action: "webhook.endpoint_deleted", labelKey: "audit.endpoint-deleted" },
    { action: "webhook.secret_rotated", labelKey: "audit.secret-rotated" },
    { action: "webhook.delivery_resent", labelKey: "audit.delivery-resent" },
    { action: "webhook.test_sent", labelKey: "audit.test-sent" },
  ],
  commands: [
    "webhooks.create-endpoint",
    "webhooks.update-endpoint",
    "webhooks.set-endpoint-enabled",
    "webhooks.rotate-secret",
    "webhooks.delete-endpoint",
    "webhooks.resend-delivery",
    "webhooks.send-test",
  ],
});
