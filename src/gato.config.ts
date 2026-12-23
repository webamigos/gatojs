import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({
  security: { requestTenantGuard: "error" },
});
