import {
  defineContribution,
  defineSlot,
  type SlotContribution,
} from "@/shared/lib/modules/slots";

declare module "@/shared/lib/modules/slots" {
  interface SlotContextMap {
    "contacts.company.sections": { companyId: string };
    "contacts.person.sections": { personId: string };
  }
}

export const slotDefinitions = [
  defineSlot("contacts.company.sections", { kind: "server" }),
  defineSlot("contacts.person.sections", { kind: "server" }),
];

export const slots: SlotContribution[] = [
  defineContribution("dashboard.sections", {
    id: "contacts.follow-ups",
    priority: 50,
    component: () => import("./components/follow-ups-dashboard-card"),
  }),
];
