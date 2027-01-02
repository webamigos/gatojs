import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "share-links",
  nav: [],
  routePrefixes: [],
  commands: ["share-links.revoke"],
  auditActions: [
    { action: "share-links.created", labelKey: "audit-created" },
    { action: "share-links.revoked", labelKey: "audit-revoked" },
  ],
});
