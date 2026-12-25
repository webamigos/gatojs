import { z } from "zod";

export const tokenConnectionSchema = z
  .object({
    azp: z.string(),
    sub: z.string(),
    org_id: z.string(),
    scope: z.string(),
    iat: z.number(),
  })
  .transform(({ azp, sub, org_id, scope, iat }) => ({
    clientId: azp,
    userId: sub,
    organizationId: org_id,
    scopes: scope.split(" "),
    issuedAtSeconds: iat,
  }));

export type TokenConnection = z.output<typeof tokenConnectionSchema>;
