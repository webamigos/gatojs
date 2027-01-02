import { defineSlot } from "@/shared/lib/modules/slots";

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
