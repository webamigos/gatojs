import {
  devtoolsNoStore,
  devtoolsNotFound,
  guardDevtoolsRequest,
} from "@/features/devtools/services/guard";
import { readSnapshot } from "@/features/devtools/services/snapshot";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!isModuleEnabled("devtools")) {
    return devtoolsNotFound();
  }
  const guard = await guardDevtoolsRequest(request, { requireSession: true });
  if (!guard.ok) {
    return guard.response;
  }
  return devtoolsNoStore(200, readSnapshot());
}
