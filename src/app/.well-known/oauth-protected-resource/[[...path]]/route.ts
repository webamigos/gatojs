import {
  discoveryDocument,
  discoveryPreflight,
  noDiscoveryDocument,
} from "@/features/mcp/services/discovery";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isModuleEnabled("mcp")) {
    return noDiscoveryDocument();
  }
  return discoveryDocument(request);
}

export async function OPTIONS(request: Request) {
  if (!isModuleEnabled("mcp")) {
    return noDiscoveryDocument();
  }
  return discoveryPreflight(request);
}
