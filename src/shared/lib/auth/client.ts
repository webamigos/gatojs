import { createAuthClient } from "better-auth/react";
import {
  adminClient,
  magicLinkClient,
  organizationClient,
} from "better-auth/client/plugins";
import { authClientPlugins } from "@/modules.client.generated";

export const authClient = createAuthClient({
  plugins: [
    adminClient(),
    organizationClient(),
    magicLinkClient(),
    ...authClientPlugins,
  ],
});
