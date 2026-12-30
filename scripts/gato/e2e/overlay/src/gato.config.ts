import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({
  auth: {
    socialProviders: [{ id: "google" }, { id: "github" }],
    magicLink: true,
    twoFactor: true,
  },
  organizationRoles: {
    head: {
      base: "member",
      label: { en: "Head of department", pl: "Kierownik działu" },
      permissions: ["requests.approve", "requests.approve-department"],
    },
    finance: {
      base: "member",
      label: { en: "Finance", pl: "Finanse" },
      permissions: ["requests.approve", "requests.approve-finance"],
    },
  },
  navGroups: {
    settings: {
      label: { en: "Settings", pl: "Ustawienia" },
      icon: "settings",
      order: 90,
      items: ["audit-logs.list", "api-keys.list"],
    },
  },
  security: { requestTenantGuard: "error" },
});
