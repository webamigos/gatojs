import {
  defineContribution,
  defineSlot,
  type SlotContribution,
  type SlotDefinition,
} from "@/shared/lib/modules/slots";

declare module "@/shared/lib/modules/slots" {
  interface SlotContextMap {
    "auth.footer": { locale: string };
    "auth.sign-in.header": { locale: string; invitationId?: string };
    "auth.sign-in.footer": { locale: string; invitationId?: string };
    "auth.sign-up.header": { locale: string; invitationId?: string };
    "auth.sign-up.footer": { locale: string; invitationId?: string };
    "auth.forgot-password.header": { locale: string; invitationId?: string };
    "auth.forgot-password.footer": { locale: string; invitationId?: string };
    "auth.reset-password.header": { locale: string; invitationId?: string };
    "auth.reset-password.footer": { locale: string; invitationId?: string };
    "auth.methods": {
      locale: string;
      mode: "sign-in" | "sign-up";
      invitationId?: string;
      next?: string;
    };
  }
}

export const slotDefinitions: SlotDefinition[] = [
  defineSlot("auth.footer", { kind: "server" }),
  defineSlot("auth.sign-in.header", { kind: "server" }),
  defineSlot("auth.sign-in.footer", { kind: "server" }),
  defineSlot("auth.sign-up.header", { kind: "server" }),
  defineSlot("auth.sign-up.footer", { kind: "server" }),
  defineSlot("auth.forgot-password.header", { kind: "server" }),
  defineSlot("auth.forgot-password.footer", { kind: "server" }),
  defineSlot("auth.reset-password.header", { kind: "server" }),
  defineSlot("auth.reset-password.footer", { kind: "server" }),
  defineSlot("auth.methods", { kind: "server" }),
];

export const slots: SlotContribution[] = [
  defineContribution("auth.methods", {
    id: "auth.social-providers",
    priority: 10,
    component: () => import("./components/social-providers-contribution"),
  }),
  defineContribution("account.sections", {
    id: "auth.sign-in-methods",
    priority: 50,
    component: () => import("./components/sign-in-methods-section"),
  }),
  defineContribution("account.sections", {
    id: "auth.two-factor",
    priority: 60,
    component: () => import("./components/two-factor-section"),
  }),
];
