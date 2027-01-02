"use server";

import { logger } from "@/shared/lib/logger";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { openingSchema } from "../../contracts/share-link.schemas";
import { saveOpening } from "../save-opening";
import { withShareLink } from "../with-share-link";

export async function recordOpening(input: unknown): Promise<void> {
  if (!isModuleEnabled("share-links")) {
    return;
  }
  const opening = openingSchema.safeParse(input);
  if (!opening.success) {
    return;
  }
  const { target } = opening.data;
  try {
    await withShareLink(opening.data, (link) =>
      saveOpening({ ...link, target }),
    );
  } catch (error) {
    logger.error("[SHARE LINKS] An opening was not saved", { target, error });
  }
}
