import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { FollowUpChoices } from "../../contracts/follow-up.types";
import { listFollowUpReasonsQuery } from "./list-follow-up-reasons-query";
import { listOwnersQuery } from "./list-owners-query";

export async function getFollowUpChoicesQuery(): Promise<FollowUpChoices> {
  throw new Error("not implemented");
}
