import { defineSlot } from "@/shared/lib/modules/slots";

declare module "@/shared/lib/modules/slots" {
  interface SlotContextMap {
    "organizations.settings.sections": { organizationId: string };
  }
}

export const slotDefinitions = [
  defineSlot("organizations.settings.sections", { kind: "server" }),
];
