import { z } from "zod";

const jsonText = z.string().transform((text, ctx): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    ctx.addIssue({ code: "custom", message: "not JSON" });
    return z.NEVER;
  }
});

export const authorizationCodeSchema = jsonText
  .pipe(
    z.object({
      type: z.literal("authorization_code"),
      userId: z.string(),
      referenceId: z.string().optional(),
      query: z.object({ client_id: z.string() }),
    }),
  )
  .transform(({ userId, referenceId, query }) => ({
    userId,
    clientId: query.client_id,
    organizationId: referenceId ?? null,
  }));
