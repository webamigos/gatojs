import { z } from "zod";

export const setWaitingMailSchema = z.strictObject({ enabled: z.boolean() });
