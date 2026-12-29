import { defineContribution } from "@/shared/lib/modules/slots";

export const clientSlots = [
  defineContribution("app.user-menu", {
    id: "partners.user-menu-link",
    priority: 20,
    component: () => import("./components/partner-menu-link"),
  }),
];
