import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({
  auth: {
    socialProviders: [{ id: "google" }, { id: "github" }],
    magicLink: true,
    twoFactor: true,
  },
  security: { requestTenantGuard: "error" },
});
