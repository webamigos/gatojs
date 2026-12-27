import { defineSignupHandler } from "@/shared/lib/auth/signup-handlers";
import { emitEvent } from "@/shared/lib/events";

export const signupHandler = defineSignupHandler(
  async ({ userId, organizationId, values }) => {
    await emitEvent(
      { organizationId, actorUserId: userId },
      "partners.joined",
      {
        userId,
        company: String(values["partners.company"]),
      },
    );
  },
);
