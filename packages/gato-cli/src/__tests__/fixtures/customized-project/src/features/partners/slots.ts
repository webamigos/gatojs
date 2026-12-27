import { defineContribution } from "@/shared/lib/modules/slots";

export const slots = [
  defineContribution("dashboard.sections", {
    id: "partners.welcome-card",
    priority: 20,
    component: () => import("./components/partner-welcome-card"),
  }),
  defineContribution("auth.sign-up.header", {
    id: "partners.sign-up-note",
    priority: 10,
    component: () => import("./components/partner-sign-up-note"),
  }),
];
