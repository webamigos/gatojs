import { z } from "zod";

export const chooseOrganizationSchema = z.object({
  oauthQuery: z.string(),
  organizationId: z.string(),
});
