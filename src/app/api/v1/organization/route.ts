import { apiKeyRoute } from "@/features/api-keys/services/api-key-route";
import { readOrganizationForApiKey } from "@/features/api-keys/services/organization-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiKeyRoute(
  {
    module: "api-keys",
    scope: "organization:read",
    operation: "organization.read",
  },
  async ({ context }) =>
    Response.json(await readOrganizationForApiKey(context)),
);
