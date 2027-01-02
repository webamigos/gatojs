import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type {
  FindProductsInput,
  FoundProducts,
} from "../../contracts/catalog-for-ai.schemas";
import { variantLabel } from "../variant-label";
import { variantSearchWhere } from "../variant-search";

export async function findProductsQuery({
  search,
  ...window
}: FindProductsInput): Promise<FoundProducts> {
  throw new Error("not implemented");
}
