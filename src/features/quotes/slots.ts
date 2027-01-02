import {
  defineContribution,
  type SlotContribution,
} from "@/shared/lib/modules/slots";

export const slots: SlotContribution[] = [
  defineContribution("contacts.customer.actions", {
    id: "quotes.make-quote",
    priority: 50,
    component: () => import("./components/make-quote-link"),
  }),
];
