import { z } from "zod";

export const whoamiSchema = z.object({
  user: z.object({ id: z.string(), name: z.string() }),
  organization: z.object({
    id: z.string(),
    name: z.string(),
    timezone: z.string(),
  }),
  role: z.string(),
  scopes: z.array(z.string()),
  app: z.string(),
});

export type Whoami = z.output<typeof whoamiSchema>;
