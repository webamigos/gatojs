import { defineMailTransport } from "@/shared/lib/mail";

export const mailTransport = defineMailTransport({
  id: "partners",
  send: async () => ({ id: null }),
});
