import { z } from "zod";

export const disconnectSchema = z.object({ clientId: z.string().min(1) });
