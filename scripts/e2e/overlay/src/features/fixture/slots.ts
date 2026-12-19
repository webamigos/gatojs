import { defineContribution } from "@/shared/lib/modules/slots";

export const slots = [
  defineContribution("auth.sign-in.header", {
    id: "fixture.sign-in-banner",
    priority: 10,
    component: () => import("./components/sign-in-banner"),
  }),
];
