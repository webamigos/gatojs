import {
  endpointDisabled,
  methodNotAllowed,
} from "@/features/mcp/services/endpoint-answers";
import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// WHY: the endpoint reads the environment when it loads, and next build loads this file without one.
const loadEndpoint = () => import("@/features/mcp/services/endpoint");

export async function POST(request: Request): Promise<Response> {
  if (!isModuleEnabled("mcp")) {
    return endpointDisabled();
  }
  const [{ answerCall }, { moduleMcpTools }] = await Promise.all([
    loadEndpoint(),
    import("@/mcp-tools.generated"),
  ]);
  return answerCall(request, moduleMcpTools, (principal, run) =>
    runWithRequestPrincipal(principal, () =>
      runInRequestOrganization(principal, run),
    ),
  );
}

export async function OPTIONS(request: Request): Promise<Response> {
  if (!isModuleEnabled("mcp")) {
    return endpointDisabled();
  }
  const { answerPreflight } = await loadEndpoint();
  return answerPreflight(request);
}

export async function GET(): Promise<Response> {
  if (!isModuleEnabled("mcp")) {
    return endpointDisabled();
  }
  return methodNotAllowed();
}

export async function DELETE(): Promise<Response> {
  if (!isModuleEnabled("mcp")) {
    return endpointDisabled();
  }
  return methodNotAllowed();
}
