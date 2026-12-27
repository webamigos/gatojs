import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({
  app: { name: "Partner Portal", homePath: "/partners" },
  auth: { password: { minLength: 12 } },
  organizationRoles: {
    "partner-manager": {
      base: "member",
      label: { en: "Partner manager", de: "Partnerbetreuung" },
      permissions: ["partners.manage"],
    },
  },
  security: { requestTenantGuard: "error" },
});
