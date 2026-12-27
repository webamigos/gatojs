import { defineCommandHooks } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";

const MAX_OPEN_INVITATIONS = 50;

export const commandHooks = defineCommandHooks({
  "users.invite": {
    id: "partners.limit-open-invitations",
    before: async (_input, { organizationId }) => {
      const open = await prisma.invitation.count({
        where: { organizationId, status: "pending" },
      });
      if (open >= MAX_OPEN_INVITATIONS) {
        throw new DomainError("partners.too-many-invitations", {
          code: "partners.too-many-invitations",
        });
      }
    },
  },
});
