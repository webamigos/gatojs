import { createAuthClient } from "better-auth/react";
import {
  adminClient,
  magicLinkClient,
  organizationClient,
  twoFactorClient,
} from "better-auth/client/plugins";
import { authClientPlugins } from "@/modules.client.generated";
import { twoFactorPageHref } from "./two-factor-url";

export const authClient = createAuthClient({
  plugins: [
    adminClient(),
    organizationClient(),
    magicLinkClient(),
    twoFactorClient({
      onTwoFactorRedirect: () =>
        window.location.assign(twoFactorPageHref(window.location)),
    }),
    ...authClientPlugins,
  ],
});
