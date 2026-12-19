import { defineGatoComponents } from "@/shared/lib/modules/component-overrides";

export default defineGatoComponents({
  "auth.sign-in-form": {
    wrap: () => import("@/features/fixture/components/sign-in-form-panel"),
  },
});
