import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({
  auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
  modules: {
    auth: {
      slots: { "auth.footer": { "legal.auth-footer-links": null } },
    },
  },
});
