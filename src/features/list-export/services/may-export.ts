import "server-only";

import { checkModuleAccess } from "@/shared/lib/auth/require-module-access";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import type { ListExport } from "@/shared/lib/list/list-export";

export async function mayExport({
  source,
  permission,
}: ListExport<unknown>): Promise<boolean> {
  return (
    (await checkModuleAccess(source.module)) !== null &&
    (await checkPermission(permission)) !== null
  );
}
